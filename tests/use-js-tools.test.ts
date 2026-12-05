import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'

const state = vi.hoisted(() => ({ firefox: false }))

vi.mock('@/utils/firefox-consent', () => ({
  get IS_FIREFOX() { return state.firefox },
}))

vi.mock('@/utils/test-javascript', () => ({
  executeJavascriptOnTab: vi.fn(),
}))

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
}))

const mockTabsQuery = vi.fn()
const mockSendMessage = vi.fn()

const originalChrome = globalThis.chrome
const originalBrowser = globalThis.browser

// @ts-ignore
globalThis.chrome = {
  ...(originalChrome ?? {}),
  tabs: { ...(originalChrome?.tabs ?? {}), query: mockTabsQuery },
}

// @ts-ignore
globalThis.browser = {
  ...(originalBrowser ?? {}),
  runtime: { ...(originalBrowser?.runtime ?? {}), sendMessage: mockSendMessage },
}

afterAll(() => {
  globalThis.chrome = originalChrome
  globalThis.browser = originalBrowser
})

import { useJsTools } from '../src/composables/useJsTools'
import { useShortcuts } from '../src/composables/useShortcuts'
import { useToast } from '../src/composables/useToast'
import { executeJavascriptOnTab } from '../src/utils/test-javascript'
import type { KeySetting } from '../src/utils/url-matching'

const mockExecute = vi.mocked(executeJavascriptOnTab)

