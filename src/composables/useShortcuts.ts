import { ref, watch } from 'vue'
import { v4 as uuid } from 'uuid'
import type { KeySetting } from '@/utils/url-matching'
import { incompleteShortcutsWarning, withSaveWarning } from '@/utils/save-warning'
import { saveKeys, loadKeys } from '@/utils/storage'
import { useToast } from './useToast'
import { useUndoRedo } from './useUndoRedo'
import { needsActionSettings } from '@/utils/action-parameters'
import { enqueueWrite } from '@/utils/write-queue'

const keys = ref<KeySetting[]>([])
const expandedRow = ref<number | null>(null)
const dirty = ref(false)
let savedSnapshot = ''

const ACTIONS_NEEDING_EXPANSION = [
  'javascript', 'openbookmark', 'openbookmarknewtab', 'openbookmarkbackgroundtab',
  'openbookmarkbackgroundtabandclose', 'gototab', 'gototabbytitle', 'gototabbyindex',
  'buttonnexttab', 'openapp', 'trigger', 'openurl', 'inserttext', 'macro',
]

function ensureIds(list: KeySetting[] = keys.value) {
  list.forEach((key) => {
    if (!key.id) key.id = uuid()
    if (key.enabled === undefined) key.enabled = true
  })
}

function addShortcut() {
  keys.value.push({ id: uuid(), enabled: true } as KeySetting)
}

function normalizeSites(list: KeySetting[]) {
  list.forEach((key) => {
    key.sites = key.sites || ''
    key.sitesArray = key.sites.split('\n')
  })
}

/**
 * Saves and toasts; `ok` is false when storage rejected the save, `warning` is the incomplete-shortcuts
 * warning ('' if none). Writes run one at a time and read `keys` when they start. `stage` builds rows
 * to save after `keys`; they're only added to `keys` once storage accepts them, right after `onSaved`
 * runs, so a failed save leaves `keys` untouched.
 */
function persistShortcuts(
  stage?: (current: KeySetting[]) => KeySetting[],
  onSaved?: () => void,
): Promise<{ ok: boolean; warning: string }> {
  return enqueueWrite(async () => {
    const { showSnack } = useToast()
    ensureIds()
    const staged = stage ? stage(keys.value) : []
    ensureIds(staged)
    // Empty shortcuts (no key and no action) aren't saved
    const blank = new Set(keys.value.filter((k) => !(k.key || k.action)))
    // Save a detached copy, so edits made while storage is pending stay unsaved
    const toSave: KeySetting[] = JSON.parse(JSON.stringify(keys.value.filter((k) => !blank.has(k)).concat(staged)))
    normalizeSites(toSave)
    const snapshot = JSON.stringify(toSave)
    try {
      const area = await saveKeys(toSave)
      onSaved?.()
      // Drop rows that were empty when saving started, unless they got a key or action meanwhile
      keys.value = keys.value.filter((k) => !blank.has(k) || k.key || k.action).concat(staged)
      normalizeSites(keys.value)
      savedSnapshot = snapshot
      // Edits made while the save was pending are still unsaved
      dirty.value = JSON.stringify(keys.value) !== savedSnapshot
      const saved = area === 'sync' ? 'Shortcuts saved & synced!' : 'Shortcuts saved (local only -- too large to sync)'
      const warning = incompleteShortcutsWarning(toSave)
      showSnack(withSaveWarning(saved, warning))
      return { ok: true, warning }
    } catch (e) {
      console.error('[Shortkeys] Failed to save shortcuts:', e)
      showSnack(
        'Failed to save shortcuts. Your browser may not support storage in this mode. Check the browser console for details.',
        'danger'
      )
      return { ok: false, warning: '' }
    }
  })
}

/** Saves and toasts; resolves to the incomplete-shortcuts warning ('' if none) so follow-up toasts can keep it. */
async function saveShortcuts(): Promise<string> {
  return (await persistShortcuts()).warning
}

async function deleteShortcut(index: number) {
  const { pushUndo } = useUndoRedo()
  const { showSnack } = useToast()
  const { undo } = useUndoRedo()
  pushUndo('Shortcut deleted')
  keys.value.splice(index, 1)
  if (expandedRow.value === index) expandedRow.value = null
  const warning = await saveShortcuts()
  showSnack(withSaveWarning('Shortcut deleted', warning), 'success', { label: 'Undo', handler: undo })
}

function cloneShortcut(index: number) {
  const original = keys.value[index]
  const clone = { ...JSON.parse(JSON.stringify(original)), id: uuid() }
  keys.value.splice(index + 1, 0, clone)
}

function toggleDetails(index: number) {
  expandedRow.value = expandedRow.value === index ? null : index
}

function onActionChange(row: KeySetting, index: number, action: string) {
  row.action = action
  if (action === 'macro') {
    if (!row.macroSteps) row.macroSteps = []
  }
  if (needsActionSettings(action)) {
    expandedRow.value = index
  }
}

function toggleEnabled(row: KeySetting) {
  row.enabled = row.enabled === false ? true : false
}

function needsUserScripts(): boolean {
  if (import.meta.env.BROWSER === 'firefox') return false
  const hasJs = keys.value.some((k) => k.action === 'javascript')
  if (!hasJs) return false
  try {
    ;(chrome as any).userScripts.register
    return false
  } catch {
    return true
  }
}

async function loadSavedKeys() {
  const saved = await loadKeys()
  if (saved) {
    keys.value = JSON.parse(saved)
    ensureIds()
  }
  savedSnapshot = JSON.stringify(keys.value)
  dirty.value = false
}

// Deep watch keys to track unsaved changes
watch(keys, (newKeys) => {
  if (!savedSnapshot) return
  dirty.value = JSON.stringify(newKeys) !== savedSnapshot
}, { deep: true })

export function useShortcuts() {
  return {
    keys,
    expandedRow,
    ACTIONS_NEEDING_EXPANSION,
    ensureIds,
    addShortcut,
    saveShortcuts,
    persistShortcuts,
    deleteShortcut,
    cloneShortcut,
    toggleDetails,
    onActionChange,
    toggleEnabled,
    needsUserScripts,
    dirty,
    loadSavedKeys,
  }
}
