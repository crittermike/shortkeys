// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import Mousetrap from 'mousetrap'
import { isRecordableCode, keyToString as recorderKeyToString, MODIFIER_CODES } from '../src/utils/shortcut-recorder'

/**
 * Tests for the ShortcutRecorder key capture logic.
 * Uses e.code (physical key) to avoid unicode issues with Alt on Mac.
 * Supports ctrl+meta together and multi-key sequences (e.g. "j j").
 */

interface MockKeyEvent {
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  key: string
  code: string
}

// Mirrors captureKey in ShortcutRecorder.vue: modifiers alone and keys Mousetrap can't match record nothing
function keyToString(e: MockKeyEvent): string | null {
  if (MODIFIER_CODES.includes(e.code) || !isRecordableCode(e.code)) return null
  return recorderKeyToString(e)
}

/** Simulate recording a sequence of keys */
function recordSequence(events: MockKeyEvent[]): string {
  const keys: string[] = []
  for (const e of events) {
    const result = keyToString(e)
    if (result) keys.push(result)
  }
  return keys.join(' ')
}

const noMods = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }

describe('ShortcutRecorder key capture', () => {
  it('captures simple letter key', () => {
    expect(keyToString({ ...noMods, key: 'a', code: 'KeyA' })).toBe('a')
  })

  it('captures ctrl+key combo', () => {
    expect(keyToString({ ...noMods, ctrlKey: true, key: 'b', code: 'KeyB' })).toBe('ctrl+b')
  })

  it('captures ctrl+shift+key combo', () => {
    expect(keyToString({ ...noMods, ctrlKey: true, shiftKey: true, key: 'K', code: 'KeyK' })).toBe('ctrl+shift+k')
  })

  it('captures alt+key using physical key (not unicode)', () => {
    expect(keyToString({ ...noMods, altKey: true, key: '¬', code: 'KeyL' })).toBe('alt+l')
  })

  it('captures alt+key with other unicode chars', () => {
    expect(keyToString({ ...noMods, altKey: true, key: 'π', code: 'KeyP' })).toBe('alt+p')
  })

  it('captures meta (Cmd) as meta', () => {
    expect(keyToString({ ...noMods, metaKey: true, key: 't', code: 'KeyT' })).toBe('meta+t')
  })

  it('captures ctrl+meta together', () => {
    expect(keyToString({ ...noMods, metaKey: true, ctrlKey: true, key: 'o', code: 'KeyO' }))
      .toBe('meta+ctrl+o')
  })

  it('captures ctrl+meta+shift together', () => {
    expect(keyToString({ ...noMods, metaKey: true, ctrlKey: true, shiftKey: true, key: 'A', code: 'KeyA' }))
      .toBe('meta+ctrl+shift+a')
  })

  it('captures all four modifiers together', () => {
    expect(keyToString({ metaKey: true, ctrlKey: true, altKey: true, shiftKey: true, key: 'x', code: 'KeyX' }))
      .toBe('meta+ctrl+alt+shift+x')
  })

  it('ignores standalone modifier keys', () => {
    expect(keyToString({ ...noMods, ctrlKey: true, key: 'Control', code: 'ControlLeft' })).toBeNull()
    expect(keyToString({ ...noMods, shiftKey: true, key: 'Shift', code: 'ShiftLeft' })).toBeNull()
    expect(keyToString({ ...noMods, altKey: true, key: 'Alt', code: 'AltLeft' })).toBeNull()
    expect(keyToString({ ...noMods, metaKey: true, key: 'Meta', code: 'MetaLeft' })).toBeNull()
  })

  it('maps special keys via e.code', () => {
    const cases: [string, string, string][] = [
      ['ArrowUp', 'ArrowUp', 'up'],
      ['ArrowDown', 'ArrowDown', 'down'],
      [' ', 'Space', 'space'],
      ['Enter', 'Enter', 'enter'],
      ['Escape', 'Escape', 'escape'],
      ['Backspace', 'Backspace', 'backspace'],
      ['Tab', 'Tab', 'tab'],
    ]
    for (const [key, code, expected] of cases) {
      expect(keyToString({ ...noMods, key, code }), `${code} → ${expected}`).toBe(expected)
    }
  })

  it('maps punctuation keys', () => {
    expect(keyToString({ ...noMods, key: '-', code: 'Minus' })).toBe('-')
    expect(keyToString({ ...noMods, key: '=', code: 'Equal' })).toBe('=')
    expect(keyToString({ ...noMods, key: ',', code: 'Comma' })).toBe(',')
  })

  it('handles function keys', () => {
    expect(keyToString({ ...noMods, key: 'F1', code: 'F1' })).toBe('f1')
    expect(keyToString({ ...noMods, ctrlKey: true, key: 'F5', code: 'F5' })).toBe('ctrl+f5')
  })

  it('handles digit keys', () => {
    expect(keyToString({ ...noMods, ctrlKey: true, key: '1', code: 'Digit1' })).toBe('ctrl+1')
  })

  it('records numpad operators as names Mousetrap matches', () => {
    expect(keyToString({ ...noMods, ctrlKey: true, key: '+', code: 'NumpadAdd' })).toBe('ctrl+plus')
    expect(keyToString({ ...noMods, key: '-', code: 'NumpadSubtract' })).toBe('-')
    expect(keyToString({ ...noMods, key: '*', code: 'NumpadMultiply' })).toBe('*')
    expect(keyToString({ ...noMods, key: '/', code: 'NumpadDivide' })).toBe('/')
    expect(keyToString({ ...noMods, key: '.', code: 'NumpadDecimal' })).toBe('.')
  })

  it('still records numpad digits as the digit', () => {
    expect(keyToString({ ...noMods, key: '5', code: 'Numpad5' })).toBe('5')
    expect(keyToString({ ...noMods, ctrlKey: true, key: '0', code: 'Numpad0' })).toBe('ctrl+0')
  })

  it('fallback uses e.code not e.key for unknown codes', () => {
    expect(recorderKeyToString({ ...noMods, key: 'Unidentified', code: 'IntlBackslash' })).toBe('intlbackslash')
  })

  it('ignores keys Mousetrap can never match', () => {
    for (const code of ['Pause', 'ScrollLock', 'NumLock', 'ContextMenu', 'F20', 'F24', 'NumpadEqual', 'IntlBackslash', 'PrintScreen']) {
      expect(keyToString({ ...noMods, key: code, code }), code).toBeNull()
      expect(keyToString({ ...noMods, ctrlKey: true, key: code, code }), `ctrl+${code}`).toBeNull()
    }
  })

  it('does not treat inherited object properties as recordable codes', () => {
    for (const code of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(isRecordableCode(code), code).toBe(false)
    }
  })

  it('still records letters, digits, F1-F19, numpad digits/operators and NumpadEnter', () => {
    expect(keyToString({ ...noMods, key: 'z', code: 'KeyZ' })).toBe('z')
    expect(keyToString({ ...noMods, key: '9', code: 'Digit9' })).toBe('9')
    for (let n = 1; n <= 19; n++) {
      expect(keyToString({ ...noMods, key: `F${n}`, code: `F${n}` })).toBe(`f${n}`)
    }
    expect(keyToString({ ...noMods, key: '7', code: 'Numpad7' })).toBe('7')
    expect(keyToString({ ...noMods, key: '+', code: 'NumpadAdd' })).toBe('plus')
    expect(keyToString({ ...noMods, key: 'Enter', code: 'NumpadEnter' })).toBe('enter')
  })

  it('ignores right-side modifier keys', () => {
    expect(keyToString({ ...noMods, ctrlKey: true, key: 'Control', code: 'ControlRight' })).toBeNull()
    expect(keyToString({ ...noMods, shiftKey: true, key: 'Shift', code: 'ShiftRight' })).toBeNull()
    expect(keyToString({ ...noMods, altKey: true, key: 'Alt', code: 'AltRight' })).toBeNull()
    expect(keyToString({ ...noMods, metaKey: true, key: 'Meta', code: 'MetaRight' })).toBeNull()
  })

  it('ignores OS key (Firefox)', () => {
    expect(keyToString({ ...noMods, metaKey: true, key: 'OS', code: 'OSLeft' })).toBeNull()
    expect(keyToString({ ...noMods, metaKey: true, key: 'OS', code: 'OSRight' })).toBeNull()
  })
})

