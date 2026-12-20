import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { executeScript, showPageToast } from '../src/utils/execute-script'
import { handleAction } from '../src/actions/action-handlers'
import type { KeySetting } from '../src/utils/url-matching'

vi.mock('../src/utils/execute-script', () => ({
  executeScript: vi.fn().mockResolvedValue([{ result: null }]),
  showPageToast: vi.fn().mockResolvedValue(undefined),
  RUN_IMMEDIATELY: { immediate: true },
}))

/**
 * @vitest-environment jsdom
 *
 * Behavioral tests for injected page functions.
 * These test the actual functions passed to executeScript by simulating DOM elements.
 */

describe('inserttext injected function', () => {
  async function insertTextFn(text: string) {
    vi.mocked(executeScript).mockClear()
    expect(await handleAction('inserttext', { inserttext: text } as KeySetting)).toBe(true)
    expect(executeScript).toHaveBeenCalledTimes(1)
    const [fn, args] = vi.mocked(executeScript).mock.calls[0]
    expect(args).toEqual([text])
    return (fn as (t: string) => boolean)(...(args as [string]))
  }

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('returns false and changes nothing when the page body is focused', async () => {
    const input = document.createElement('input')
    input.value = 'keep'
    document.body.appendChild(input)
    ;(document.activeElement as HTMLElement | null)?.blur()

    expect(await insertTextFn('hello')).toBe(false)
    expect(input.value).toBe('keep')
  })

  it('returns false and changes nothing when a button is focused', async () => {
    const button = document.createElement('button')
    button.textContent = 'Go'
    document.body.appendChild(button)
    button.focus()
    expect(document.activeElement).toBe(button)

    expect(await insertTextFn('hello')).toBe(false)
    expect(button.textContent).toBe('Go')
  })

  it.each([
    ['input', () => document.createElement('input')],
    ['textarea', () => document.createElement('textarea')],
  ])('returns false and leaves a read-only %s unchanged', async (_name, create) => {
    const field = create()
    field.value = 'keep'
    field.readOnly = true
    document.body.appendChild(field)
    field.focus()
    expect(document.activeElement).toBe(field)
    const onInput = vi.fn()
    field.addEventListener('input', onInput)

    expect(await insertTextFn('X')).toBe(false)
    expect(field.value).toBe('keep')
    expect(onInput).not.toHaveBeenCalled()
  })

  it('returns true after inserting into a text input', async () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()

    expect(await insertTextFn('hi')).toBe(true)
    expect(input.value).toBe('hi')
  })

  it('inserts text into an empty input at cursor position', async () => {
    const input = document.createElement('input')
    input.value = ''
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 0
    input.selectionEnd = 0

    await insertTextFn('hello')

    expect(input.value).toBe('hello')
    expect(input.selectionStart).toBe(5)
  })

  it('inserts text at cursor position in the middle of existing text', async () => {
    const input = document.createElement('input')
    input.value = 'world'
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 0
    input.selectionEnd = 0

    await insertTextFn('hello ')

    expect(input.value).toBe('hello world')
    expect(input.selectionStart).toBe(6)
  })

  it('replaces selected text in an input', async () => {
    const input = document.createElement('input')
    input.value = 'hello world'
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 6
    input.selectionEnd = 11

    await insertTextFn('everyone')

    expect(input.value).toBe('hello everyone')
  })

  it('works with textarea elements', async () => {
    const textarea = document.createElement('textarea')
    textarea.value = 'line1\nline2'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.selectionStart = 5
    textarea.selectionEnd = 5

    await insertTextFn('\ninserted')

    expect(textarea.value).toBe('line1\ninserted\nline2')
  })

  it('appends text when no selection info is available', async () => {
    const input = document.createElement('input')
    input.value = 'existing'
    document.body.appendChild(input)
    input.focus()
    // Simulate no selectionStart by setting it to end
    input.selectionStart = input.value.length
    input.selectionEnd = input.value.length

    await insertTextFn(' more')

    expect(input.value).toBe('existing more')
  })

  it('appends text and dispatches input on inputs without selection positions', async () => {
    const input = document.createElement('input')
    input.type = 'email'
    input.value = 'me@'
    document.body.appendChild(input)
    input.focus()
    expect(input.selectionStart).toBeNull()
    expect(input.selectionEnd).toBeNull()
    const handler = vi.fn()
    input.addEventListener('input', handler)

    await insertTextFn('example.com')

    expect(input.value).toBe('me@example.com')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('dispatches input event for reactivity', async () => {
    const input = document.createElement('input')
    input.value = ''
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 0
    input.selectionEnd = 0

    const handler = vi.fn()
    input.addEventListener('input', handler)

    await insertTextFn('test')

    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('uses execCommand for contentEditable elements', async () => {
    const div = document.createElement('div')
    div.contentEditable = 'true'
    div.tabIndex = 0
    // jsdom doesn't support isContentEditable, so define it
    Object.defineProperty(div, 'isContentEditable', { value: true })
    document.body.appendChild(div)
    div.focus()

    document.execCommand = vi.fn()
    await insertTextFn('editable text')

    expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'editable text')
  })

  it('uses execCommand insertText for inputs when the browser supports it', async () => {
    const input = document.createElement('input')
    input.value = 'abc'
    document.body.appendChild(input)
    input.focus()
    const exec = vi.fn(() => true)
    document.execCommand = exec
    const handler = vi.fn()
    input.addEventListener('input', handler)

    await insertTextFn('xyz')

    expect(exec).toHaveBeenCalledWith('insertText', false, 'xyz')
    // The browser applies the edit and fires input itself
    expect(input.value).toBe('abc')
    expect(handler).not.toHaveBeenCalled()
  })

  it('falls back to the native value setter so React-style value trackers see the change', async () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = input.selectionEnd = 0
    document.execCommand = vi.fn(() => false)
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const nativeSpy = vi.fn((v: string) => nativeSetter.call(input, v))
    const protoDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
    Object.defineProperty(HTMLInputElement.prototype, 'value', { ...protoDesc, set(v: string) { nativeSpy(v) } })
    // React's tracker: an instance-level setter that records the value as already seen
    let tracked = ''
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return protoDesc.get!.call(this) },
      set(v: string) { tracked = v; nativeSetter.call(this, v) },
    })
    let seenByReact: string | null = null
    input.addEventListener('input', () => { if (input.value !== tracked) seenByReact = input.value })

    try {
      await insertTextFn('hi')
    } finally {
      Object.defineProperty(HTMLInputElement.prototype, 'value', protoDesc)
    }

    expect(nativeSpy).toHaveBeenCalledWith('hi')
    expect(input.value).toBe('hi')
    expect(input.selectionStart).toBe(2)
    expect(seenByReact).toBe('hi')
  })

  it('assigns value directly when no prototype exposes a value setter', async () => {
    const input = document.createElement('input')
    input.value = 'ad'
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = input.selectionEnd = 1
    document.execCommand = vi.fn(() => false)
    const realGetDescriptor = Object.getOwnPropertyDescriptor
    let lookedUpInputProto = false
    const descriptorSpy = vi.spyOn(Object, 'getOwnPropertyDescriptor').mockImplementation((obj, prop) => {
      if (prop !== 'value') return realGetDescriptor(obj, prop)
      if (obj === HTMLInputElement.prototype) lookedUpInputProto = true
      return undefined
    })
    const handler = vi.fn()
    input.addEventListener('input', handler)

    try {
      await insertTextFn('bc')
    } finally {
      descriptorSpy.mockRestore()
    }

    expect(lookedUpInputProto).toBe(true)
    expect(input.value).toBe('abcd')
    expect(input.selectionStart).toBe(3)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('leaves a focused button value unchanged', async () => {
    document.body.innerHTML = '<form><button name="a" value="go">Go</button></form>'
    const button = document.querySelector('button')!
    button.focus()
    const exec = vi.fn(() => false)
    document.execCommand = exec

    await insertTextFn('hi')

    expect(button.value).toBe('go')
    expect(exec).not.toHaveBeenCalled()
  })

  it('leaves a focused select selection unchanged', async () => {
    document.body.innerHTML = '<select><option value="a">A</option><option value="b" selected>B</option></select>'
    const select = document.querySelector('select')!
    select.focus()
    document.execCommand = vi.fn(() => false)

    await insertTextFn('hi')

    expect(select.value).toBe('b')
    expect(select.selectedIndex).toBe(1)
  })

  it.each(['checkbox', 'radio', 'submit', 'range', 'color'])('leaves a focused %s input unchanged', async (type) => {
    const input = document.createElement('input')
    input.type = type
    const before = input.value
    document.body.appendChild(input)
    input.focus()
    document.execCommand = vi.fn(() => false)

    await insertTextFn('hi')

    expect(input.value).toBe(before)
  })

  it.each(['search', 'url', 'tel', 'password', 'number'])('inserts into a %s input', async (type) => {
    const input = document.createElement('input')
    input.type = type
    document.body.appendChild(input)
    input.focus()
    document.execCommand = vi.fn(() => false)

    await insertTextFn(type === 'number' ? '42' : 'hi')

    expect(input.value).toBe(type === 'number' ? '42' : 'hi')
  })

  it('does nothing when focused element is not an input', async () => {
    const div = document.createElement('div')
    document.body.appendChild(div)
    div.focus()

    document.execCommand = vi.fn()
    await insertTextFn('text')
    expect(document.execCommand).not.toHaveBeenCalled()
  })
})

