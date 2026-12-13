import type { KeySetting } from './url-matching'

/**
 * Fetch the full key shortcut config given a keyboard combo.
 */
export function fetchConfig(keys: KeySetting[], keyCombo: string): KeySetting | false {
  let returnKey: KeySetting | false = false
  const combo = normalizeShortcutKey(keyCombo)
  if (keys.length > 0) {
    keys.forEach((key) => {
      if (key.key != null && normalizeShortcutKey(key.key) === combo) {
        returnKey = key
      }
    })
  }
  return returnKey
}

/**
 * Determine whether a keyboard shortcut should be suppressed based on
 * the active element and the shortcut's configuration. For multi-key
 * sequences, pass the full sequence so its own settings are used.
 */
export function shouldStopCallback(
  element: { tagName: string; classList: { contains(cls: string): boolean }; isContentEditable?: boolean; getAttribute?: (name: string) => string | null },
  combo: string,
  keys: KeySetting[],
  sequence?: string,
): boolean {
  // Mousetrap passes only the current step as `combo` for sequences like "g i".
  const keySetting = fetchConfig(keys, sequence || combo)

  if (element.classList && element.classList.contains('mousetrap')) {
    return true
  } else if (!keySetting || !keySetting.activeInInputs) {
    const role = element.getAttribute?.('role')
    return (
      element.tagName === 'INPUT' ||
      element.tagName === 'SELECT' ||
      element.tagName === 'TEXTAREA' ||
      element.isContentEditable === true ||
      role === 'textbox' ||
      role === 'combobox' ||
      role === 'searchbox'
    )
  } else {
    return false
  }
}

/**
 * Normalize a stored shortcut key the way bindings are registered: trimmed,
 * with inner whitespace runs collapsed to one space, and lowercased.
 * Mousetrap collapses whitespace itself when binding, so this keeps config
 * lookups and trigger() targets consistent with the registered bindings.
 */
export function normalizeShortcutKey(key: string): string {
  return key.trim().toLowerCase().split(/\s+/).join(' ')
}

/**
 * Normalize a "Trigger another shortcut" target to match how bindings are
 * registered (lowercased), so mixed case or stray spaces still trigger.
 */
export function normalizeTriggerKey(trigger: string): string {
  return normalizeShortcutKey(trigger)
}
