import { getAvailableActionCategories, getActionLabel } from './actions-registry'
import { needsActionSettings } from './action-parameters'
import { isShortcutAvailable, type GroupSettings, type KeySetting } from './url-matching'
import { detectConflicts } from './shortcut-conflicts'

export interface PaletteItem {
  id: string
  action: string
  label: string
  category?: string
  description?: string
  key?: string
  shortcut?: KeySetting
}

export function isPaletteAction(action: string): boolean {
  return action !== 'disable' && !needsActionSettings(action) && !!getActionLabel(action)
}

export function getPaletteItems(keys: KeySetting[], url: string, groups: Record<string, GroupSettings>, query = ''): PaletteItem[] {
  const items: PaletteItem[] = keys
    .filter(key => key.action && key.key && isShortcutAvailable(key, url, groups))
    .map((key, index) => ({
      id: key.id || `shortcut:${index}`,
      action: key.action,
      label: key.label || getActionLabel(key.action) || key.action,
      description: getActionLabel(key.action),
      key: key.key,
      shortcut: key,
    }))

  // Suppress even disabled or restricted assignments, so built-ins cannot bypass their rules.
  const assigned = new Set(keys.map(key => key.action))
  for (const [category, actions] of Object.entries(getAvailableActionCategories())) {
    for (const action of actions) {
      if (!isPaletteAction(action.value) || assigned.has(action.value)) continue
      items.push({ id: `action:${action.value}`, action: action.value, label: action.label, category, description: action.description })
    }
  }
  // Every word must appear somewhere, in any order, so "google search" finds "Search Google".
  // Items containing the whole phrase rank first, so exact queries keep their top result.
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ')
  const words = phrase.split(' ').filter(Boolean)
  const phraseMatches: PaletteItem[] = []
  const wordMatches: PaletteItem[] = []
  for (const item of items) {
    const fields = [item.label, item.key, item.action, item.category, item.description].map(field => (field || '').toLowerCase())
    if (!words.every(word => fields.some(field => field.includes(word)))) continue
    if (fields.some(field => field.replace(/\s+/g, ' ').includes(phrase))) phraseMatches.push(item)
    else wordMatches.push(item)
  }
  return [...phraseMatches, ...wordMatches]
}

/** Moves the palette selection by delta, wrapping at either end. */
export function stepPaletteIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0
  const next = current + delta
  return ((next % length) + length) % length
}

/** Warnings for a key recorded in the popup's quick-add form, checked against the saved shortcuts. */
export function getQuickAddKeyWarnings(key: string, keys: KeySetting[], mac?: boolean): string[] {
  if (!key) return []
  const conflicts = detectConflicts([...keys, { key, action: '' }], mac).get(keys.length) || []
  return conflicts.map((conflict) => {
    if (conflict.type === 'browser') return conflict.message
    const names = (conflict.duplicateIndices || []).map((i) => `"${keys[i].label || getActionLabel(keys[i].action) || keys[i].action}"`)
    return `Already used by ${names.join(', ')}.`
  })
}
