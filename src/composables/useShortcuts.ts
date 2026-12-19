import { ref, watch } from 'vue'
import { v4 as uuid } from 'uuid'
import type { KeySetting } from '@/utils/url-matching'
import { incompleteShortcutsWarning, withSaveWarning } from '@/utils/save-warning'
import { saveKeys, loadKeys, removeStoredKeys } from '@/utils/storage'
import { useToast } from './useToast'
import { useUndoRedo } from './useUndoRedo'
import { needsActionSettings } from '@/utils/action-parameters'

const keys = ref<KeySetting[]>([])
const expandedRow = ref<number | null>(null)
const dirty = ref(false)
let savedSnapshot = ''

const ACTIONS_NEEDING_EXPANSION = [
  'javascript', 'openbookmark', 'openbookmarknewtab', 'openbookmarkbackgroundtab',
  'openbookmarkbackgroundtabandclose', 'gototab', 'gototabbytitle', 'gototabbyindex',
  'buttonnexttab', 'openapp', 'trigger', 'openurl', 'inserttext', 'macro',
]

function ensureIds() {
  keys.value.forEach((key) => {
    if (!key.id) key.id = uuid()
    if (key.enabled === undefined) key.enabled = true
  })
}

function addShortcut() {
  keys.value.push({ id: uuid(), enabled: true } as KeySetting)
}

/** Saves and toasts; `ok` is false when storage rejected the save, `warning` is the incomplete-shortcuts warning ('' if none). */
async function persistShortcuts(): Promise<{ ok: boolean; warning: string }> {
  const { showSnack } = useToast()
  ensureIds()
  // Strip empty shortcuts that have no key and no action
  keys.value = keys.value.filter((k) => k.key || k.action)
  keys.value.forEach((key) => {
    key.sites = key.sites || ''
    key.sitesArray = key.sites.split('\n')
  })
  try {
    const area = await saveKeys(keys.value)
    savedSnapshot = JSON.stringify(keys.value)
    dirty.value = false
    const saved = area === 'sync' ? 'Shortcuts saved & synced!' : 'Shortcuts saved (local only -- too large to sync)'
    const warning = incompleteShortcutsWarning(keys.value)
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
}

/** Saves and toasts; resolves to the incomplete-shortcuts warning ('' if none) so follow-up toasts can keep it. */
async function saveShortcuts(): Promise<string> {
  return (await persistShortcuts()).warning
}

/**
 * Removes shortcuts from storage without a toast, keeping any newer save made elsewhere, and
 * records what storage now holds so `dirty` reflects it. Rejects if storage can't be updated.
 */
async function removeSavedShortcuts(ids: ReadonlySet<string>): Promise<void> {
  const stored = await removeStoredKeys(ids)
  savedSnapshot = JSON.stringify(stored)
  dirty.value = JSON.stringify(keys.value) !== savedSnapshot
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
    removeSavedShortcuts,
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
