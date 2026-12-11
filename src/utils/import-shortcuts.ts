import { v4 as uuid } from 'uuid'

/** Drops empty or invalid shortcut entries before import (#472/#598). */
export function filterValidShortcuts(shortcuts: unknown[]): any[] {
  return shortcuts.filter((k: any) => k && typeof k === 'object' && (k.key || k.action))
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
    const existing = JSON.parse(raw || '[]')
    const newShortcuts = filterValidShortcuts(shortcuts).map((s) => ({ ...s, id: s.id || uuid() }))
    await storage.saveKeys(existing.concat(newShortcuts))
    return { success: true, count: newShortcuts.length }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
