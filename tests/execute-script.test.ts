// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { executeScript, showPageToast } from '../src/utils/execute-script'

let query: ReturnType<typeof vi.fn>
let scriptingExecute: ReturnType<typeof vi.fn>

beforeEach(() => {
  query = vi.fn().mockResolvedValue([{ id: 7 }])
  scriptingExecute = vi.fn().mockResolvedValue([{ result: 'ok' }])
  vi.stubGlobal('browser', { tabs: { query }, scripting: { executeScript: scriptingExecute } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('executeScript', () => {
  it.each([[[]], [[{}]]])('throws when there is no usable active tab (%j)', async (tabs) => {
    query.mockResolvedValue(tabs)
    await expect(executeScript(() => 1)).rejects.toThrow('No active tab found')
    expect(scriptingExecute).not.toHaveBeenCalled()
  })

  it('injects the function with args into the active tab and returns the result', async () => {
    const fn = (a: number) => a
    await expect(executeScript(fn, [3])).resolves.toEqual([{ result: 'ok' }])
    expect(query).toHaveBeenCalledWith({ currentWindow: true, active: true })
    expect(scriptingExecute).toHaveBeenCalledWith({ target: { tabId: 7 }, func: fn, args: [3] })
  })

  it('runs immediately on a loading page only when asked', async () => {
    const fn = () => 1
    await executeScript(fn, [], { immediate: true })
    expect(scriptingExecute).toHaveBeenCalledWith({ target: { tabId: 7 }, func: fn, args: [], injectImmediately: true })
  })
})

describe('showPageToast', () => {
  it('swallows injection errors', async () => {
    scriptingExecute.mockRejectedValue(new Error('Cannot access a chrome:// URL'))
    await expect(showPageToast('hi')).resolves.toBeUndefined()
  })

  it('swallows a missing active tab', async () => {
    query.mockResolvedValue([])
    await expect(showPageToast('hi')).resolves.toBeUndefined()
  })

  it('injected toast replaces any existing toast and removes itself after its timers', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0))
    scriptingExecute.mockImplementation(async ({ func, args }) => [{ result: func(...args) }])

    await showPageToast('First')
    await showPageToast('Second')

    const toasts = document.querySelectorAll('#__shortkeys-toast')
    expect(toasts).toHaveLength(1)
    const el = toasts[0] as HTMLElement
    expect(el.textContent).toBe('Second')
    expect(el.style.opacity).toBe('0')

    vi.advanceTimersByTime(0)
    expect(el.style.opacity).toBe('1')

    vi.advanceTimersByTime(1800)
    expect(el.style.opacity).toBe('0')
    expect(document.getElementById('__shortkeys-toast')).not.toBeNull()

    vi.advanceTimersByTime(200)
    expect(document.getElementById('__shortkeys-toast')).toBeNull()
  })

  it('injected toast attaches to the root element before the body exists', async () => {
    scriptingExecute.mockImplementation(async ({ func, args }) => [{ result: func(...args) }])
    const body = document.body
    body.remove()
    try {
      await showPageToast('Early')
      expect(document.documentElement.querySelector('#__shortkeys-toast')?.textContent).toBe('Early')
    } finally {
      document.getElementById('__shortkeys-toast')?.remove()
      document.documentElement.appendChild(body)
    }
  })
})