describe('focusinput injected function', () => {
  async function focusInputFn(): Promise<boolean> {
    vi.mocked(executeScript).mockClear()
    expect(await handleAction('focusinput')).toBe(true)
    expect(executeScript).toHaveBeenCalledTimes(1)
    return (vi.mocked(executeScript).mock.calls[0][0] as () => boolean)()
  }

  function add(html: string, visible = true): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.innerHTML = html
    const el = wrapper.firstElementChild as HTMLElement
    document.body.appendChild(el)
    const size = visible ? 20 : 0
    el.getBoundingClientRect = () => ({ width: size, height: size } as DOMRect)
    return el
  }

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('focuses the first visible text input', async () => {
    const first = add('<input type="text">')
    add('<textarea></textarea>')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(first)
  })

  it('skips hidden, disabled, checkbox and button-like inputs', async () => {
    for (const type of ['hidden', 'checkbox', 'radio', 'submit', 'button', 'image', 'file', 'reset']) {
      add(`<input type="${type}">`)
    }
    add('<input type="text" disabled>')
    add('<textarea disabled></textarea>')
    const target = add('<textarea></textarea>')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('skips zero-size elements', async () => {
    add('<input type="text">', false)
    const target = add('<input type="search">')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('skips range, color and read-only fields', async () => {
    add('<input type="range">')
    add('<input type="color">')
    add('<input type="text" readonly>')
    add('<textarea readonly></textarea>')
    const target = add('<input type="text">')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('returns false when only a range input exists', async () => {
    add('<input type="range">')
    expect(await focusInputFn()).toBe(false)
    expect(document.activeElement).toBe(document.body)
  })

  it('focuses a plaintext-only contenteditable element', async () => {
    const target = add('<div contenteditable="plaintext-only" tabindex="0"></div>')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('focuses a visible contenteditable element', async () => {
    const target = add('<div contenteditable="true" tabindex="0"></div>')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('returns false when no focusable text input exists', async () => {
    add('<input type="checkbox">')
    add('<input type="text">', false)
    expect(await focusInputFn()).toBe(false)
    expect(document.activeElement).toBe(document.body)
  })

  it('skips inputs inside a disabled fieldset', async () => {
    const fieldset = add('<fieldset disabled><input type="text"><textarea></textarea></fieldset>')
    for (const el of fieldset.querySelectorAll<HTMLElement>('input, textarea')) {
      el.getBoundingClientRect = () => ({ width: 20, height: 20 } as DOMRect)
    }
    const target = add('<input type="text">')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('moves on when an element refuses focus', async () => {
    const unfocusable = add('<input type="text">')
    unfocusable.focus = () => {}
    const target = add('<input type="text">')
    expect(await focusInputFn()).toBe(true)
    expect(document.activeElement).toBe(target)
  })

  it('shows a toast when the only candidate refuses focus', async () => {
    const { showPageToast } = await import('../src/utils/execute-script')
    const unfocusable = add('<input type="text">')
    unfocusable.focus = () => {}
    vi.mocked(showPageToast).mockClear()
    vi.mocked(executeScript).mockImplementationOnce(async (fn) => [{ result: (fn as () => boolean)() }] as never)
    expect(await handleAction('focusinput')).toBe(true)
    expect(document.activeElement).toBe(document.body)
    expect(showPageToast).toHaveBeenCalledWith('No text input found on page')
  })
})

describe('video control injected functions', () => {
  let video: HTMLVideoElement

  async function injected(action: string): Promise<() => void> {
    vi.mocked(executeScript).mockClear()
    expect(await handleAction(action)).toBe(true)
    expect(executeScript).toHaveBeenCalledTimes(1)
    const [fn, args = []] = vi.mocked(executeScript).mock.calls[0]
    return () => fn(...args)
  }

  function setFullscreenElement(el: Element | null) {
    Object.defineProperty(document, 'fullscreenElement', { value: el, configurable: true })
  }

  beforeEach(() => {
    document.body.innerHTML = ''
    video = document.createElement('video')
    document.body.appendChild(video)
    video.play = vi.fn().mockResolvedValue(undefined)
    video.pause = vi.fn()
    video.requestFullscreen = vi.fn().mockResolvedValue(undefined)
    document.exitFullscreen = vi.fn().mockResolvedValue(undefined)
    setFullscreenElement(null)
  })

  it('play/pause plays a paused video and pauses a playing one', async () => {
    const fn = await injected('videoplaypause')
    Object.defineProperty(video, 'paused', { value: true, configurable: true })
    fn()
    expect(video.play).toHaveBeenCalledTimes(1)
    expect(video.pause).not.toHaveBeenCalled()

    Object.defineProperty(video, 'paused', { value: false, configurable: true })
    fn()
    expect(video.pause).toHaveBeenCalledTimes(1)
    expect(video.play).toHaveBeenCalledTimes(1)
  })

  it('mute toggles muted state', async () => {
    const fn = await injected('videomute')
    video.muted = false
    fn()
    expect(video.muted).toBe(true)
    fn()
    expect(video.muted).toBe(false)
  })

  it('fullscreen enters when not fullscreen and exits when fullscreen', async () => {
    const fn = await injected('videofullscreen')
    fn()
    expect(video.requestFullscreen).toHaveBeenCalledTimes(1)
    expect(document.exitFullscreen).not.toHaveBeenCalled()

    setFullscreenElement(video)
    fn()
    expect(document.exitFullscreen).toHaveBeenCalledTimes(1)
    expect(video.requestFullscreen).toHaveBeenCalledTimes(1)
  })

  it('speed up steps by 0.25 and clamps at 16', async () => {
    const fn = await injected('videospeedup') as () => number | null
    video.playbackRate = 1
    expect(fn()).toBe(1.25)
    expect(video.playbackRate).toBe(1.25)
    video.playbackRate = 15.9
    expect(fn()).toBe(16)
    expect(fn()).toBe(16)
    expect(video.playbackRate).toBe(16)
  })

  it('speed down steps by 0.25 and clamps at 0.25', async () => {
    const fn = await injected('videospeeddown') as () => number | null
    video.playbackRate = 1
    expect(fn()).toBe(0.75)
    expect(video.playbackRate).toBe(0.75)
    video.playbackRate = 0.3
    expect(fn()).toBe(0.25)
    expect(fn()).toBe(0.25)
    expect(video.playbackRate).toBe(0.25)
  })

  it('speed reset sets 1x', async () => {
    const fn = await injected('videospeedreset') as () => number | null
    video.playbackRate = 2.5
    expect(fn()).toBe(1)
    expect(video.playbackRate).toBe(1)
  })

  it.each(['videospeedup', 'videospeeddown', 'videospeedreset'])(
    '%s returns null without a video element',
    async (action) => {
      const fn = await injected(action) as () => number | null
      document.body.innerHTML = ''
      expect(fn()).toBeNull()
    },
  )

  it('skip forward and back move currentTime by 10 seconds', async () => {
    Object.defineProperty(video, 'currentTime', { value: 30, writable: true })
    ;(await injected('videoskipforward'))()
    expect(video.currentTime).toBe(40)
    ;(await injected('videoskipback'))()
    expect(video.currentTime).toBe(30)
  })

  it.each([
    'videoplaypause', 'videomute', 'videofullscreen', 'videospeedup',
    'videospeeddown', 'videospeedreset', 'videoskipforward', 'videoskipback',
  ])('%s is a no-op without a video element', async (action) => {
    const fn = await injected(action)
    document.body.innerHTML = ''
    expect(() => fn()).not.toThrow()
    expect(video.play).not.toHaveBeenCalled()
    expect(video.pause).not.toHaveBeenCalled()
    expect(video.requestFullscreen).not.toHaveBeenCalled()
    expect(document.exitFullscreen).not.toHaveBeenCalled()
    expect(video.muted).toBe(false)
    expect(video.playbackRate).toBe(1)
    expect(video.currentTime).toBe(0)
  })
})

describe('scroll action injected functions (#300, #1037)', () => {
  type ScrollFn = (s: string) => void

  async function injected(action: string, smoothScrolling = false): Promise<{ fn: ScrollFn; args: unknown[] }> {
    vi.mocked(executeScript).mockClear()
    expect(await handleAction(action, { smoothScrolling } as KeySetting)).toBe(true)
    expect(executeScript).toHaveBeenCalledTimes(1)
    const [fn, args] = vi.mocked(executeScript).mock.calls[0]
    return { fn: fn as ScrollFn, args: args as unknown[] }
  }

  async function run(action: string, smoothScrolling = false) {
    const { fn, args } = await injected(action, smoothScrolling)
    fn(...(args as [string]))
  }

  function focusedBox(size: { scrollHeight?: number; clientHeight?: number; scrollWidth?: number; clientWidth?: number }) {
    const div = document.createElement('div')
    div.tabIndex = 0
    for (const [k, v] of Object.entries(size)) Object.defineProperty(div, k, { value: v, configurable: true })
    div.scrollBy = vi.fn()
    div.scrollTo = vi.fn()
    document.body.appendChild(div)
    div.focus()
    expect(document.activeElement).toBe(div)
    return div
  }

  const vertical = { scrollHeight: 1000, clientHeight: 200 }
  const horizontal = { scrollWidth: 2000, clientWidth: 300 }
  const INNER_HEIGHT = 700

  type Delta = { left: number; top: number }
  // Optional 4th entry: the delta on a focused element, when it differs from the window delta.
  const scrollByCases: [string, Delta, typeof vertical | typeof horizontal, Delta?][] = [
    ['scrollup', { left: 0, top: -50 }, vertical],
    ['scrollupmore', { left: 0, top: -500 }, vertical],
    ['pageup', { left: 0, top: -INNER_HEIGHT }, vertical, { left: 0, top: -vertical.clientHeight }],
    ['scrolldown', { left: 0, top: 50 }, vertical],
    ['scrolldownmore', { left: 0, top: 500 }, vertical],
    ['pagedown', { left: 0, top: INNER_HEIGHT }, vertical, { left: 0, top: vertical.clientHeight }],
    ['scrollleft', { left: -50, top: 0 }, horizontal],
    ['scrollleftmore', { left: -500, top: 0 }, horizontal],
    ['scrollright', { left: 50, top: 0 }, horizontal],
    ['scrollrightmore', { left: 500, top: 0 }, horizontal],
  ]

  let windowScrollBy: ReturnType<typeof vi.spyOn>
  let windowScrollTo: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    document.body.innerHTML = ''
    document.body.focus()
    Object.defineProperty(window, 'innerHeight', { value: INNER_HEIGHT, configurable: true })
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 5000, configurable: true })
    windowScrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    windowScrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  })

  afterEach(() => {
    windowScrollBy.mockRestore()
    windowScrollTo.mockRestore()
  })

  describe.each(scrollByCases)('%s', (action, delta, size, elementDelta = delta) => {
    it('scrolls the window by the expected distance when nothing is focused', async () => {
      await run(action)
      expect(windowScrollBy).toHaveBeenCalledWith({ ...delta, behavior: 'auto' })
    })

    it('uses smooth behavior when smoothScrolling is set', async () => {
      const { args } = await injected(action, true)
      expect(args).toEqual(['smooth'])
      await run(action, true)
      expect(windowScrollBy).toHaveBeenCalledWith({ ...delta, behavior: 'smooth' })
    })

    it('scrolls a focused scrollable element instead of the window', async () => {
      const div = focusedBox(size)
      await run(action)
      expect(div.scrollBy).toHaveBeenCalledWith({ ...elementDelta, behavior: 'auto' })
      expect(windowScrollBy).not.toHaveBeenCalled()
    })

    it('falls back to the window when the focused element has zero client size (#1037)', async () => {
      const zeroSize = 'scrollHeight' in size
        ? { scrollHeight: 20, clientHeight: 0 }
        : { scrollWidth: 20, clientWidth: 0 }
      const div = focusedBox(zeroSize)
      await run(action)
      expect(div.scrollBy).not.toHaveBeenCalled()
      expect(windowScrollBy).toHaveBeenCalledWith({ ...delta, behavior: 'auto' })
    })

    it('falls back to the window when the focused element does not overflow', async () => {
      const div = focusedBox('scrollHeight' in size
        ? { scrollHeight: 100, clientHeight: 100 }
        : { scrollWidth: 100, clientWidth: 100 })
      await run(action)
      expect(div.scrollBy).not.toHaveBeenCalled()
      expect(windowScrollBy).toHaveBeenCalledWith({ ...delta, behavior: 'auto' })
    })
  })

  it('top scrolls the window to 0', async () => {
    await run('top', true)
    expect(windowScrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
  })

  it('top scrolls a focused scrollable element to 0', async () => {
    const div = focusedBox(vertical)
    await run('top')
    expect(div.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    expect(windowScrollTo).not.toHaveBeenCalled()
  })

  it('top falls back to the window when the focused element has zero height (#1037)', async () => {
    const div = focusedBox({ scrollHeight: 20, clientHeight: 0 })
    await run('top')
    expect(div.scrollTo).not.toHaveBeenCalled()
    expect(windowScrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
  })

  it('bottom scrolls the window to the document scrollHeight', async () => {
    await run('bottom')
    expect(windowScrollTo).toHaveBeenCalledWith({ top: 5000, behavior: 'auto' })
  })

  it('bottom scrolls the window on documents without a body (#1559)', async () => {
    const body = document.body
    body.remove()
    try {
      expect(document.body).toBeNull()
      await run('bottom')
      expect(windowScrollTo).toHaveBeenCalledWith({ top: 5000, behavior: 'auto' })
    } finally {
      document.documentElement.appendChild(body)
    }
  })

  it('bottom scrolls a focused scrollable element to its scrollHeight', async () => {
    const div = focusedBox(vertical)
    await run('bottom', true)
    expect(div.scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' })
    expect(windowScrollTo).not.toHaveBeenCalled()
  })

  it('bottom falls back to the window when the focused element has zero height (#1037)', async () => {
    const div = focusedBox({ scrollHeight: 20, clientHeight: 0 })
    await run('bottom')
    expect(div.scrollTo).not.toHaveBeenCalled()
    expect(windowScrollTo).toHaveBeenCalledWith({ top: 5000, behavior: 'auto' })
  })

  describe.each(['top', 'bottom'])('%s keeps the horizontal offset (#1545)', (action) => {
    it('on the window', async () => {
      Object.defineProperty(window, 'scrollX', { value: 400, configurable: true })
      await run(action)
      expect(windowScrollTo).toHaveBeenCalledTimes(1)
      expect(windowScrollTo.mock.calls[0][0]).not.toHaveProperty('left')
    })

    it('on a focused scrollable element', async () => {
      const div = focusedBox({ ...vertical, ...horizontal, scrollLeft: 400 })
      await run(action)
      expect(div.scrollTo).toHaveBeenCalledTimes(1)
      expect(vi.mocked(div.scrollTo).mock.calls[0][0]).not.toHaveProperty('left')
    })
  })
})

describe('pagination injected functions', () => {
  async function run(action: 'nextpage' | 'prevpage'): Promise<boolean> {
    vi.mocked(executeScript).mockClear()
    expect(await handleAction(action)).toBe(true)
    expect(executeScript).toHaveBeenCalledTimes(1)
    return (vi.mocked(executeScript).mock.calls[0][0] as () => boolean)()
  }

  function add(html: string, size = { width: 50, height: 20 }): HTMLElement {
    const tpl = document.createElement('template')
    tpl.innerHTML = html.trim()
    const el = tpl.content.firstElementChild as HTMLElement
    el.getBoundingClientRect = () => ({ ...size } as DOMRect)
    el.addEventListener('click', (e) => e.preventDefault())
    document.body.appendChild(el)
    return el
  }

  function clickSpy(el: HTMLElement) {
    const onClick = vi.fn()
    el.addEventListener('click', onClick)
    return onClick
  }

  beforeEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    window.location.hash = ''
  })

  describe.each([
    {
      action: 'nextpage' as const, rel: 'next',
      texts: ['Next', 'next page', 'Next ›', 'Next »', 'Next →', '»', '>>', 'Older posts', 'Older entries', 'Older'],
      other: 'Previous', toast: 'No next page link found',
    },
    {
      action: 'prevpage' as const, rel: 'prev',
      texts: ['Prev', 'Previous', 'Previous page', 'Prev ‹', 'Prev «', '«', '←', '<<', 'Newer posts', 'Newer entries'],
      other: 'Next', toast: 'No previous page link found',
    },
  ])('$action', ({ action, rel, texts, other, toast }) => {
    it(`navigates to <link rel="${rel}"> href`, async () => {
      const link = document.createElement('link')
      link.rel = rel
      link.href = `#${rel}-page`
      document.head.appendChild(link)
      const anchor = add(`<a rel="${rel}" href="#anchor">x</a>`)
      const onClick = clickSpy(anchor)
      expect(await run(action)).toBe(true)
      expect(window.location.hash).toBe(`#${rel}-page`)
      expect(onClick).not.toHaveBeenCalled()
    })

    it(`clicks <a rel="${rel}"> when there is no link element`, async () => {
      const decoy = add(`<a href="#">${texts[0]}</a>`)
      const decoyClick = clickSpy(decoy)
      const onClick = clickSpy(add(`<a rel="${rel}" href="#x">go</a>`))
      expect(await run(action)).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
      expect(decoyClick).not.toHaveBeenCalled()
    })

    it(`navigates to a <link> whose rel list contains "${rel}"`, async () => {
      const link = document.createElement('link')
      link.setAttribute('rel', `${rel} prefetch`)
      link.href = `#${rel}-multi`
      document.head.appendChild(link)
      expect(await run(action)).toBe(true)
      expect(window.location.hash).toBe(`#${rel}-multi`)
    })

    it(`clicks an <a> whose rel list contains "${rel}"`, async () => {
      const decoy = clickSpy(add(`<a href="#">${texts[0]}</a>`))
      const onClick = clickSpy(add(`<a rel="nofollow ${rel}" href="#x">go</a>`))
      expect(await run(action)).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
      expect(decoy).not.toHaveBeenCalled()
    })

    it.each(texts)('clicks a link whose text is %j', async (text) => {
      const onClick = clickSpy(add(`<a href="#">  ${text}  </a>`))
      expect(await run(action)).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('clicks a button matched by aria-label', async () => {
      const onClick = clickSpy(add(`<button aria-label="${texts[0]}"><svg></svg></button>`))
      expect(await run(action)).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('clicks a role="button" element matched by title', async () => {
      const onClick = clickSpy(add(`<span role="button" title="${texts[1]}">icon</span>`))
      expect(await run(action)).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('skips zero-size matches and clicks the first visible one', async () => {
      const hidden = clickSpy(add(`<a href="#">${texts[0]}</a>`, { width: 0, height: 0 }))
      const flat = clickSpy(add(`<a href="#">${texts[0]}</a>`, { width: 40, height: 0 }))
      const visible = clickSpy(add(`<a href="#">${texts[0]}</a>`))
      expect(await run(action)).toBe(true)
      expect(hidden).not.toHaveBeenCalled()
      expect(flat).not.toHaveBeenCalled()
      expect(visible).toHaveBeenCalledTimes(1)
    })

    it('returns false when the only match is hidden', async () => {
      const hidden = clickSpy(add(`<a href="#">${texts[0]}</a>`, { width: 0, height: 0 }))
      expect(await run(action)).toBe(false)
      expect(hidden).not.toHaveBeenCalled()
    })

    it('skips a disabled <button> and returns false when it is the only match', async () => {
      const disabled = clickSpy(add(`<button disabled>${texts[0]}</button>`))
      expect(await run(action)).toBe(false)
      expect(disabled).not.toHaveBeenCalled()
    })

    it('skips an aria-disabled="true" link and returns false when it is the only match', async () => {
      const disabled = clickSpy(add(`<a href="#" aria-disabled="true">${texts[0]}</a>`))
      expect(await run(action)).toBe(false)
      expect(disabled).not.toHaveBeenCalled()
    })

    it('skips disabled matches and clicks the next enabled one', async () => {
      const disabledButton = clickSpy(add(`<button disabled>${texts[0]}</button>`))
      const ariaDisabled = clickSpy(add(`<a href="#" aria-disabled="true">${texts[0]}</a>`))
      const enabled = clickSpy(add(`<a href="#" aria-disabled="false">${texts[0]}</a>`))
      expect(await run(action)).toBe(true)
      expect(disabledButton).not.toHaveBeenCalled()
      expect(ariaDisabled).not.toHaveBeenCalled()
      expect(enabled).toHaveBeenCalledTimes(1)
    })

    it('shows the not-found toast when the only match is disabled', async () => {
      add(`<button disabled>${texts[0]}</button>`)
      vi.mocked(showPageToast).mockClear()
      vi.mocked(executeScript).mockImplementationOnce(async (fn: any) => [{ result: fn() }] as any)
      expect(await handleAction(action)).toBe(true)
      expect(showPageToast).toHaveBeenCalledWith(toast)
    })

    it('returns false for non-matching or partial text', async () => {
      const clicks = [`${texts[0]} steps`, `See ${texts[0]}`, other, ''].map((t) => clickSpy(add(`<a href="#">${t}</a>`)))
      add(`<div>${texts[0]}</div>`)
      expect(await run(action)).toBe(false)
      for (const c of clicks) expect(c).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('')
    })
  })

  it('prevpage also matches rel="previous"', async () => {
    const decoy = clickSpy(add('<a href="#">Previous</a>'))
    const onClick = clickSpy(add('<a rel="external previous" href="#x">go</a>'))
    expect(await run('prevpage')).toBe(true)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(decoy).not.toHaveBeenCalled()
  })
})

describe('dark mode toggle', () => {
  const STYLE_ID = '__shortkeys-darkmode'

  function toggleDarkMode() {
    const existing = document.getElementById(STYLE_ID)
    if (existing) { existing.remove(); return }
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `
      html { filter: invert(1) hue-rotate(180deg) !important; }
      img, video, picture, canvas, svg, [style*="background-image"] {
        filter: invert(1) hue-rotate(180deg) !important;
      }
    `
    document.documentElement.appendChild(style)
  }

  beforeEach(() => {
    const existing = document.getElementById(STYLE_ID)
    if (existing) existing.remove()
  })

  it('injects dark mode style on first call', () => {
    toggleDarkMode()
    const style = document.getElementById(STYLE_ID)
    expect(style).toBeTruthy()
    expect(style!.textContent).toContain('invert(1)')
    expect(style!.textContent).toContain('hue-rotate(180deg)')
  })

  it('removes dark mode style on second call (toggle off)', () => {
    toggleDarkMode() // on
    expect(document.getElementById(STYLE_ID)).toBeTruthy()
    toggleDarkMode() // off
    expect(document.getElementById(STYLE_ID)).toBeNull()
  })

  it('toggles back on after being toggled off', () => {
    toggleDarkMode() // on
    toggleDarkMode() // off
    toggleDarkMode() // on again
    expect(document.getElementById(STYLE_ID)).toBeTruthy()
  })

  it('preserves images by double-inverting them', () => {
    toggleDarkMode()
    const style = document.getElementById(STYLE_ID)
    expect(style!.textContent).toContain('img, video, picture, canvas, svg')
  })
})

describe('cheat sheet overlay', () => {
  const OVERLAY_ID = '__shortkeys-cheatsheet'

  function createCheatSheet(keys: Array<{ key: string; action: string; label?: string; enabled?: boolean }>) {
    const existing = document.getElementById(OVERLAY_ID)
    if (existing) { existing.remove(); return }
    const overlay = document.createElement('div')
    overlay.id = OVERLAY_ID
    const activeKeys = keys.filter((k) => k.key && k.action && k.enabled !== false)
    for (const k of activeKeys) {
      const row = document.createElement('div')
      row.className = 'cheatsheet-row'
      row.setAttribute('data-key', k.key)
      row.setAttribute('data-label', k.label || k.action)
      overlay.appendChild(row)
    }
    document.body.appendChild(overlay)
  }

  beforeEach(() => {
    const existing = document.getElementById(OVERLAY_ID)
    if (existing) existing.remove()
  })

  it('creates overlay with active shortcuts', () => {
    createCheatSheet([
      { key: 'ctrl+b', action: 'newtab', label: 'New tab' },
      { key: 'j', action: 'scrolldown', label: 'Scroll down' },
    ])
    const overlay = document.getElementById(OVERLAY_ID)
    expect(overlay).toBeTruthy()
    const rows = overlay!.querySelectorAll('.cheatsheet-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].getAttribute('data-key')).toBe('ctrl+b')
    expect(rows[0].getAttribute('data-label')).toBe('New tab')
  })

  it('excludes disabled shortcuts', () => {
    createCheatSheet([
      { key: 'ctrl+b', action: 'newtab', enabled: true },
      { key: 'ctrl+c', action: 'closetab', enabled: false },
    ])
    const rows = document.querySelectorAll('.cheatsheet-row')
    expect(rows).toHaveLength(1)
    expect(rows[0].getAttribute('data-key')).toBe('ctrl+b')
  })

  it('excludes shortcuts with no key', () => {
    createCheatSheet([
      { key: '', action: 'newtab' },
      { key: 'j', action: 'scrolldown' },
    ])
    const rows = document.querySelectorAll('.cheatsheet-row')
    expect(rows).toHaveLength(1)
  })

  it('toggles off when called again', () => {
    createCheatSheet([{ key: 'j', action: 'scrolldown' }])
    expect(document.getElementById(OVERLAY_ID)).toBeTruthy()
    createCheatSheet([{ key: 'j', action: 'scrolldown' }])
    expect(document.getElementById(OVERLAY_ID)).toBeNull()
  })

  it('uses action name when no label is set', () => {
    createCheatSheet([{ key: 'j', action: 'scrolldown' }])
    const row = document.querySelector('.cheatsheet-row')
    expect(row!.getAttribute('data-label')).toBe('scrolldown')
  })
})
