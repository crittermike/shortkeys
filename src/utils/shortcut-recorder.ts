/**
 * Value the recorder should emit when recording stops, or null to emit nothing.
 * Recorded keys always win. With `restoreOnEmpty`, stopping without any key
 * (Stop, click outside or the idle timeout) restores the shortcut from before
 * recording instead of leaving it blank.
 */
export function recordingStopValue(
  previousValue: string,
  recordedKeys: readonly string[],
  restoreOnEmpty: boolean,
): string | null {
  if (recordedKeys.length > 0) return recordedKeys.join(' ')
  if (restoreOnEmpty && previousValue) return previousValue
  return null
}

/** Physical modifier keys, which the recorder never records on their own. */
export const MODIFIER_CODES: readonly string[] = [
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
  'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
]

export type RecordedKeyEvent = Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code'>

const CODE_MAP: Record<string, string> = {
  'Space': 'space', 'ArrowUp': 'up', 'ArrowDown': 'down',
  'ArrowLeft': 'left', 'ArrowRight': 'right', 'Escape': 'escape',
  'Enter': 'enter', 'Backspace': 'backspace', 'Delete': 'del',
  'Tab': 'tab', 'Home': 'home', 'End': 'end',
  'PageUp': 'pageup', 'PageDown': 'pagedown', 'Insert': 'ins',
  'CapsLock': 'capslock', 'Minus': '-', 'Equal': '=',
  'BracketLeft': '[', 'BracketRight': ']', 'Backslash': '\\',
  'Semicolon': ';', 'Quote': "'", 'Comma': ',',
  'Period': '.', 'Slash': '/', 'Backquote': '`',
  // Mousetrap names the numpad operators by their character, not "add"/"subtract"
  'NumpadAdd': 'plus', 'NumpadSubtract': '-', 'NumpadMultiply': '*',
  'NumpadDivide': '/', 'NumpadDecimal': '.',
}

/**
 * Whether the recorder should record this physical key. Mousetrap only matches
 * the key names it knows, so keys like Pause, ScrollLock, NumLock, ContextMenu,
 * F20+ and NumpadEqual would save a shortcut that can never fire.
 */
export function isRecordableCode(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(CODE_MAP, code) || /^(Key[A-Z]|Digit\d|Numpad\d|NumpadEnter|F([1-9]|1\d))$/.test(code)
}

/**
 * Converts a keydown into a Mousetrap combo string such as "ctrl+shift+k".
 * Uses e.code (physical key) because e.key produces unicode with Alt on Mac.
 */
export function keyToString(e: RecordedKeyEvent): string {
  const parts: string[] = []
  if (e.metaKey) parts.push('meta')
  if (e.ctrlKey) parts.push('ctrl')
  if (e.altKey) parts.push('alt')
  if (e.shiftKey) parts.push('shift')

  let key: string
  const code = e.code
  if (CODE_MAP[code]) {
    key = CODE_MAP[code]
  } else if (code.startsWith('Key')) {
    key = code.slice(3).toLowerCase()
  } else if (code.startsWith('Digit')) {
    key = code.slice(5)
  } else if (code.startsWith('Numpad')) {
    key = code.slice(6).toLowerCase()
  } else if (code.startsWith('F') && /^F\d+$/.test(code)) {
    key = code.toLowerCase()
  } else {
    // Fallback: derive from e.code to avoid unicode chars (e.g. Alt on Mac)
    key = code.toLowerCase()
  }

  parts.push(key)
  return parts.join('+')
}
