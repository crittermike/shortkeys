import type { KeySetting } from './url-matching'

/**
 * Warning for saved rows with only a key or only an action: they're kept but can never fire.
 * Disabled rows are skipped (the user turned them off on purpose), and non-string values count as missing.
 */
export function incompleteShortcutsWarning(list: KeySetting[]): string {
  const filled = (value: unknown) => typeof value === 'string' && value.trim() !== ''
  const count = list.filter((k) => k.enabled !== false && (!filled(k.key) || !filled(k.action))).length
  if (count === 0) return ''
  return `${count} ${count === 1 ? 'shortcut is' : 'shortcuts are'} missing a key or action and won't run.`
}

/** Appends a save warning to a follow-up toast message. */
export function withSaveWarning(message: string, warning: string): string {
  return warning ? `${message} ${warning}` : message
}
