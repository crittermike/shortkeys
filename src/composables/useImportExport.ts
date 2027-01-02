import { ref } from 'vue'
import { useShortcuts } from './useShortcuts'
import { withSaveWarning } from '@/utils/save-warning'
import { useToast } from './useToast'
import { useUndoRedo } from './useUndoRedo'
import { DEFAULT_GROUP } from '@/utils/default-group'
import { getActionLabel } from '../utils/actions-registry'
import { assignUniqueIds, filterValidShortcuts } from '@/utils/import-shortcuts'
import { FIREFOX_DATA_TYPES, hasFirefoxDataConsent } from '@/utils/firefox-consent'

function importSummary(added: number, skipped: number): string {
  const message = `Imported successfully! Added ${added} ${added === 1 ? 'shortcut' : 'shortcuts'}.`
  if (skipped === 0) return message
  return `${message} Skipped ${skipped} ${skipped === 1 ? 'entry' : 'entries'} without a key or action.`
}

export function backupFileName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `shortkeys-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`
}

// True when the drag carries files (not selected text), so text drops into the box keep working
export function isFileDrag(dataTransfer: DataTransfer | null | undefined): boolean {
  return !!dataTransfer && Array.from(dataTransfer.types || []).includes('Files')
}

// Shared across Import tab instances, like the shortcuts themselves
const importing = ref(false)

export function useImportExport() {
  const { keys, persistShortcuts } = useShortcuts()
  const { showSnack } = useToast()

  const importJson = ref('')
  const shareLink = ref('')

  async function importKeys() {
    // One import at a time, so a double click can't save the same batch twice
    if (importing.value) return
    importing.value = true
    try {
      await importSubmitted(importJson.value)
    } finally {
      importing.value = false
    }
  }

  async function importSubmitted(submitted: string) {
    let parsed: any
    try {
      parsed = JSON.parse(submitted)
    } catch {
      showSnack('Invalid JSON. Please check and try again.', 'danger')
      return
    }

    const entries: unknown[] = Array.isArray(parsed) ? parsed : [parsed]
    // Filter out empty/invalid shortcuts (#472/#598)
    const valid = filterValidShortcuts(entries)
    if (valid.length === 0) {
      showSnack('No shortcuts to import. Each shortcut needs a "key" or an "action".', 'danger')
      return
    }

    const { pushUndo } = useUndoRedo()
    let result: { ok: boolean; warning: string }
    try {
      // keys and undo history only change once storage accepts the batch, so a failure leaves nothing to undo
      // IDs are picked when the save runs, so they can't collide with rows restored by an earlier Undo
      result = await persistShortcuts((current) => assignUniqueIds(valid, current), () => pushUndo('Shortcuts imported'))
    } catch {
      showSnack('Failed to save shortcuts. Please try again.', 'danger')
      return
    }
    // On failure persistShortcuts already showed why; keep the pasted JSON so the user can retry
    if (!result.ok) return
    // Don't wipe a newer paste made while the save was pending
    if (importJson.value === submitted) importJson.value = ''
    showSnack(withSaveWarning(importSummary(valid.length, entries.length - valid.length), result.warning))
  }

  async function loadImportFile(file: File | undefined) {
    if (!file) return
    try {
      importJson.value = await file.text()
    } catch {
      showSnack(`Could not read ${file.name}. Open it in an editor and paste its contents instead.`, 'danger')
      return
    }
    showSnack(`Loaded ${file.name}. Check it, then select Import JSON.`)
  }

  async function copyToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }

  async function copyExport() {
    if (await copyToClipboard(JSON.stringify(keys.value, null, 2))) {
      showSnack('Copied to clipboard!')
    } else {
      showSnack('Could not copy to clipboard. Select the text and copy it manually.', 'danger')
    }
  }

  function downloadExport() {
    let url = ''
    try {
      const blob = new Blob([JSON.stringify(keys.value, null, 2)], { type: 'application/json' })
      url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = backupFileName(new Date())
      link.click()
    } catch {
      showSnack('Could not download the backup. Use Copy JSON instead.', 'danger')
      return
    } finally {
      // Revoke after the click has started the download
      if (url) setTimeout(() => URL.revokeObjectURL(url), 0)
    }
    showSnack('Backup downloaded.')
  }

  async function generateShareLink() {
    try {
      const shareData = keys.value.map(k => ({
        ...k,
        label: k.label || getActionLabel(k.action) || k.action,
      }))
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(shareData))))
      shareLink.value = `https://shortkeys.app/share#${encoded}`
    } catch {
      showSnack('Failed to generate share link', 'danger')
      return
    }
    if (await copyToClipboard(shareLink.value)) {
      showSnack('Share link copied!')
    } else {
      showSnack('Could not copy the share link. Copy it from the box below.', 'danger')
    }
  }

  async function shareGroup(group: string) {
    const groupShortcuts = keys.value.filter((k) => (k.group || DEFAULT_GROUP) === group)
    let url: string
    try {
      const shareData = groupShortcuts.map(k => ({
        ...k,
        label: k.label || getActionLabel(k.action) || k.action,
      }))
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(shareData))))
      url = `https://shortkeys.app/share#${encoded}`
    } catch {
      showSnack('Failed to generate share link', 'danger')
      return
    }
    if (await copyToClipboard(url)) {
      showSnack(`Share link for "${group}" copied!`)
    } else {
      showSnack(`Could not copy the share link for "${group}" to the clipboard.`, 'danger')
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

  return { importJson, shareLink, importing, importKeys, loadImportFile, copyExport, downloadExport, generateShareLink, shareGroup, publishToCommunity }
}
