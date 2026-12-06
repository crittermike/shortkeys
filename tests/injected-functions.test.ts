import { describe, it, expect, vi, beforeEach } from 'vitest'
import { executeScript } from '../src/utils/execute-script'
import { handleAction } from '../src/actions/action-handlers'

vi.mock('../src/utils/execute-script', () => ({
  executeScript: vi.fn().mockResolvedValue([{ result: null }]),
  showPageToast: vi.fn().mockResolvedValue(undefined),
}))

/**
 * @vitest-environment jsdom
 *
 * Behavioral tests for injected page functions.
 * These test the actual functions passed to executeScript by simulating DOM elements.
 */

describe('inserttext injected function', () => {
  // Extract the function logic from action-handlers.ts inserttext handler
  function insertTextFn(text: string) {
    const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
    if (el && ('value' in el)) {
      const start = el.selectionStart ?? el.value.length
      const end = el.selectionEnd ?? el.value.length
      el.value = el.value.slice(0, start) + text + el.value.slice(end)
      el.selectionStart = el.selectionEnd = start + text.length
      el.dispatchEvent(new Event('input', { bubbles: true }))
    } else if (document.activeElement?.isContentEditable) {
      document.execCommand('insertText', false, text)
    }
  }

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('inserts text into an empty input at cursor position', () => {
    const input = document.createElement('input')
    input.value = ''
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 0
    input.selectionEnd = 0

    insertTextFn('hello')

    expect(input.value).toBe('hello')
    expect(input.selectionStart).toBe(5)
  })

  it('inserts text at cursor position in the middle of existing text', () => {
    const input = document.createElement('input')
    input.value = 'world'
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 0
    input.selectionEnd = 0

    insertTextFn('hello ')

    expect(input.value).toBe('hello world')
    expect(input.selectionStart).toBe(6)
  })

  it('replaces selected text in an input', () => {
    const input = document.createElement('input')
    input.value = 'hello world'
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 6
    input.selectionEnd = 11

    insertTextFn('everyone')

    expect(input.value).toBe('hello everyone')
  })

  it('works with textarea elements', () => {
    const textarea = document.createElement('textarea')
    textarea.value = 'line1\nline2'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.selectionStart = 5
    textarea.selectionEnd = 5

    insertTextFn('\ninserted')

    expect(textarea.value).toBe('line1\ninserted\nline2')
  })

  it('appends text when no selection info is available', () => {
    const input = document.createElement('input')
    input.value = 'existing'
    document.body.appendChild(input)
    input.focus()
    // Simulate no selectionStart by setting it to end
    input.selectionStart = input.value.length
    input.selectionEnd = input.value.length

    insertTextFn(' more')

    expect(input.value).toBe('existing more')
  })

  it('dispatches input event for reactivity', () => {
    const input = document.createElement('input')
    input.value = ''
    document.body.appendChild(input)
    input.focus()
    input.selectionStart = 0
    input.selectionEnd = 0

    const handler = vi.fn()
    input.addEventListener('input', handler)

    insertTextFn('test')

    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('uses execCommand for contentEditable elements', () => {
    const div = document.createElement('div')
    div.contentEditable = 'true'
    div.tabIndex = 0
    // jsdom doesn't support isContentEditable, so define it
    Object.defineProperty(div, 'isContentEditable', { value: true })
    document.body.appendChild(div)
    div.focus()

    document.execCommand = vi.fn()
    insertTextFn('editable text')

    expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'editable text')
  })

  it('does nothing when focused element is not an input', () => {
    const div = document.createElement('div')
    document.body.appendChild(div)
    div.focus()

    // Should not throw
    insertTextFn('text')
  })
})

describe('video control injected functions', () => {
  let video: HTMLVideoElement

  async function injected(action: string): Promise<() => void> {
    vi.mocked(executeScript).mockClear()
    expect(await handleAction(action)).toBe(true)
    expect(executeScript).toHaveBeenCalledTimes(1)
    return vi.mocked(executeScript).mock.calls[0][0] as () => void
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
    const fn = await injected('videospeedup')
    video.playbackRate = 1
    fn()
    expect(video.playbackRate).toBe(1.25)
    video.playbackRate = 15.9
    fn()
    expect(video.playbackRate).toBe(16)
    fn()
    expect(video.playbackRate).toBe(16)
  })

  it('speed down steps by 0.25 and clamps at 0.25', async () => {
    const fn = await injected('videospeeddown')
    video.playbackRate = 1
    fn()
    expect(video.playbackRate).toBe(0.75)
    video.playbackRate = 0.3
    fn()
    expect(video.playbackRate).toBe(0.25)
    fn()
    expect(video.playbackRate).toBe(0.25)
  })

  it('speed reset sets 1x', async () => {
    const fn = await injected('videospeedreset')
    video.playbackRate = 2.5
    fn()
    expect(video.playbackRate).toBe(1)
  })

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

describe('scroll focused element logic (#300)', () => {
  it('scrolls focused scrollable element instead of window', () => {
    const div = document.createElement('div')
    div.tabIndex = 0
    Object.defineProperty(div, 'scrollHeight', { value: 1000, configurable: true })
    Object.defineProperty(div, 'clientHeight', { value: 200, configurable: true })
    div.scrollBy = vi.fn()
    document.body.appendChild(div)
    div.focus()

    expect(document.activeElement).toBe(div)

    const el = document.activeElement
    const t = el && el !== document.body && el.scrollHeight > el.clientHeight ? el : window
    t.scrollBy({ left: 0, top: 50, behavior: 'auto' as ScrollBehavior })

    expect(div.scrollBy).toHaveBeenCalledWith({ left: 0, top: 50, behavior: 'auto' })
  })

  it('falls back to window when focused element is not scrollable', () => {
    const div = document.createElement('div')
    div.tabIndex = 0
    Object.defineProperty(div, 'scrollHeight', { value: 100, configurable: true })
    Object.defineProperty(div, 'clientHeight', { value: 100, configurable: true })
    document.body.appendChild(div)
    div.focus()

    const windowSpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

    const el = document.activeElement
    const t = el && el !== document.body && el.scrollHeight > el.clientHeight ? el : window
    t.scrollBy({ left: 0, top: 50, behavior: 'auto' as ScrollBehavior })

    expect(windowSpy).toHaveBeenCalledWith({ left: 0, top: 50, behavior: 'auto' })
    windowSpy.mockRestore()
  })

  it('falls back to window when body is focused', () => {
    document.body.focus()

    const windowSpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

    const el = document.activeElement
    const t = el && el !== document.body && el.scrollHeight > el.clientHeight ? el : window
    t.scrollBy({ left: 0, top: 50, behavior: 'auto' as ScrollBehavior })

    expect(windowSpy).toHaveBeenCalled()
    windowSpy.mockRestore()
  })

  it('handles horizontal scrolling in focused element', () => {
    const div = document.createElement('div')
    div.tabIndex = 0
    Object.defineProperty(div, 'scrollWidth', { value: 2000, configurable: true })
    Object.defineProperty(div, 'clientWidth', { value: 300, configurable: true })
    div.scrollBy = vi.fn()
    document.body.appendChild(div)
    div.focus()

    const el = document.activeElement
    const t = el && el !== document.body && el.scrollWidth > el.clientWidth ? el : window
    t.scrollBy({ left: 50, top: 0, behavior: 'auto' as ScrollBehavior })

    expect(div.scrollBy).toHaveBeenCalledWith({ left: 50, top: 0, behavior: 'auto' })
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
