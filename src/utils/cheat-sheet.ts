import { DEFAULT_GROUP } from './default-group'
import type { KeySetting } from './url-matching'

export interface CheatSheetSection {
  /** Group heading, or null when every shortcut shares one group and no heading is needed. */
  name: string | null
  keys: KeySetting[]
}

/**
 * Splits the cheat sheet's active shortcuts into sections by group, in the options page's
 * order: "My Shortcuts" first, then other groups as they first appear.
 */
export function getCheatSheetSections(keys: KeySetting[]): CheatSheetSection[] {
  const active = keys.filter((k) => k.key && k.action && k.enabled !== false)
  const byGroup = new Map<string, KeySetting[]>()
  for (const k of active) {
    const name = k.group?.trim() || DEFAULT_GROUP
    if (!byGroup.has(name)) byGroup.set(name, [])
    byGroup.get(name)!.push(k)
  }
  if (byGroup.size <= 1) return active.length ? [{ name: null, keys: active }] : []
  const names = [...byGroup.keys()].sort((a, b) => Number(b === DEFAULT_GROUP) - Number(a === DEFAULT_GROUP))
  return names.map((name) => ({ name, keys: byGroup.get(name)! }))
}
