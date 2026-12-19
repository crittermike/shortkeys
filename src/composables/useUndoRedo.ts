import { ref, computed, toRaw } from 'vue'
import type { KeySetting } from '@/utils/url-matching'
import { saveKeys } from '@/utils/storage'

const undoStack = ref<KeySetting[][]>([])
const redoStack = ref<KeySetting[][]>([])
const lastActionLabel = ref('')
const MAX_UNDO_DEPTH = 20

// We need a reference to the shared keys array — set via init
let keysRef: { value: KeySetting[] } | null = null

function init(keys: { value: KeySetting[] }) {
  keysRef = keys
}

export interface UndoEntry {
  snapshot: KeySetting[]
  prevUndo: KeySetting[][]
  prevRedo: KeySetting[][]
  prevLabel: string
  version: number
}

// Bumped by every history change so a rollback can tell whether its entry is still the latest
let historyVersion = 0

function pushUndo(label: string): UndoEntry | null {
  if (!keysRef) return null
  const prevUndo = toRaw(undoStack.value).slice()
  const prevRedo = toRaw(redoStack.value).slice()
  const prevLabel = lastActionLabel.value
  const snapshot: KeySetting[] = JSON.parse(JSON.stringify(keysRef.value))
  undoStack.value.push(snapshot)
  if (undoStack.value.length > MAX_UNDO_DEPTH) {
    undoStack.value.shift()
  }
  redoStack.value = []
  lastActionLabel.value = label
  return { snapshot, prevUndo, prevRedo, prevLabel, version: ++historyVersion }
}

/**
 * Undoes the history effects of a pushUndo whose change was rolled back (e.g. a failed save).
 * Restores the exact prior history when nothing happened since; otherwise drops the entry and
 * strips the rolled-back shortcuts from every snapshot so undo/redo can't bring them back.
 */
function rollbackUndo(entry: UndoEntry | null, removedIds: ReadonlySet<string> = new Set()) {
  if (!entry) return
  const isLatest = entry.version === historyVersion
  // Advance so an older outstanding entry can't later restore history captured before this rollback
  historyVersion++
  if (isLatest) {
    undoStack.value = entry.prevUndo
    redoStack.value = entry.prevRedo
    lastActionLabel.value = entry.prevLabel
    return
  }
  const index = undoStack.value.lastIndexOf(entry.snapshot)
  if (index !== -1) undoStack.value.splice(index, 1)
  if (removedIds.size === 0) return
  // Strip in place so snapshots held by other outstanding entries stay identical and clean
  const isRemoved = (k: KeySetting) => !!k.id && removedIds.has(k.id)
  for (const snap of [...toRaw(undoStack.value), ...toRaw(redoStack.value)]) {
    for (let i = snap.length - 1; i >= 0; i--) {
      if (isRemoved(snap[i])) snap.splice(i, 1)
    }
  }
}

async function undo() {
  if (!keysRef || undoStack.value.length === 0) return
  historyVersion++
  redoStack.value.push(JSON.parse(JSON.stringify(keysRef.value)))
  keysRef.value = undoStack.value.pop()!
  await saveKeys(keysRef.value)
}

async function redo() {
  if (!keysRef || redoStack.value.length === 0) return
  historyVersion++
  undoStack.value.push(JSON.parse(JSON.stringify(keysRef.value)))
  keysRef.value = redoStack.value.pop()!
  await saveKeys(keysRef.value)
}

const canUndo = computed(() => undoStack.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)

export function useUndoRedo() {
  return {
    undoStack,
    redoStack,
    lastActionLabel,
    MAX_UNDO_DEPTH,
    init,
    pushUndo,
    rollbackUndo,
    undo,
    redo,
    canUndo,
    canRedo,
  }
}