describe('useJsTools', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.firefox = false
    const tools = useJsTools()
    tools.openTabs.value = []
    tools.selectedTabId.value = null
    tools.userscriptUrl.value = ''
    tools.userscriptLoading.value = false
    tools.userscriptMessage.value = ''
    useShortcuts().keys.value = [{ id: 'a', key: 'x', action: 'javascript', code: 'old' } as KeySetting]
    useToast().dismissSnack()
  })

  describe('refreshTabs', () => {
    it('drops tabs without an id or url and chrome URLs, and selects the first tab', async () => {
      mockTabsQuery.mockResolvedValue([
        { id: 1, url: 'chrome://settings', title: 'Settings' },
        { id: 2, title: 'No URL' },
        { url: 'https://no-id.example.com', title: 'No id' },
        { id: 3, url: 'chrome-extension://abc/options.html', title: 'Ext' },
        { id: 4, url: 'https://example.com', title: 'Example', favIconUrl: 'https://example.com/f.ico' },
        { id: 5, url: 'https://other.example.com' },
      ])
      const { refreshTabs, openTabs, selectedTabId } = useJsTools()
      await refreshTabs()

      expect(openTabs.value).toEqual([
        { id: 4, title: 'Example', url: 'https://example.com', favIconUrl: 'https://example.com/f.ico' },
        { id: 5, title: '', url: 'https://other.example.com', favIconUrl: undefined },
      ])
      expect(selectedTabId.value).toBe(4)
    })

    it('keeps an existing selection', async () => {
      mockTabsQuery.mockResolvedValue([
        { id: 4, url: 'https://example.com', title: 'Example' },
        { id: 5, url: 'https://other.example.com', title: 'Other' },
      ])
      const { refreshTabs, selectedTabId } = useJsTools()
      selectedTabId.value = 5
      await refreshTabs()
      expect(selectedTabId.value).toBe(5)
    })

    it('leaves the selection empty when no tab qualifies', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, url: 'chrome://newtab' }])
      const { refreshTabs, openTabs, selectedTabId } = useJsTools()
      await refreshTabs()
      expect(openTabs.value).toEqual([])
      expect(selectedTabId.value).toBeNull()
    })
  })

  describe('testJavascript', () => {
    const row = { id: 'a', key: 'x', action: 'javascript', code: 'alert(1)' } as KeySetting

    it('shows a danger toast when no tab is selected', async () => {
      await useJsTools().testJavascript(row)
      const { snackMessage, snackType } = useToast()
      expect(mockExecute).not.toHaveBeenCalled()
      expect(snackMessage.value).toBe('Select a tab to test on')
      expect(snackType.value).toBe('danger')
    })

    it('shows a success toast with the hostname', async () => {
      mockExecute.mockResolvedValue({ success: true, hostname: 'example.com' } as any)
      const tools = useJsTools()
      tools.selectedTabId.value = 7
      await tools.testJavascript(row)

      expect(mockExecute).toHaveBeenCalledWith(7, 'alert(1)', row)
      const { snackMessage, snackType } = useToast()
      expect(snackMessage.value).toBe('✓ Ran on example.com')
      expect(snackType.value).toBe('success')
    })

    it('shows the error toast from executeJavascriptOnTab', async () => {
      mockExecute.mockResolvedValue({ success: false, error: 'Cannot access page' } as any)
      const tools = useJsTools()
      tools.selectedTabId.value = 7
      await tools.testJavascript({ ...row, code: undefined } as KeySetting)

      expect(mockExecute).toHaveBeenCalledWith(7, '', expect.anything())
      const { snackMessage, snackType } = useToast()
      expect(snackMessage.value).toBe('Cannot access page')
      expect(snackType.value).toBe('danger')
    })
  })

  describe('importUserscript', () => {
    it('reports that remote loading is unavailable in Firefox', async () => {
      state.firefox = true
      const tools = useJsTools()
      tools.userscriptUrl.value = 'https://greasyfork.org/scripts/1'
      await tools.importUserscript(0)

      expect(mockSendMessage).not.toHaveBeenCalled()
      expect(tools.userscriptMessage.value).toBe('Remote userscript loading is unavailable in Firefox.')
      expect(tools.userscriptLoading.value).toBe(false)
    })

    it('does nothing for a blank URL', async () => {
      const tools = useJsTools()
      tools.userscriptUrl.value = '   '
      tools.userscriptMessage.value = 'previous'
      await tools.importUserscript(0)

      expect(mockSendMessage).not.toHaveBeenCalled()
      expect(tools.userscriptMessage.value).toBe('previous')
      expect(tools.userscriptLoading.value).toBe(false)
    })

    it('shows the error from the background reply', async () => {
      mockSendMessage.mockResolvedValue({ error: 'HTTP 404' })
      const tools = useJsTools()
      tools.userscriptUrl.value = 'https://example.com/a.user.js'
      await tools.importUserscript(0)

      expect(tools.userscriptMessage.value).toBe('❌ HTTP 404')
      expect(tools.userscriptLoading.value).toBe(false)
      expect(tools.userscriptUrl.value).toBe('https://example.com/a.user.js')
      expect(useShortcuts().keys.value[0].code).toBe('old')
    })

    it('imports parsed code into the shortcut and clears the URL', async () => {
      mockSendMessage.mockImplementation(async () => {
        expect(useJsTools().userscriptLoading.value).toBe(true)
        return {
          text: '// ==UserScript==\n// @name My Script\n// ==/UserScript==\nconsole.log("hi")',
        }
      })
      const tools = useJsTools()
      tools.userscriptUrl.value = '  https://greasyfork.org/en/scripts/123-my-script  '
      await tools.importUserscript(0)

      expect(mockSendMessage).toHaveBeenCalledWith({
        action: 'fetchUrl',
        url: 'https://greasyfork.org/scripts/123/code/script.user.js',
      })
      expect(useShortcuts().keys.value[0].code).toBe('console.log("hi")')
      expect(tools.userscriptMessage.value).toBe('✓ Imported: My Script')
      expect(tools.userscriptUrl.value).toBe('')
      expect(tools.userscriptLoading.value).toBe(false)
    })

    it('shows the thrown error message', async () => {
      mockSendMessage.mockRejectedValue(new Error('Network down'))
      const tools = useJsTools()
      tools.userscriptUrl.value = 'https://example.com/a.user.js'
      await tools.importUserscript(0)

      expect(tools.userscriptMessage.value).toBe('❌ Network down')
      expect(tools.userscriptLoading.value).toBe(false)
    })

    it('falls back to a generic message when the error has none', async () => {
      mockSendMessage.mockRejectedValue({})
      const tools = useJsTools()
      tools.userscriptUrl.value = 'https://example.com/a.user.js'
      await tools.importUserscript(0)

      expect(tools.userscriptMessage.value).toBe('❌ Failed to fetch')
      expect(tools.userscriptLoading.value).toBe(false)
    })
  })
})
