import { ref } from 'vue'
import { useShortcuts } from './useShortcuts'
import { useToast } from './useToast'
import { useUndoRedo } from './useUndoRedo'
import { DEFAULT_GROUP } from '@/utils/default-group'
import { getActionLabel } from '../utils/actions-registry'
import { FIREFOX_DATA_TYPES, hasFirefoxDataConsent } from '@/utils/firefox-consent'

export function useImportExport() {
  const { keys, ensureIds, saveShortcuts } = useShortcuts()
  const { showSnack } = useToast()

  const importJson = ref('')
  const shareLink = ref('')

  async function importKeys() {
    let parsed: any
    try {
      parsed = JSON.parse(importJson.value)
    } catch {
      showSnack('Invalid JSON. Please check and try again.', 'danger')
      return
    }

    try {
      const { pushUndo } = useUndoRedo()
      // Filter out empty/invalid shortcuts (#472/#598)
      const valid = (Array.isArray(parsed) ? parsed : [parsed]).filter(
        (k: any) => k && (k.key || k.action),
      )
      pushUndo('Shortcuts imported')
      keys.value = keys.value.concat(valid)
      ensureIds()
      await saveShortcuts()
      showSnack('Imported successfully!')
    } catch {
      showSnack('Failed to save shortcuts. Please try again.', 'danger')
    }
  }

  function copyExport() {
    navigator.clipboard.writeText(JSON.stringify(keys.value, null, 2))
    showSnack('Copied to clipboard!')
  }

  function generateShareLink() {
    try {
      const shareData = keys.value.map(k => ({
        ...k,
        label: k.label || getActionLabel(k.action) || k.action,
      }))
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(shareData))))
      shareLink.value = `https://shortkeys.app/share#${encoded}`
      navigator.clipboard.writeText(shareLink.value)
      showSnack('Share link copied!')
    } catch {
      showSnack('Failed to generate share link', 'danger')
    }
  }

  function shareGroup(group: string) {
    const groupShortcuts = keys.value.filter((k) => (k.group || DEFAULT_GROUP) === group)
    try {
      const shareData = groupShortcuts.map(k => ({
        ...k,
        label: k.label || getActionLabel(k.action) || k.action,
      }))
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(shareData))))
      const url = `https://shortkeys.app/share#${encoded}`
      navigator.clipboard.writeText(url)
      showSnack(`Share link for "${group}" copied!`)
    } catch {
      showSnack('Failed to generate share link', 'danger')
    }
  }

  async function publishToCommunity(group: string) {
    const groupShortcuts = keys.value.filter((k) => (k.group || DEFAULT_GROUP) === group)
    if (groupShortcuts.length === 0) {
      showSnack('No shortcuts in this group to publish.', 'danger')
      return
    }

    try {
      if (!await hasFirefoxDataConsent(FIREFOX_DATA_TYPES)) {
        showSnack('Allow data transmission in Shortkeys settings before publishing a community pack.', 'danger')
        return
      }
    } catch (error) {
      console.error('Failed to check Firefox data consent:', error)
      showSnack('Could not check data consent. The community pack was not sent.', 'danger')
      return
    }

    const packData = {
      name: group,
      icon: '📦',
      description: '',
      author: '',
      shortcuts: groupShortcuts.map((s) => {
        const { id, group: _g, enabled, ...rest } = s
        return {
          ...rest,
          label: s.label || s.action,
        }
      }),
    }

    const json = JSON.stringify(packData, null, 2)
    const fileName = `${group.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`
    const title = encodeURIComponent(`Community pack: ${group}`)
    const body = encodeURIComponent(`## New community pack submission\n\n**Pack name:** ${group}\n**File name:** \`packs/community/${fileName}\`\n\n### Pack JSON\n\n\`\`\`json\n${json}\n\`\`\`\n\nPlease fill in the \`description\`, \`author\`, and \`icon\` fields before submitting.`)
    const url = `https://github.com/crittermike/shortkeys/issues/new?title=${title}&body=${body}&labels=community-pack`
    window.open(url, '_blank')
    showSnack('GitHub issue opened — fill in the details and submit!')
  }

  return { importJson, shareLink, importKeys, copyExport, generateShareLink, shareGroup, publishToCommunity }
}
