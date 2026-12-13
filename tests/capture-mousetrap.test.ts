// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createCaptureMousetrap } from '../src/utils/capture-mousetrap'
import { fetchConfig, normalizeShortcutKey } from '../src/utils/content-logic'

const cancelKeydown = (e: Event) => e.preventDefault()

function keydown(key: string, init: KeyboardEventInit = {}) {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
}

function keypress(key: string) {
  const e = new KeyboardEvent('keypress', { key, charCode: key.charCodeAt(0), bubbles: true, cancelable: true })
  // jsdom leaves `which` at 0; Mousetrap reads the character from it.
  Object.defineProperty(e, 'which', { value: key.charCodeAt(0) })
  document.body.dispatchEvent(e)
}

describe('createCaptureMousetrap', () => {
  let trap: ReturnType<typeof createCaptureMousetrap>
  let handler: ReturnType<typeof vi.fn>
  let skip: boolean

  beforeEach(() => {
    vi.useFakeTimers()
    skip = false
    handler = vi.fn()
    trap = createCaptureMousetrap(window, () => skip)
    trap.bind('j', handler)
  })

  afterEach(() => {
    trap.reset()
    window.removeEventListener('keydown', cancelKeydown)
    vi.useRealTimers()
  })

  it('replays a cancelled keydown with no keypress so the binding fires once', () => {
    window.addEventListener('keydown', cancelKeydown)
    keydown('j')
    expect(handler).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('does not replay when a native keypress follows', () => {
    window.addEventListener('keydown', cancelKeydown)
    keydown('j')
    keypress('j')
    vi.runAllTimers()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('does not replay when skip() returns true', () => {
    skip = true
    window.addEventListener('keydown', cancelKeydown)
    keydown('j')
    vi.runAllTimers()
    expect(handler).not.toHaveBeenCalled()
  })

  it.each([
    ['ctrl', { ctrlKey: true }],
    ['meta', { metaKey: true }],
    ['IME composition', { isComposing: true }],
  ])('does not replay during %s', (_name, init) => {
    window.addEventListener('keydown', cancelKeydown)
    keydown('j', init)
    vi.runAllTimers()
    expect(handler).not.toHaveBeenCalled()
  })

  it('does not replay a non-single-character key', () => {
    // A replay would send charCodeAt(0) of 'Enter', i.e. 'E', which matches 'e'.
    const e = vi.fn()
    trap.bind('e', e)
    window.addEventListener('keydown', cancelKeydown)
    keydown('Enter')
    vi.runAllTimers()
    expect(e).not.toHaveBeenCalled()
  })

  it('defaults to listening on window and allowing replay', () => {
    const onWindow = vi.spyOn(window, 'addEventListener')
    const onDocument = vi.spyOn(document, 'addEventListener')
    let defaults: ReturnType<typeof createCaptureMousetrap> | undefined
    try {
      defaults = createCaptureMousetrap()
      // Bubbling from body reaches document too, so check where it registered.
      expect(onWindow.mock.calls.map(([type]) => type)).toContain('keydown')
      expect(onDocument.mock.calls.map(([type]) => type)).not.toContain('keydown')
      // Shortkeys bindings return false, so Mousetrap cancels the replayed event too.
      const k = vi.fn(() => false)
      defaults.bind('k', k)
      window.addEventListener('keydown', cancelKeydown)
      keydown('k')
      expect(k).not.toHaveBeenCalled()
      vi.runAllTimers()
      expect(k).toHaveBeenCalledTimes(1)
    } finally {
      onWindow.mockRestore()
      onDocument.mockRestore()
      defaults?.reset()
    }
  })

  it('does not replay a keydown its binding already handled', () => {
    const k = vi.fn(() => false)
    trap.bind('k', k, 'keydown')
    const handleKey = vi.spyOn(trap, 'handleKey')
    const e = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true })
    Object.defineProperty(e, 'which', { value: 'K'.charCodeAt(0) })
    document.body.dispatchEvent(e)
    expect(k).toHaveBeenCalledTimes(1)
    vi.runAllTimers()
    expect(handleKey.mock.calls.filter(([, , e]) => e.type === 'keypress')).toHaveLength(0)
  })

  it('does not replay when the keydown was not cancelled', () => {
    keydown('j')
    vi.runAllTimers()
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('issue #1386: padded shortcut keys', () => {
  it('fire once normalized before binding', () => {
    const trap = createCaptureMousetrap(window, () => false)
    const hits: string[] = []
    for (const key of ['ctrl+k', ' alt+j', 'shift+q ']) {
      trap.bind(normalizeShortcutKey(key), () => { hits.push(key) })
    }
    const press = (code: number, init: KeyboardEventInit) => {
      const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      Object.defineProperty(e, 'which', { value: code })
      document.body.dispatchEvent(e)
    }
    press(75, { ctrlKey: true })
    press(74, { altKey: true })
    press(81, { shiftKey: true })
    trap.reset()
    expect(hits).toEqual(['ctrl+k', ' alt+j', 'shift+q '])
  })
})

describe('issue #1390: sequences with extra spaces between steps', () => {
  it('can be triggered by the single-spaced sequence once normalized', () => {
    const trap = createCaptureMousetrap(window, () => false)
    const hits: string[] = []
    trap.bind(normalizeShortcutKey('g  i'), () => { hits.push('g  i') })
    trap.trigger(normalizeShortcutKey('g i'))
    trap.reset()
    expect(hits).toEqual(['g  i'])
  })

  it('passes a sequence to stopCallback that fetchConfig matches', () => {
    const trap = createCaptureMousetrap(window, () => false)
    const keys = [{ key: 'g  i', action: 'top', activeInInputs: true }]
    const sequences: string[] = []
    trap.stopCallback = (_e, _el, _combo, sequence) => {
      if (sequence) sequences.push(sequence)
      return false
    }
    trap.bind(normalizeShortcutKey(keys[0].key), () => {})
    keypress('g')
    keypress('i')
    trap.reset()
    expect(sequences.length).toBeGreaterThan(0)
    for (const seq of sequences) expect(fetchConfig(keys, seq)).toEqual(keys[0])
  })
})