describe('ShortcutRecorder sequence recording', () => {
  it('records single key as single entry', () => {
    expect(recordSequence([
      { ...noMods, key: 'j', code: 'KeyJ' },
    ])).toBe('j')
  })

  it('records vim-style double key (j j)', () => {
    expect(recordSequence([
      { ...noMods, key: 'j', code: 'KeyJ' },
      { ...noMods, key: 'j', code: 'KeyJ' },
    ])).toBe('j j')
  })

  it('records multi-key sequence (g i)', () => {
    expect(recordSequence([
      { ...noMods, key: 'g', code: 'KeyG' },
      { ...noMods, key: 'i', code: 'KeyI' },
    ])).toBe('g i')
  })

  it('records mixed modifier + plain sequence', () => {
    expect(recordSequence([
      { ...noMods, ctrlKey: true, key: 'a', code: 'KeyA' },
      { ...noMods, key: 'x', code: 'KeyX' },
    ])).toBe('ctrl+a x')
  })

  it('skips unmatchable keys in sequence', () => {
    expect(recordSequence([
      { ...noMods, key: 'Pause', code: 'Pause' },
      { ...noMods, key: 'g', code: 'KeyG' },
    ])).toBe('g')
  })

  it('skips standalone modifiers in sequence', () => {
    expect(recordSequence([
      { ...noMods, ctrlKey: true, key: 'Control', code: 'ControlLeft' },
      { ...noMods, key: 'j', code: 'KeyJ' },
    ])).toBe('j')
  })
})

