// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/utils/execute-script', () => ({ executeScript: vi.fn(), showPageToast: vi.fn() }))

import captureScreenshot, { screenshotFilename } from '../src/actions/capture-screenshot'
import { executeScript, showPageToast } from '../src/utils/execute-script'

const mockedExecuteScript = vi.mocked(executeScript)
const TAB = { id: 5, url: 'https://example.com/some/page', height: 700, width: 1200 }

let attach: ReturnType<typeof vi.fn>
let sendCommand: ReturnType<typeof vi.fn>
let detach: ReturnType<typeof vi.fn>
let runtime: { lastError?: { message: string } }
let attachCallback: (() => Promise<void>) | undefined

beforeEach(() => {
  vi.useFakeTimers()
  attachCallback = undefined
  attach = vi.fn((_target, _version, cb) => {
    attachCallback = cb
  })
  sendCommand = vi.fn((_target, method, _params, cb) => {
    cb(method === 'Page.captureScreenshot' ? { data: 'AAAA' } : {})
  })
  detach = vi.fn()
  runtime = {}
  vi.stubGlobal('browser', {
    runtime,
    tabs: { query: vi.fn().mockResolvedValue([TAB]) },
    debugger: { attach, sendCommand, detach },
  })
  vi.mocked(showPageToast).mockClear()
  mockedExecuteScript.mockReset()
  mockedExecuteScript.mockResolvedValue([{ result: 3000 }] as any)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function run(options?: { fullsize?: boolean; force?: boolean }) {
  await captureScreenshot(options)
  expect(attach).toHaveBeenCalledWith({ tabId: 5 }, '1.3', expect.any(Function))
  const done = attachCallback!()
  await vi.runAllTimersAsync()
  return done
}

function metricsHeight() {
  const call = sendCommand.mock.calls.find(([, method]) => method === 'Emulation.setDeviceMetricsOverride')
  return call![2]
}

describe('captureScreenshot', () => {
  it('uses the visible tab height by default and downloads <hostname>.png', async () => {
    await run()
    expect(metricsHeight()).toEqual({ height: 700, width: 1200, mobile: false, deviceScaleFactor: 0 })
    expect(sendCommand).toHaveBeenCalledWith({ tabId: 5 }, 'Page.captureScreenshot', undefined, expect.any(Function))
    expect(mockedExecuteScript).toHaveBeenCalledTimes(1)
    expect(mockedExecuteScript).toHaveBeenCalledWith(expect.any(Function), [
      'example.com.png',
      'data:image/png;base64,AAAA',
    ])
    expect(detach).toHaveBeenCalledWith({ tabId: 5 })
  })

  it('waits 200 ms after overriding device metrics before capturing', async () => {
    await captureScreenshot()
    const done = attachCallback!()
    await vi.advanceTimersByTimeAsync(199)
    expect(sendCommand.mock.calls.map(([, m]) => m)).toEqual(['Emulation.setDeviceMetricsOverride'])
    await vi.advanceTimersByTimeAsync(1)
    await vi.runAllTimersAsync()
    await done
    expect(sendCommand.mock.calls.map(([, m]) => m)).toContain('Page.captureScreenshot')
  })

  it('uses document.body.scrollHeight for fullsize', async () => {
    await run({ fullsize: true })
    expect(metricsHeight().height).toBe(3000)
    const measure = mockedExecuteScript.mock.calls[0][0] as () => number
    Object.defineProperty(document.body, 'scrollHeight', { configurable: true, value: 4321 })
    expect(measure()).toBe(4321)
    delete (document.body as any).scrollHeight
  })

  it('measures document.documentElement when the page has no body', async () => {
    await run({ fullsize: true })
    const measure = mockedExecuteScript.mock.calls[0][0] as () => number
    const body = document.body
    document.documentElement.removeChild(body)
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 987 })
    try {
      expect(document.body).toBeNull()
      expect(measure()).toBe(987)
    } finally {
      delete (document.documentElement as any).scrollHeight
      document.documentElement.appendChild(body)
    }
  })

  it.each([
    ['file:///tmp/a.html'],
    ['about:blank'],
    ['data:text/html,<p>hi</p>'],
    ['not a url'],
    [''],
    [undefined],
  ])('downloads screenshot.png when %j has no hostname', async (url) => {
    vi.mocked(browser.tabs.query).mockResolvedValueOnce([{ ...TAB, url }] as any)
    await run()
    expect(mockedExecuteScript).toHaveBeenCalledWith(expect.any(Function), [
      'screenshot.png',
      'data:image/png;base64,AAAA',
    ])
  })

  it('names the file after the hostname when there is one', () => {
    expect(screenshotFilename('https://example.com/x')).toBe('example.com.png')
    expect(screenshotFilename('http://localhost:3000/')).toBe('localhost.png')
  })

  it.each([[undefined], [[]], [[{}]]])('falls back to 0 when the scroll-height script returns %j', async (result) => {
    mockedExecuteScript.mockResolvedValueOnce(result as any)
    await run({ fullsize: true })
    expect(metricsHeight().height).toBe(0)
  })

  it('caps the height at MAX_HEIGHT for forced fullsize without measuring the page', async () => {
    await run({ fullsize: true, force: true })
    expect(metricsHeight().height).toBe(16348)
    expect(mockedExecuteScript).toHaveBeenCalledTimes(1)
  })

  it('ignores force when fullsize is off', async () => {
    await run({ force: true })
    expect(metricsHeight().height).toBe(700)
  })

  it('detaches the debugger and shows a toast instead of rejecting when a command throws', async () => {
    sendCommand.mockImplementation(() => {
      throw new Error('boom')
    })
    await captureScreenshot()
    await expect(attachCallback!()).resolves.toBeUndefined()
    expect(showPageToast).toHaveBeenCalledWith("Can't take a screenshot of this page")
    expect(mockedExecuteScript).not.toHaveBeenCalled()
    expect(detach).toHaveBeenCalledWith({ tabId: 5 })
  })

  it('shows a toast and does not detach when the debugger fails to attach', async () => {
    attach.mockImplementation((_target, _version, cb) => {
      attachCallback = async () => {
        runtime.lastError = { message: 'Cannot access a chrome:// URL' }
        try {
          await cb()
        } finally {
          delete runtime.lastError
        }
      }
    })
    await captureScreenshot()
    await expect(attachCallback!()).resolves.toBeUndefined()
    expect(showPageToast).toHaveBeenCalledWith("Can't take a screenshot of this page")
    expect(sendCommand).not.toHaveBeenCalled()
    expect(mockedExecuteScript).not.toHaveBeenCalled()
    expect(detach).not.toHaveBeenCalled()
  })

  it.each([
    ['returns no result', () => undefined],
    ['returns no data', () => ({})],
    ['sets lastError', () => {
      runtime.lastError = { message: 'Another debugger is already attached' }
      return undefined
    }],
  ])('shows a toast without downloading when Page.captureScreenshot %s', async (_label, respond) => {
    sendCommand.mockImplementation((_target, method, _params, cb) => {
      if (method !== 'Page.captureScreenshot') return cb({})
      const res = respond()
      cb(res)
      delete runtime.lastError
    })
    await expect(run()).resolves.toBeUndefined()
    expect(showPageToast).toHaveBeenCalledWith("Can't take a screenshot of this page")
    expect(mockedExecuteScript).not.toHaveBeenCalled()
    expect(detach).toHaveBeenCalledWith({ tabId: 5 })
  })

  it('does not show a toast on a successful capture', async () => {
    await run()
    expect(showPageToast).not.toHaveBeenCalled()
  })

  it('shows a toast instead of throwing when browser.debugger is unavailable', async () => {
    const query = vi.fn().mockResolvedValue([TAB])
    vi.stubGlobal('browser', { tabs: { query } })

    await expect(captureScreenshot({ fullsize: true })).resolves.toBeUndefined()

    expect(showPageToast).toHaveBeenCalledTimes(1)
    expect(showPageToast).toHaveBeenCalledWith("Screenshots aren't supported in this browser")
    expect(query).not.toHaveBeenCalled()
    expect(mockedExecuteScript).not.toHaveBeenCalled()
    expect(attach).not.toHaveBeenCalled()
  })

  it('injects a downloader that saves the data URL under the given filename', async () => {
    await run()
    const [download, args] = mockedExecuteScript.mock.calls[0] as unknown as [
      (filename: string, data: string) => Promise<void>,
      [string, string],
    ]

    const blob = new Blob(['png'])
    const fetchMock = vi.fn().mockResolvedValue({ blob: () => Promise.resolve(blob) })
    vi.stubGlobal('fetch', fetchMock)
    const createObjectURL = vi.fn(() => 'blob:fake')
    const originalCreateObjectURL = URL.createObjectURL
    URL.createObjectURL = createObjectURL
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const createElement = vi.spyOn(document, 'createElement')

    await download(...args)

    expect(fetchMock).toHaveBeenCalledWith('data:image/png;base64,AAAA')
    expect(createObjectURL).toHaveBeenCalledWith(blob)
    const anchor = createElement.mock.results[0].value as HTMLAnchorElement
    expect(anchor.download).toBe('example.com.png')
    expect(anchor.href).toBe('blob:fake')
    expect(click).toHaveBeenCalledTimes(1)
    URL.createObjectURL = originalCreateObjectURL
    click.mockRestore()
    createElement.mockRestore()
  })
})
