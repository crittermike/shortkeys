import { v4 as uuid } from 'uuid'

/** Drops empty or invalid shortcut entries before import (#472/#598). */
export function filterValidShortcuts(shortcuts: unknown[]): any[] {
  return shortcuts.filter((k: any) => k && typeof k === 'object' && (k.key || k.action))
}

/**
 * Gives each imported shortcut an id that is not already taken by a stored shortcut or an
 * earlier entry in the same import, so share links and exports can be imported repeatedly.
 */
export function assignUniqueIds<T extends { id?: unknown }>(imported: T[], existing: { id?: unknown }[]): (T & { id: string })[] {
  const taken = new Set(existing.map((k) => k?.id).filter(Boolean))
  return imported.map((s) => {
    // Non-string ids from pasted JSON get a fresh one, so later id comparisons are by value
    const id = typeof s.id === 'string' && s.id && !taken.has(s.id) ? s.id : uuid()
    taken.add(id)
    return { ...s, id }
  })
}

export type ImportShortcutsResponse = { success: true; count: number } | { error: string }

interface ImportStorage {
  loadKeys: () => Promise<string | undefined>
  saveKeys: (keys: unknown[]) => Promise<unknown>
}

/** Appends valid shared shortcuts to the stored ones. Always resolves, so callers can always respond. */
export async function importSharedShortcuts(
  shortcuts: unknown[],
  storage: ImportStorage,
): Promise<ImportShortcutsResponse> {
  try {
    const raw = await storage.loadKeys()
    const parsed = JSON.parse(raw || '[]')
    const existing: unknown[] = Array.isArray(parsed) ? parsed : []
    const newShortcuts = assignUniqueIds(filterValidShortcuts(shortcuts), existing as { id?: string }[])
    await storage.saveKeys(existing.concat(newShortcuts))
    return { success: true, count: newShortcuts.length }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
