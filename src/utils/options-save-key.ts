/**
 * Whether a keydown is Ctrl+S (Cmd+S on Mac) and should save shortcuts on the options page.
 * Works inside text fields, so a label or URL can be saved without reaching for the mouse.
 * On non-Latin keyboard layouts the physical S key matches too.
 * Events already handled (e.g. the shortcut recorder capturing "ctrl+s") are left alone.
 */
export function isSaveKey(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented'>,
): boolean {
  if (e.defaultPrevented || e.altKey || e.shiftKey) return false
  if (!e.ctrlKey && !e.metaKey) return false
  if (e.key === 's' || e.key === 'S') return true
  // Non-Latin layouts report e.g. 'ы'; fall back to the physical key only then, so Dvorak's Ctrl+O doesn't save
  return e.code === 'KeyS' && !/^[a-z]$/i.test(e.key)
}