describe('ShortcutRecorder numpad operators fire in Mousetrap', () => {
  // [code, keydown keyCode, character the browser's keypress carries, modifiers]
  const cases: Array<[string, number, string, KeyboardEventInit]> = [
    ['NumpadAdd', 107, '+', { ctrlKey: true }],
    ['NumpadSubtract', 109, '-', {}],
    ['NumpadMultiply', 106, '*', {}],
    ['NumpadDivide', 111, '/', {}],
    ['NumpadDecimal', 110, '.', {}],
  ]

  // jsdom leaves the legacy key codes at 0; Mousetrap reads them.
  function dispatch(type: string, code: string, which: number, mods: KeyboardEventInit) {
    const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...mods })
    Object.defineProperty(e, 'which', { value: which })
    Object.defineProperty(e, 'keyCode', { value: which })
    document.body.dispatchEvent(e)
  }

  it.each(cases)('%s', (code, keyCode, char, mods) => {
    const combo = recorderKeyToString({ ...noMods, ...mods, code })
    const handler = vi.fn()
    Mousetrap.bind(combo, handler)
    dispatch('keydown', code, keyCode, mods)
    if (!mods.ctrlKey) dispatch('keypress', code, char.charCodeAt(0), mods)
    Mousetrap.reset()
    expect(handler).toHaveBeenCalledTimes(1)
  })
})

describe('ShortcutRecorder recordable non-character keys fire in Mousetrap', () => {
  // [code, keyCode]
  const cases: Array<[string, number]> = [
    ['F1', 112], ['F19', 130], ['NumpadEnter', 13],
    ['Insert', 45], ['Delete', 46], ['CapsLock', 20], ['Escape', 27],
  ]

  it.each(cases)('%s', (code, keyCode) => {
    expect(isRecordableCode(code)).toBe(true)
    const handler = vi.fn()
    Mousetrap.bind(recorderKeyToString({ ...noMods, code }), handler)
    const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true })
    Object.defineProperty(e, 'which', { value: keyCode })
    Object.defineProperty(e, 'keyCode', { value: keyCode })
    document.body.dispatchEvent(e)
    Mousetrap.reset()
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
