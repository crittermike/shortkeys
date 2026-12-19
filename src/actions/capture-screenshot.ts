import { executeScript, showPageToast } from '../utils/execute-script'

const MAX_HEIGHT = 16348
const PROTOCOL_VERSION = '1.3'
const CAPTURE_FAILED = "Can't take a screenshot of this page"

// Reading lastError inside the callback also marks it as checked, so Chrome doesn't log it.
function lastError(): unknown {
  return browser.runtime?.lastError
}

async function sendCommand(tabId: number, method: string, params?: any, waitMs = 0): Promise<any> {
  return new Promise((resolve, reject) => {
    try {
      browser.debugger.sendCommand({ tabId }, method, params, (res: any) => {
        const result = lastError() ? undefined : res
        setTimeout(() => resolve(result), waitMs)
      })
    } catch (e) {
      reject(e)
    }
  })
}

async function getBodyScrollHeight(): Promise<number> {
  const result = await executeScript(() => (document.body ?? document.documentElement).scrollHeight)
  return result?.[0]?.result ?? 0
}

export function screenshotFilename(url?: string): string {
  try {
    const { hostname } = new URL(url!)
    if (hostname) return `${hostname}.png`
  } catch {}
  return 'screenshot.png'
}

async function downloadBase64File(filename: string, data: string): Promise<void> {
  const res = await fetch(data)
  const blob = await res.blob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
}

export default async function captureScreenshot(
  { fullsize = false, force = false } = {},
): Promise<void> {
  // Firefox builds don't request the debugger permission, so the API is absent there.
  if (!browser.debugger) {
    await showPageToast("Screenshots aren't supported in this browser")
    return
  }

  const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
  const { id: tabId, url, height: defaultHeight, width } = tab

  // Attach fails on chrome:// pages, the Web Store, or tabs that already have a debugger attached.
  browser.debugger.attach({ tabId: tabId! }, PROTOCOL_VERSION, async () => {
    if (lastError()) {
      await showPageToast(CAPTURE_FAILED)
      return
    }
    try {
      let height = defaultHeight!
      if (fullsize) {
        height = force ? MAX_HEIGHT : await getBodyScrollHeight()
      }

      await sendCommand(
        tabId!,
        'Emulation.setDeviceMetricsOverride',
        { height, width, mobile: false, deviceScaleFactor: 0 },
        200,
      )

      const data = (await sendCommand(tabId!, 'Page.captureScreenshot'))?.data
      if (!data) {
        await showPageToast(CAPTURE_FAILED)
        return
      }
      const filename = screenshotFilename(url)
      const base64 = `data:image/png;base64,${data}`
      executeScript(downloadBase64File, [filename, base64])
    } catch {
      await showPageToast(CAPTURE_FAILED)
    } finally {
      browser.debugger.detach({ tabId: tabId! })
    }
  })
}
