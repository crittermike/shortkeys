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

// Imports run one at a time, so a failed import's rollback finishes before the next one picks ids
let importQueue: Promise<void> = Promise.resolve()

export function useImportExport() {
  const { keys, ensureIds, persistShortcuts, removeSavedShortcuts } = useShortcuts()
  const { showSnack } = useToast()

  const importJson = ref('')
  const shareLink = ref('')

  function importKeys(): Promise<void> {
    const submitted = importJson.value
    const run = importQueue.then(() => importSubmitted(submitted))
    importQueue = run.catch(() => {})
    return run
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

    const { pushUndo, rollbackUndo, undoStack, redoStack } = useUndoRedo()
    // Also reserve ids still in undo/redo history, so a failed import can't strip a deleted original from it
    const reserved = keys.value.concat(...undoStack.value, ...redoStack.value)
    const undoEntry = pushUndo('Shortcuts imported')
    const imported = assignUniqueIds(valid, reserved)
    keys.value = keys.value.concat(imported)
    ensureIds()
    const importedIds = new Set(imported.map((k) => k.id))
    let result: { ok: boolean; warning: string }
    // persistShortcuts only throws while preparing the list, before anything reaches storage
    let wroteToStorage = true
    try {
      result = await persistShortcuts()
    } catch {
      result = { ok: false, warning: '' }
      wroteToStorage = false
      showSnack('Failed to save shortcuts. Please try again.', 'danger')
    }
    if (!result.ok) {
      // Roll back only the imported batch so a retry doesn't append it twice; keep the pasted JSON
      keys.value = keys.value.filter((k) => !importedIds.has(k.id))
      rollbackUndo(undoEntry, importedIds)
      // A save started while this one was pending may have stored the batch; take it back out
      if (wroteToStorage && !(await removeFromStorage(importedIds))) {
        showSnack('Import failed, and some of its shortcuts may still be saved. Reload this page and check your shortcuts.', 'danger')
      }
      return
    }
    // Don't wipe a newer paste made while the save was pending
    if (importJson.value === submitted) importJson.value = ''
    showSnack(withSaveWarning(importSummary(valid.length, entries.length - valid.length), result.warning))
  }

  async function removeFromStorage(ids: ReadonlySet<string>): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await removeSavedShortcuts(ids)
        return true
      } catch (e) {
        console.error('[Shortkeys] Failed to remove a failed import from storage:', e)
      }
    }
    return false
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

  return { importJson, shareLink, importKeys, copyExport, generateShareLink, shareGroup, publishToCommunity }
}
