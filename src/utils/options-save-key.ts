/**
 * Whether a keydown is Ctrl+S (Cmd+S on Mac) and should save shortcuts on the options page.
 * Works inside text fields, so a label or URL can be saved without reaching for the mouse.
 * Events already handled (e.g. the shortcut recorder capturing "ctrl+s") are left alone.
 */
export function isSaveKey(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented'>,
): boolean {
  if (e.defaultPrevented || e.altKey || e.shiftKey) return false
  if (!e.ctrlKey && !e.metaKey) return false
  return e.key === 's' || e.key === 'S'
}
