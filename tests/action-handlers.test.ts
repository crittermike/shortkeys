import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { JSDOM } from 'jsdom'
import { getAllActionValues } from '../src/utils/actions-registry'
import { getManifestCommandActions } from './manifest-commands'

// Mock the browser APIs and executeScript before importing action-handlers
const mockTabsQuery = vi.fn()
const mockTabsCreate = vi.fn()
const mockTabsRemove = vi.fn()
const mockTabsDuplicate = vi.fn()
const mockTabsUpdate = vi.fn()
const mockTabsMove = vi.fn()
const mockTabsGetZoom = vi.fn()
const mockTabsSetZoom = vi.fn()
const mockTabsReload = vi.fn()
const mockTabsDiscard = vi.fn()
const mockTabsGoBack = vi.fn()
const mockTabsGoForward = vi.fn()
const mockWindowsCreate = vi.fn()
const mockWindowsRemove = vi.fn()
const mockWindowsUpdate = vi.fn()
const mockWindowsGetCurrent = vi.fn()
const mockSessionsGetRecentlyClosed = vi.fn()
const mockSessionsRestore = vi.fn()
const mockBrowsingDataRemove = vi.fn()
const mockBookmarksSearch = vi.fn()
const mockBookmarksCreate = vi.fn()
const mockBookmarksRemove = vi.fn()
const mockManagementLaunchApp = vi.fn()
const mockTabsSendMessage = vi.fn()
const mockPermissionsRequest = vi.fn()
const mockPermissionsContains = vi.fn()
const mockReadingListQuery = vi.fn()
const mockReadingListAddEntry = vi.fn()
const mockIsAllowedIncognitoAccess = vi.fn()

// Mock executeScript and showPageToast globally
vi.mock('../src/utils/execute-script', () => ({
  executeScript: vi.fn().mockResolvedValue([{ result: null }]),
  showPageToast: vi.fn().mockResolvedValue(undefined),
  RUN_IMMEDIATELY: { immediate: true },
}))

const firefoxState = vi.hoisted(() => ({ firefox: false }))
vi.mock('../src/utils/firefox-consent', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/utils/firefox-consent')>(),
  get IS_FIREFOX() { return firefoxState.firefox },
  hasFirefoxDataConsent: vi.fn().mockResolvedValue(true),
}))
vi.mock('../src/utils/firefox-user-scripts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/utils/firefox-user-scripts')>(),
  executeFirefoxUserScript: vi.fn().mockResolvedValue(undefined),
  getFirefoxScriptCode: vi.fn(async (_action: string, params: { code?: string }) => params.code || ''),
}))

vi.mock('../src/actions/capture-screenshot', () => ({ default: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../src/actions/last-used-tab', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/actions/last-used-tab')>(),
  switchToLastUsedTab: vi.fn().mockResolvedValue(undefined),
}))

// Set up browser global
const browserMock = {
  tabs: {
    query: mockTabsQuery,
    create: mockTabsCreate,
    remove: mockTabsRemove,
    duplicate: mockTabsDuplicate,
    update: mockTabsUpdate,
    move: mockTabsMove,
    getZoom: mockTabsGetZoom,
    setZoom: mockTabsSetZoom,
    reload: mockTabsReload,
    discard: mockTabsDiscard,
    goBack: mockTabsGoBack,
    goForward: mockTabsGoForward,
    onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
    onRemoved: { addListener: vi.fn(), removeListener: vi.fn() },
    sendMessage: mockTabsSendMessage,
  },
  windows: {
    create: mockWindowsCreate,
    remove: mockWindowsRemove,
    update: mockWindowsUpdate,
    getCurrent: mockWindowsGetCurrent,
  },
  sessions: {
    getRecentlyClosed: mockSessionsGetRecentlyClosed,
    restore: mockSessionsRestore,
  },
  browsingData: { remove: mockBrowsingDataRemove },
  bookmarks: { search: mockBookmarksSearch, create: mockBookmarksCreate, remove: mockBookmarksRemove },
  management: { launchApp: mockManagementLaunchApp },
  scripting: { executeScript: vi.fn() },
  debugger: { attach: vi.fn(), detach: vi.fn(), sendCommand: vi.fn() },
  permissions: { request: mockPermissionsRequest, contains: mockPermissionsContains },
  extension: { isAllowedIncognitoAccess: mockIsAllowedIncognitoAccess },
}

// @ts-ignore
globalThis.browser = browserMock
// @ts-ignore
globalThis.chrome = {
  ...browserMock,
  downloads: { search: vi.fn(), show: vi.fn() },
  tabs: { ...browserMock.tabs, group: vi.fn().mockResolvedValue(1), ungroup: vi.fn().mockResolvedValue(undefined), highlight: vi.fn().mockResolvedValue(undefined) },
  tabGroups: { update: vi.fn().mockResolvedValue(undefined), get: vi.fn().mockResolvedValue({ collapsed: false }), query: vi.fn().mockResolvedValue([]) },
  readingList: { query: mockReadingListQuery, addEntry: mockReadingListAddEntry },
}

// Now import the module under test
const { handleAction, getNextZoom, initFullscreenStateTracking } = await import('../src/actions/action-handlers')
const { executeScript, showPageToast } = await import('../src/utils/execute-script')
const { executeFirefoxUserScript, getFirefoxScriptCode } = await import('../src/utils/firefox-user-scripts')
const mockShowPageToast = vi.mocked(showPageToast)
const { default: captureScreenshot } = await import('../src/actions/capture-screenshot')
const { switchToLastUsedTab } = await import('../src/actions/last-used-tab')

const defaultTab = { id: 1, url: 'https://example.com', index: 2, windowId: 1, pinned: false, incognito: false, mutedInfo: { muted: false } }



beforeEach(() => {
  vi.clearAllMocks()
  mockTabsQuery.mockResolvedValue([defaultTab])
  mockTabsCreate.mockResolvedValue({ id: 2 })
  mockTabsRemove.mockResolvedValue(undefined)
  mockTabsDuplicate.mockResolvedValue(undefined)
  mockTabsUpdate.mockResolvedValue(undefined)
  mockTabsMove.mockResolvedValue(undefined)
  mockTabsGetZoom.mockResolvedValue(1.0)
  mockTabsSetZoom.mockResolvedValue(undefined)
  mockTabsReload.mockResolvedValue(undefined)
  mockTabsDiscard.mockResolvedValue(undefined)
  mockTabsGoBack.mockResolvedValue(undefined)
  mockTabsGoForward.mockResolvedValue(undefined)
  mockWindowsCreate.mockResolvedValue(undefined)
  mockWindowsRemove.mockResolvedValue(undefined)
  mockWindowsUpdate.mockResolvedValue(undefined)
  mockWindowsGetCurrent.mockResolvedValue({ id: 1, state: 'normal' })
  mockSessionsGetRecentlyClosed.mockResolvedValue([{ tab: { sessionId: 'sess1' } }])
  mockSessionsRestore.mockResolvedValue(undefined)
  mockBrowsingDataRemove.mockResolvedValue(undefined)
  mockBookmarksSearch.mockResolvedValue([])
  mockBookmarksCreate.mockResolvedValue({ id: 'bm1' })
  mockBookmarksRemove.mockResolvedValue(undefined)
  mockManagementLaunchApp.mockResolvedValue(undefined)
  mockPermissionsRequest.mockResolvedValue(true)
  mockPermissionsContains.mockResolvedValue(true)
  mockReadingListQuery.mockResolvedValue([])
  mockReadingListAddEntry.mockResolvedValue(undefined)
  mockIsAllowedIncognitoAccess.mockResolvedValue(true)
  vi.mocked(chrome.tabGroups.get).mockResolvedValue({ collapsed: false } as any)
  vi.mocked(chrome.tabGroups.update).mockImplementation(async (_groupId, changes: any) => ({
    collapsed: changes?.collapsed ?? false,
    title: changes?.title ?? '',
  }) as any)
})

describe('handleAction', () => {
  it('returns false for unknown actions', async () => {
    expect(await handleAction('nonexistent')).toBe(false)
  })

  it('returns true for known actions', async () => {
    expect(await handleAction('newtab')).toBe(true)
  })

  it('adds the active page to Chrome Reading List', async () => {
    mockTabsQuery.mockResolvedValueOnce([{ ...defaultTab, title: 'Example page' }])
    await expect(handleAction('addtoreadinglist')).resolves.toBe(true)
    expect(chrome.readingList.addEntry).toHaveBeenCalledWith({
      title: 'Example page',
      url: 'https://example.com',
      hasBeenRead: false,
    })
    expect(chrome.readingList.query).toHaveBeenCalledWith({ url: 'https://example.com' })
    expect(await handleAction('closetab')).toBe(true)
    expect(await handleAction('disable')).toBe(true)
  })

  it('requests the optional Reading List permission on first use', async () => {
    mockPermissionsContains.mockResolvedValueOnce(false)

    await handleAction('addtoreadinglist')

    expect(mockPermissionsRequest).toHaveBeenCalledWith({ permissions: ['readingList'] })
    expect(chrome.readingList.addEntry).toHaveBeenCalledOnce()
  })

  it('shows a visible error when Reading List permission is denied', async () => {
    mockPermissionsContains.mockResolvedValueOnce(false)
    mockPermissionsRequest.mockResolvedValueOnce(false)

    await handleAction('addtoreadinglist')

    expect(mockShowPageToast).toHaveBeenCalledWith('Cannot add this page: Reading List permission was denied')
    expect(chrome.readingList.addEntry).not.toHaveBeenCalled()
  })

  it('shows a visible error when the page is already in Reading List', async () => {
    mockReadingListQuery.mockResolvedValueOnce([{ url: 'https://example.com' }])

    await handleAction('addtoreadinglist')

    expect(mockShowPageToast).toHaveBeenCalledWith('Cannot add this page: it is already in Chrome Reading List')
    expect(chrome.readingList.addEntry).not.toHaveBeenCalled()
  })

  it('shows a Chrome-only message when the Reading List API is unavailable', async () => {
    const originalAddEntry = chrome.readingList.addEntry
    // @ts-ignore simulate a browser without the Reading List API
    chrome.readingList.addEntry = undefined
    try {
      await expect(handleAction('addtoreadinglist')).resolves.toBe(true)
    } finally {
      chrome.readingList.addEntry = originalAddEntry
    }

    expect(mockShowPageToast).toHaveBeenCalledWith('Add to reading list is available in Chrome only')
    expect(mockPermissionsContains).not.toHaveBeenCalled()
    expect(mockTabsQuery).not.toHaveBeenCalled()
    expect(mockReadingListQuery).not.toHaveBeenCalled()
  })

  it('shows a visible error when the active tab has no URL', async () => {
    mockTabsQuery.mockResolvedValueOnce([{ ...defaultTab, url: undefined }])

    await expect(handleAction('addtoreadinglist')).resolves.toBe(true)

    expect(mockShowPageToast).toHaveBeenCalledWith('This tab cannot be added to the reading list')
    expect(mockReadingListQuery).not.toHaveBeenCalled()
    expect(mockReadingListAddEntry).not.toHaveBeenCalled()
  })

  it('logs and shows a visible error when adding to Reading List fails', async () => {
    const error = new Error('quota exceeded')
    mockReadingListAddEntry.mockRejectedValueOnce(error)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(handleAction('addtoreadinglist')).resolves.toBe(true)
      expect(consoleError).toHaveBeenCalledWith('Could not add page to Chrome Reading List:', error)
    } finally {
      consoleError.mockRestore()
    }

    expect(mockShowPageToast).toHaveBeenCalledWith('Could not add this page to Chrome Reading List')
    expect(mockShowPageToast).not.toHaveBeenCalledWith('Added to Chrome Reading List')
  })

  describe('tab management', () => {
    it('creates a new tab', async () => {
      await handleAction('newtab')
      expect(mockTabsCreate).toHaveBeenCalledWith({})
    })

    it('closes the current tab', async () => {
      await handleAction('closetab')
      expect(mockTabsRemove).toHaveBeenCalledWith(1)
    })

    it('duplicates the current tab', async () => {
      await handleAction('clonetab')
      expect(mockTabsDuplicate).toHaveBeenCalledWith(1)
    })

    it('reopens last closed tab', async () => {
      await handleAction('reopentab')
      expect(mockSessionsGetRecentlyClosed).toHaveBeenCalledWith({ maxResults: 1 })
      expect(mockSessionsRestore).toHaveBeenCalledWith('sess1')
    })

    it('reopens last closed window when the most recent session is a window', async () => {
      mockSessionsGetRecentlyClosed.mockResolvedValueOnce([{ window: { sessionId: 'win1' } }])
      expect(await handleAction('reopentab')).toBe(true)
      expect(mockSessionsRestore).toHaveBeenCalledWith('win1')
    })

    it('shows a toast when there are no recently closed sessions', async () => {
      mockSessionsGetRecentlyClosed.mockResolvedValueOnce([])
      expect(await handleAction('reopentab')).toBe(true)
      expect(mockSessionsRestore).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No recently closed tabs to reopen')
    })

    it('shows a toast when restoring the closed session fails', async () => {
      mockSessionsGetRecentlyClosed.mockResolvedValueOnce([{ tab: { sessionId: 'tab1' } }])
      mockSessionsRestore.mockRejectedValueOnce(new Error('already restored'))
      expect(await handleAction('reopentab')).toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('Could not reopen the last closed tab')
    })

    it('closes other tabs', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 3 }, { id: 4 }])
      await handleAction('onlytab')
      expect(mockTabsRemove).toHaveBeenCalled()
    })

    it('toggles pin on current tab', async () => {
      mockTabsQuery.mockResolvedValue([defaultTab])
      await handleAction('togglepin')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { pinned: true })
    })

    it('toggles mute on current tab', async () => {
      await handleAction('togglemute')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { muted: true })
    })
  })

  describe('tab cleanup (#1178)', () => {
    type TestTab = { id: number; index: number; pinned: boolean; active: boolean; url?: string; title?: string; groupId?: number }
    const useWindowTabs = (tabs: TestTab[]) => {
      mockTabsQuery.mockImplementation(async (filter: Record<string, unknown>) =>
        tabs.filter((t) => (['pinned', 'active'] as const).every((k) => filter[k] === undefined || t[k] === filter[k])),
      )
    }
    const windowTabs: TestTab[] = [
      { id: 10, index: 0, pinned: true, active: false },
      { id: 11, index: 1, pinned: false, active: false },
      { id: 12, index: 2, pinned: false, active: false },
      { id: 13, index: 3, pinned: false, active: true },
      { id: 14, index: 4, pinned: false, active: false },
      { id: 15, index: 5, pinned: true, active: false },
    ]

    it('closelefttabs removes only unpinned tabs left of the active tab', async () => {
      useWindowTabs(windowTabs)
      await handleAction('closelefttabs')
      expect(mockTabsRemove).toHaveBeenCalledWith([11, 12])
      expect(mockTabsRemove).toHaveBeenCalledTimes(1)
    })

    it('closerighttabs removes only unpinned tabs right of the active tab', async () => {
      useWindowTabs(windowTabs)
      await handleAction('closerighttabs')
      expect(mockTabsRemove).toHaveBeenCalledWith([14])
      expect(mockTabsRemove).toHaveBeenCalledTimes(1)
    })

    it('onlytab shows a toast instead of closing when there are no other unpinned tabs', async () => {
      useWindowTabs([
        { id: 10, index: 0, pinned: true, active: false },
        { id: 11, index: 1, pinned: false, active: true },
      ])
      await handleAction('onlytab')
      expect(mockTabsRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No other tabs to close')
    })

    it('closelefttabs shows a toast instead of closing when nothing is to the left', async () => {
      useWindowTabs([
        { id: 10, index: 0, pinned: true, active: false },
        { id: 11, index: 1, pinned: false, active: true },
        { id: 12, index: 2, pinned: false, active: false },
      ])
      await handleAction('closelefttabs')
      expect(mockTabsRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No tabs to the left to close')
    })

    it('closerighttabs shows a toast instead of closing when nothing is to the right', async () => {
      useWindowTabs([
        { id: 11, index: 0, pinned: false, active: false },
        { id: 12, index: 1, pinned: false, active: true },
        { id: 15, index: 2, pinned: true, active: false },
      ])
      await handleAction('closerighttabs')
      expect(mockTabsRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No tabs to the right to close')
    })

    it('closeduplicatetabs keeps the first tab per URL and skips tabs without a URL', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: false, active: true, url: 'https://a.test' },
        { id: 2, index: 1, pinned: false, active: false },
        { id: 3, index: 2, pinned: false, active: false, url: 'https://a.test' },
        { id: 4, index: 3, pinned: false, active: false },
        { id: 5, index: 4, pinned: false, active: false, url: 'https://b.test' },
        { id: 6, index: 5, pinned: false, active: false, url: 'https://a.test' },
      ])
      await handleAction('closeduplicatetabs')
      expect(mockTabsRemove).toHaveBeenCalledWith([3, 6])
      expect(mockTabsRemove).toHaveBeenCalledTimes(1)
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Closed 2 duplicate tabs')
    })

    it('closeduplicatetabs keeps the active tab when it is a later copy', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: false, active: false, url: 'https://a.test' },
        { id: 2, index: 1, pinned: false, active: true, url: 'https://a.test' },
        { id: 3, index: 2, pinned: false, active: false, url: 'https://a.test' },
        { id: 4, index: 3, pinned: false, active: false, url: 'https://b.test' },
        { id: 5, index: 4, pinned: false, active: false, url: 'https://b.test' },
      ])
      await handleAction('closeduplicatetabs')
      expect(mockTabsRemove).toHaveBeenCalledWith([1, 3, 5])
      expect(mockTabsRemove).toHaveBeenCalledTimes(1)
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Closed 3 duplicate tabs')
    })

    it('closeduplicatetabs uses the singular toast for one duplicate', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: false, active: true, url: 'https://a.test' },
        { id: 2, index: 1, pinned: false, active: false, url: 'https://a.test' },
      ])
      await handleAction('closeduplicatetabs')
      expect(mockTabsRemove).toHaveBeenCalledWith([2])
      expect(mockTabsRemove).toHaveBeenCalledTimes(1)
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Closed 1 duplicate tab')
    })

    it('closeduplicatetabs never closes a pinned copy when the active tab is another copy', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: false, url: 'https://a.test' },
        { id: 2, index: 1, pinned: false, active: true, url: 'https://a.test' },
      ])
      await handleAction('closeduplicatetabs')
      expect(mockTabsRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ No duplicates found')
    })

    it('closeduplicatetabs keeps pinned tabs and closes their unpinned copies', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: false, url: 'https://a.test' },
        { id: 2, index: 1, pinned: true, active: false, url: 'https://a.test' },
        { id: 3, index: 2, pinned: false, active: false, url: 'https://a.test' },
        { id: 4, index: 3, pinned: false, active: true, url: 'https://b.test' },
        { id: 5, index: 4, pinned: false, active: false, url: 'https://a.test' },
      ])
      await handleAction('closeduplicatetabs')
      expect(mockTabsRemove).toHaveBeenCalledWith([3, 5])
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Closed 2 duplicate tabs')
    })

    it('closeduplicatetabs closes nothing when there are no duplicates', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: false, active: true, url: 'https://a.test' },
        { id: 2, index: 1, pinned: false, active: false, url: 'https://b.test' },
      ])
      await handleAction('closeduplicatetabs')
      expect(mockTabsRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ No duplicates found')
    })

    it('sorttabs orders unpinned tabs by title after the pinned ones', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: false, title: 'Zeta pinned' },
        { id: 2, index: 1, pinned: false, active: true, title: 'Charlie' },
        { id: 3, index: 2, pinned: false, active: false, title: 'alpha' },
        { id: 4, index: 3, pinned: false, active: false },
        { id: 5, index: 4, pinned: false, active: false, title: 'Bravo' },
      ])
      await handleAction('sorttabs')
      expect(mockTabsMove.mock.calls).toEqual([
        [4, { index: 1 }],
        [3, { index: 2 }],
        [5, { index: 3 }],
        [2, { index: 4 }],
      ])
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Sorted 4 tabs')
    })

    it('sorttabs puts an untitled tab first when it already leads the unpinned tabs', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: false, title: 'Pinned' },
        { id: 2, index: 1, pinned: false, active: false },
        { id: 3, index: 2, pinned: false, active: true, title: 'Bravo' },
        { id: 4, index: 3, pinned: false, active: false, title: 'alpha' },
      ])
      await handleAction('sorttabs')
      expect(mockTabsMove.mock.calls).toEqual([
        [2, { index: 1 }],
        [4, { index: 2 }],
        [3, { index: 3 }],
      ])
    })

    it('sorttabs sorts within each tab group run without moving tabs across groups', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: false, active: true, title: 'B', groupId: 7 },
        { id: 2, index: 1, pinned: false, active: false, title: 'A', groupId: 7 },
        { id: 3, index: 2, pinned: false, active: false, title: 'D', groupId: -1 },
        { id: 4, index: 3, pinned: false, active: false, title: 'C' },
      ])
      await handleAction('sorttabs')
      expect(mockTabsMove.mock.calls).toEqual([
        [2, { index: 0 }],
        [1, { index: 1 }],
        [4, { index: 2 }],
        [3, { index: 3 }],
      ])
    })

    it('sorttabs keeps group runs in place after pinned tabs', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: false, title: 'Pinned' },
        { id: 2, index: 1, pinned: false, active: false, title: 'Zulu' },
        { id: 3, index: 2, pinned: false, active: true, title: 'Yankee', groupId: 4 },
        { id: 4, index: 3, pinned: false, active: false, title: 'Xray', groupId: 4 },
        { id: 5, index: 4, pinned: false, active: false, title: 'Alpha' },
      ])
      await handleAction('sorttabs')
      expect(mockTabsMove.mock.calls).toEqual([
        [2, { index: 1 }],
        [4, { index: 2 }],
        [3, { index: 3 }],
        [5, { index: 4 }],
      ])
    })

    it('sorttabs uses the singular when one unpinned tab is sorted', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: false, title: 'Pinned' },
        { id: 2, index: 1, pinned: false, active: true, title: 'Only' },
      ])
      await handleAction('sorttabs')
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Sorted 1 tab')
    })

    it('sorttabs reports nothing to sort when every tab is pinned', async () => {
      useWindowTabs([
        { id: 1, index: 0, pinned: true, active: true, title: 'A' },
        { id: 2, index: 1, pinned: true, active: false, title: 'B' },
      ])
      await handleAction('sorttabs')
      expect(mockTabsMove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No tabs to sort')
    })
  })

  describe('tab navigation', () => {
    it('switches to next tab', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }, { id: 3, index: 2 }])
        .mockResolvedValueOnce([{ id: 2, index: 1 }])
      await handleAction('nexttab')
      expect(mockTabsUpdate).toHaveBeenCalled()
    })

    it('switches to previous tab', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }, { id: 3, index: 2 }])
        .mockResolvedValueOnce([{ id: 2, index: 1 }])
      await handleAction('prevtab')
      expect(mockTabsUpdate).toHaveBeenCalled()
    })

    const threeTabs = [{ id: 11, index: 0 }, { id: 12, index: 1 }, { id: 13, index: 2 }]

    function mockWindowTabs(tabs: { id: number; index: number }[], activeId = 12) {
      mockTabsQuery
        .mockResolvedValueOnce(tabs)
        .mockResolvedValueOnce(tabs.filter((t) => t.id === activeId))
    }

    it('firsttab activates the first tab in the window', async () => {
      mockWindowTabs(threeTabs)
      await handleAction('firsttab')
      expect(mockTabsUpdate).toHaveBeenCalledExactlyOnceWith(11, { active: true })
    })

    it('lasttab activates the last tab in the window', async () => {
      mockWindowTabs(threeTabs)
      await handleAction('lasttab')
      expect(mockTabsUpdate).toHaveBeenCalledExactlyOnceWith(13, { active: true })
    })

    it('nexttab does nothing when the target tab has no id', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 11, index: 0 }, { index: 1 }])
        .mockResolvedValueOnce([{ id: 11, index: 0 }])
      await handleAction('nexttab')
      expect(mockTabsUpdate).not.toHaveBeenCalled()
    })

    it('gototabbyindex activates the tab at the 1-based matchindex', async () => {
      mockTabsQuery.mockResolvedValueOnce(threeTabs)
      await handleAction('gototabbyindex', { matchindex: '2' } as any)
      expect(mockTabsUpdate).toHaveBeenCalledExactlyOnceWith(12, { active: true })
      expect(showPageToast).not.toHaveBeenCalled()
    })

    it.each([
      ['9', 'No tab 9 in this window (3 tabs)'],
      ['4', 'No tab 4 in this window (3 tabs)'],
      ['0', '"0" is not a valid tab number'],
      ['abc', '"abc" is not a valid tab number'],
      ['2.5', '"2.5" is not a valid tab number'],
    ])('gototabbyindex shows a toast for out-of-range matchindex %s', async (matchindex, message) => {
      mockTabsQuery.mockResolvedValueOnce(threeTabs)
      await handleAction('gototabbyindex', { matchindex } as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledExactlyOnceWith(message)
    })

    it.each([
      ['missing', {}],
      ['empty', { matchindex: '' }],
      ['whitespace-only', { matchindex: '   ' }],
    ])('gototabbyindex shows a toast and queries no tabs for a %s matchindex', async (_label, request) => {
      await handleAction('gototabbyindex', request as any)
      expect(mockTabsQuery).not.toHaveBeenCalled()
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledExactlyOnceWith('Set a tab number for this shortcut')
    })

    it('gototabbyindex shows a toast for index 2 in a single-tab window', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 11, index: 0 }])
      await handleAction('gototabbyindex', { matchindex: '2' } as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledExactlyOnceWith('No tab 2 in this window (1 tab)')
    })

    it('gototabbyindex does nothing when the target tab is already active', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 11, index: 0 }, { id: 12, index: 1, active: true }])
      await handleAction('gototabbyindex', { matchindex: '2' } as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(showPageToast).not.toHaveBeenCalled()
    })

    it.each([
      ['firsttab', {}],
      ['lasttab', {}],
      ['gototabbyindex', { matchindex: '1' }],
    ])('%s does nothing with a single tab', async (action, extra) => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 11, index: 0 }])
      await handleAction(action, extra as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
    })
  })

  describe('tab movement', () => {
    it('moves tab left', async () => {
      await handleAction('movetableft')
      expect(mockTabsMove).toHaveBeenCalledWith(1, { index: 1 })
      expect(mockPermissionsRequest).not.toHaveBeenCalled()
    })

    it('moves tab right', async () => {
      await handleAction('movetabright')
      expect(mockTabsMove).toHaveBeenCalledWith(1, { index: 3 })
    })

    it('moves tab to first position', async () => {
      await handleAction('movetabtofirst')
      expect(mockTabsMove).toHaveBeenCalledWith(1, { index: 0 })
    })

    it('does not move tab to first if already first', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 0 }])
      expect(await handleAction('movetabtofirst')).toBe(true)
      expect(mockTabsMove).not.toHaveBeenCalled()
    })

    it('discardtab does nothing when the active tab has no id', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, id: undefined }])
      expect(await handleAction('discardtab')).toBe(true)
      expect(mockTabsQuery).toHaveBeenCalledOnce()
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockTabsDiscard).not.toHaveBeenCalled()
    })

    it('discardtab shows a toast instead of discarding the only tab in the window', async () => {
      mockTabsQuery.mockResolvedValue([defaultTab])
      expect(await handleAction('discardtab')).toBe(true)
      expect(mockTabsDiscard).not.toHaveBeenCalled()
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith("Can't suspend the only tab in the window")
    })

    it('discardtab switches to the next tab and discards the original when there are other tabs', async () => {
      const otherTab = { ...defaultTab, id: 2, index: 3, active: false }
      mockTabsQuery.mockImplementation(async (q: { active?: boolean }) => (q.active ? [defaultTab] : [defaultTab, otherTab]))
      expect(await handleAction('discardtab')).toBe(true)
      expect(mockTabsUpdate).toHaveBeenCalledWith(2, { active: true })
      expect(mockTabsDiscard).toHaveBeenCalledWith(defaultTab.id)
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('moves tab to last position', async () => {
      await handleAction('movetabtolast')
      expect(mockTabsMove).toHaveBeenCalledWith(1, { index: -1 })
    })

    it('does not move tab left if already at position 0', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 0 }])
      await handleAction('movetableft')
      expect(mockTabsMove).not.toHaveBeenCalled()
    })

    it('joins tab group when moving left next to a grouped tab', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 3, groupId: -1 }
      const groupedTab = { id: 2, index: 1, groupId: 5 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, groupedTab, { id: 4, index: 2 }, activeTab])
      await handleAction('movetableft')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [3], groupId: 5 })
    })

    it('moves tab left without regrouping when tabGroups permission is denied', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 3, groupId: -1 }
      const groupedTab = { id: 2, index: 1, groupId: 5 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, groupedTab, { id: 4, index: 2 }, activeTab])
      mockPermissionsRequest.mockResolvedValue(false)
      await handleAction('movetableft')
      expect(mockPermissionsRequest).toHaveBeenCalledWith({ permissions: ['tabGroups'] })
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required to move tabs between groups')
    })

    it('joins tab group when moving right next to a grouped tab', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 1, groupId: -1 }
      const groupedTab = { id: 4, index: 3, groupId: 7 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, activeTab, { id: 2, index: 2 }, groupedTab])
      await handleAction('movetabright')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [3], groupId: 7 })
    })

    it('moves tab right without regrouping when tabGroups permission is denied', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 1, groupId: -1 }
      const groupedTab = { id: 4, index: 3, groupId: 7 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, activeTab, { id: 2, index: 2 }, groupedTab])
      mockPermissionsRequest.mockResolvedValue(false)
      await handleAction('movetabright')
      expect(mockPermissionsRequest).toHaveBeenCalledWith({ permissions: ['tabGroups'] })
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required to move tabs between groups')
    })

    it('leaves tab group when moving left away from group', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 2, groupId: 5 }
      const ungroupedTab = { id: 2, index: 0, groupId: -1 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([ungroupedTab, { id: 1, index: 1, groupId: 5 }, activeTab])
      await handleAction('movetableft')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 1 })
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith(3)
    })

    it('leaves tab group when moving right away from group', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 1, groupId: 5 }
      const ungroupedTab = { id: 4, index: 3, groupId: -1 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0, groupId: 5 }, activeTab, { id: 2, index: 2 }, ungroupedTab])
      await handleAction('movetabright')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith(3)
    })

    it('stays in same group when moving left within group', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 2, groupId: 5 }
      const sameGroupTab = { id: 2, index: 0, groupId: 5 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([sameGroupTab, { id: 1, index: 1, groupId: 5 }, activeTab])
      await handleAction('movetableft')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 1 })
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('stays in same group when moving right within group', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 1, groupId: 5 }
      const sameGroupTab = { id: 4, index: 3, groupId: 5 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0, groupId: 5 }, activeTab, { id: 2, index: 2, groupId: 5 }, sameGroupTab])
      await handleAction('movetabright')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('moves ungrouped tab left next to a neighbor without groupId without touching groups', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 2, groupId: -1 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }, activeTab])
      await handleAction('movetableft')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 1 })
      expect(mockPermissionsRequest).not.toHaveBeenCalled()
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('moves ungrouped tab right next to a neighbor without groupId without touching groups', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 1, groupId: -1 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, activeTab, { id: 2, index: 2 }, { id: 4, index: 3 }])
      await handleAction('movetabright')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(mockPermissionsRequest).not.toHaveBeenCalled()
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('leaves tab group when moving left next to a neighbor without groupId', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 2, groupId: 5 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1, groupId: 5 }, activeTab])
      await handleAction('movetableft')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 1 })
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith(3)
    })

    it('leaves tab group when moving right next to a neighbor without groupId', async () => {
      const activeTab = { ...defaultTab, id: 3, index: 1, groupId: 5 }
      mockTabsQuery
        .mockResolvedValueOnce([activeTab])
        .mockResolvedValueOnce([{ id: 1, index: 0, groupId: 5 }, activeTab, { id: 2, index: 2, groupId: 5 }, { id: 4, index: 3 }])
      await handleAction('movetabright')
      expect(mockTabsMove).toHaveBeenCalledWith(3, { index: 2 })
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith(3)
    })
  })

  describe('window management', () => {
    it('creates a new window', async () => {
      await handleAction('newwindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ state: 'maximized' })
    })

    it('creates a new private window', async () => {
      await handleAction('newprivatewindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ incognito: true, state: 'maximized' })
    })

    it('closes the current window', async () => {
      await handleAction('closewindow')
      expect(mockWindowsRemove).toHaveBeenCalledWith(1)
    })

    it('toggles fullscreen', async () => {
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenCalledWith(1, { state: 'fullscreen' })
    })

    it('exits fullscreen to maximized when no prior state was recorded', async () => {
      mockWindowsGetCurrent.mockResolvedValue({ id: 6, state: 'fullscreen' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenCalledWith(6, { state: 'maximized' })
    })

    it('restores maximized after a maximized window leaves fullscreen', async () => {
      mockWindowsGetCurrent.mockResolvedValue({ id: 7, state: 'maximized' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(7, { state: 'fullscreen' })
      mockWindowsGetCurrent.mockResolvedValue({ id: 7, state: 'fullscreen' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(7, { state: 'maximized' })
    })

    it('restores normal after a normal window leaves fullscreen, then forgets it', async () => {
      mockWindowsGetCurrent.mockResolvedValue({ id: 8, state: 'normal' })
      await handleAction('fullscreen')
      mockWindowsGetCurrent.mockResolvedValue({ id: 8, state: 'fullscreen' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(8, { state: 'normal' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(8, { state: 'maximized' })
    })

    it('serializes overlapping toggles so the saved state is not lost', async () => {
      let state = 'normal'
      mockWindowsGetCurrent.mockImplementation(async () => ({ id: 10, state }))
      mockWindowsUpdate.mockImplementation(async (_id: number, info: { state: string }) => {
        state = info.state
        return {}
      })
      await handleAction('fullscreen')
      expect(state).toBe('fullscreen')
      mockWindowsUpdate.mockClear()
      await Promise.all([handleAction('fullscreen'), handleAction('fullscreen')])
      expect(mockWindowsUpdate.mock.calls).toEqual([
        [10, { state: 'normal' }],
        [10, { state: 'fullscreen' }],
      ])
    })

    it('keeps the saved state when leaving fullscreen fails, so a retry restores it', async () => {
      mockWindowsGetCurrent.mockResolvedValue({ id: 11, state: 'normal' })
      await handleAction('fullscreen')
      mockWindowsGetCurrent.mockResolvedValue({ id: 11, state: 'fullscreen' })
      mockWindowsUpdate.mockRejectedValueOnce(new Error('update failed'))
      await expect(handleAction('fullscreen')).rejects.toThrow('update failed')
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(11, { state: 'normal' })
    })

    it('forgets the saved state when the window leaves fullscreen outside Shortkeys', async () => {
      const windows = (globalThis as any).browser.windows
      const boundsListeners: Array<(win: any) => void> = []
      windows.onBoundsChanged = { addListener: vi.fn((fn) => boundsListeners.push(fn)) }
      windows.onRemoved = { addListener: vi.fn() }
      windows.get = vi.fn().mockResolvedValue({ id: 12, state: 'maximized' })
      try {
        initFullscreenStateTracking()
        mockWindowsGetCurrent.mockResolvedValue({ id: 12, state: 'normal' })
        await handleAction('fullscreen')
        // User exits with F11, maximizes, then re-enters fullscreen with F11.
        boundsListeners[0]({ id: 12, state: 'maximized' })
        mockWindowsGetCurrent.mockResolvedValue({ id: 12, state: 'fullscreen' })
        await handleAction('fullscreen')
        expect(windows.get).toHaveBeenCalledWith(12)
        expect(mockWindowsUpdate).toHaveBeenLastCalledWith(12, { state: 'maximized' })
      } finally {
        delete windows.onBoundsChanged
        delete windows.onRemoved
        delete windows.get
      }
    })

    it('keeps the saved state when a bounds change happens while still fullscreen', async () => {
      const windows = (globalThis as any).browser.windows
      const boundsListeners: Array<(win: any) => void> = []
      windows.onBoundsChanged = { addListener: vi.fn((fn) => boundsListeners.push(fn)) }
      windows.get = vi.fn()
      try {
        initFullscreenStateTracking()
        mockWindowsGetCurrent.mockResolvedValue({ id: 13, state: 'normal' })
        await handleAction('fullscreen')
        boundsListeners[0]({ id: 13, state: 'fullscreen' })
        mockWindowsGetCurrent.mockResolvedValue({ id: 13, state: 'fullscreen' })
        await handleAction('fullscreen')
        expect(windows.get).not.toHaveBeenCalled()
        expect(mockWindowsUpdate).toHaveBeenLastCalledWith(13, { state: 'normal' })
      } finally {
        delete windows.onBoundsChanged
        delete windows.get
      }
    })

    it('forgets the saved state when the window closes', async () => {
      const windows = (globalThis as any).browser.windows
      const removedListeners: Array<(id: number) => void> = []
      windows.onRemoved = { addListener: vi.fn((fn) => removedListeners.push(fn)) }
      const session = { get: vi.fn().mockResolvedValue({}), set: vi.fn(), remove: vi.fn() }
      ;(globalThis as any).browser.storage = { session }
      try {
        initFullscreenStateTracking()
        mockWindowsGetCurrent.mockResolvedValue({ id: 14, state: 'normal' })
        await handleAction('fullscreen')
        removedListeners[0](14)
        mockWindowsGetCurrent.mockResolvedValue({ id: 14, state: 'fullscreen' })
        await handleAction('fullscreen')
        expect(session.remove).toHaveBeenCalledWith('preFullscreenState:14')
        expect(mockWindowsUpdate).toHaveBeenLastCalledWith(14, { state: 'maximized' })
      } finally {
        delete windows.onRemoved
        delete (globalThis as any).browser.storage
      }
    })

    it('ignores a bounds change for a window with no saved state and no session storage', async () => {
      const windows = (globalThis as any).browser.windows
      const boundsListeners: Array<(win: any) => void> = []
      windows.onBoundsChanged = { addListener: vi.fn((fn) => boundsListeners.push(fn)) }
      windows.get = vi.fn()
      try {
        initFullscreenStateTracking()
        boundsListeners[0]({ id: 15, state: 'normal' })
        // Queued after the listener's work, so it has finished once this resolves.
        mockWindowsGetCurrent.mockResolvedValue({ id: 15, state: 'fullscreen' })
        await handleAction('fullscreen')
        expect(windows.get).not.toHaveBeenCalled()
      } finally {
        delete windows.onBoundsChanged
        delete windows.get
      }
    })

    it('keeps the saved state when the window is already gone on a bounds change', async () => {
      const windows = (globalThis as any).browser.windows
      const boundsListeners: Array<(win: any) => void> = []
      windows.onBoundsChanged = { addListener: vi.fn((fn) => boundsListeners.push(fn)) }
      windows.get = vi.fn().mockRejectedValue(new Error('No window with id: 16'))
      try {
        initFullscreenStateTracking()
        mockWindowsGetCurrent.mockResolvedValue({ id: 16, state: 'normal' })
        await handleAction('fullscreen')
        expect(() => boundsListeners[0]({ id: 16, state: 'normal' })).not.toThrow()
        mockWindowsGetCurrent.mockResolvedValue({ id: 16, state: 'fullscreen' })
        await handleAction('fullscreen')
        expect(windows.get).toHaveBeenCalledWith(16)
        expect(mockWindowsUpdate).toHaveBeenLastCalledWith(16, { state: 'normal' })
      } finally {
        delete windows.onBoundsChanged
        delete windows.get
      }
    })

    it('saves nothing when entering fullscreen from a minimized window', async () => {
      mockWindowsGetCurrent.mockResolvedValue({ id: 17, state: 'minimized' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(17, { state: 'fullscreen' })
      mockWindowsGetCurrent.mockResolvedValue({ id: 17, state: 'fullscreen' })
      await handleAction('fullscreen')
      expect(mockWindowsUpdate).toHaveBeenLastCalledWith(17, { state: 'maximized' })
    })

    it('restores the prior state from session storage after a worker restart', async () => {
      const session = {
        get: vi.fn().mockResolvedValue({ 'preFullscreenState:9': 'normal' }),
        set: vi.fn(),
        remove: vi.fn(),
      }
      ;(globalThis as any).browser.storage = { session }
      try {
        mockWindowsGetCurrent.mockResolvedValue({ id: 9, state: 'fullscreen' })
        await handleAction('fullscreen')
        expect(mockWindowsUpdate).toHaveBeenLastCalledWith(9, { state: 'normal' })
        expect(session.remove).toHaveBeenCalledWith('preFullscreenState:9')
      } finally {
        delete (globalThis as any).browser.storage
      }
    })
  })

  describe('zoom', () => {
    it('zooms in', async () => {
      await handleAction('zoomin')
      expect(mockTabsGetZoom).toHaveBeenCalledWith(1)
      expect(mockTabsSetZoom).toHaveBeenCalledWith(1, 1.1)
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('zooms out', async () => {
      await handleAction('zoomout')
      expect(mockTabsSetZoom).toHaveBeenCalledWith(1, 0.9)
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('clamps zoom out to the browser minimum', async () => {
      mockTabsGetZoom.mockResolvedValueOnce(0.3)
      await handleAction('zoomout')
      expect(mockTabsSetZoom).toHaveBeenCalledWith(1, 0.25)
    })

    it('shows a toast instead of zooming out at the minimum', async () => {
      mockTabsGetZoom.mockResolvedValueOnce(0.25)
      await expect(handleAction('zoomout')).resolves.toBe(true)
      expect(mockTabsSetZoom).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Already at minimum zoom (25%)')
    })

    it('shows the Firefox minimum in the toast in Firefox', async () => {
      firefoxState.firefox = true
      try {
        mockTabsGetZoom.mockResolvedValueOnce(0.3)
        await expect(handleAction('zoomout')).resolves.toBe(true)
        expect(mockTabsSetZoom).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('Already at minimum zoom (30%)')
      } finally {
        firefoxState.firefox = false
      }
    })

    it('shows a toast instead of zooming in at the maximum', async () => {
      mockTabsGetZoom.mockResolvedValueOnce(5)
      await expect(handleAction('zoomin')).resolves.toBe(true)
      expect(mockTabsSetZoom).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Already at maximum zoom (500%)')
    })

    it('rounds away floating-point drift', async () => {
      mockTabsGetZoom.mockResolvedValueOnce(0.8)
      await handleAction('zoomout')
      expect(mockTabsSetZoom).toHaveBeenCalledWith(1, 0.7)
    })

    it('uses the Firefox minimum when given', () => {
      expect(getNextZoom(0.35, -0.1, 0.3)).toBe(0.3)
      expect(getNextZoom(0.3, -0.1, 0.3)).toBe(0.3)
    })

    it('defaults to the Firefox minimum of 0.3 in Firefox and 0.25 in Chrome', () => {
      expect(getNextZoom(0.3, -0.1)).toBe(0.25)
      firefoxState.firefox = true
      try {
        expect(getNextZoom(0.35, -0.1)).toBe(0.3)
      } finally {
        firefoxState.firefox = false
      }
    })

    it('resets zoom', async () => {
      await handleAction('zoomreset')
      expect(mockTabsSetZoom).toHaveBeenCalledWith(1, 0)
    })
  })

  describe('scrolling', () => {
    it('handles scroll actions', async () => {
      const scrollActions = [
        'top', 'bottom', 'scrollup', 'scrollupmore', 'pageup',
        'scrolldown', 'scrolldownmore', 'pagedown',
        'scrollleft', 'scrollleftmore', 'scrollright', 'scrollrightmore',
      ]
      for (const action of scrollActions) {
        vi.mocked(executeScript).mockClear()
        const result = await handleAction(action, {} as any)
        expect(result).toBe(true)
        expect(vi.mocked(executeScript).mock.calls[0][2]).toEqual({ immediate: true })
      }
    })

    it('waits for the page to load before running Page Scripts that need its content', async () => {
      vi.mocked(executeScript).mockClear()
      await handleAction('script-scroll-progress')
      expect(vi.mocked(executeScript).mock.calls[0][2]).toBeUndefined()
    })
  })

  describe('navigation', () => {
    it('clears downloads', async () => {
      await handleAction('cleardownloads')
      expect(mockBrowsingDataRemove).toHaveBeenCalledWith({ since: 0 }, { downloads: true })
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Download history cleared')
      expect(mockShowPageToast.mock.invocationCallOrder[0]).toBeGreaterThan(mockBrowsingDataRemove.mock.invocationCallOrder[0])
    })

    it('opens settings page', async () => {
      await handleAction('opensettings')
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'chrome://settings', active: true })
    })

    it('opens extensions page', async () => {
      await handleAction('openextensions')
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'chrome://extensions', active: true })
    })

    it('opens shortcuts page', async () => {
      await handleAction('openshortcuts')
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts', active: true })
    })

    describe('in Firefox', () => {
      beforeEach(() => {
        vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:153.0) Gecko/20100101 Firefox/153.0' })
      })
      afterEach(() => { vi.unstubAllGlobals() })

      it.each([
        ['opensettings', 'about:preferences'],
        ['openextensions', 'about:addons'],
        ['openshortcuts', 'about:addons'],
      ])('%s opens %s', async (action, url) => {
        await handleAction(action)
        expect(mockTabsCreate).toHaveBeenCalledWith({ url, active: true })
      })

      it.each([
        ['opensettings', "Firefox doesn't let extensions open about:preferences. Open Settings from the ☰ menu instead"],
        ['openextensions', "Firefox doesn't let extensions open about:addons. Press Ctrl+Shift+A instead"],
        ['openshortcuts', "Firefox doesn't let extensions open about:addons. Press Ctrl+Shift+A, then choose Manage Extension Shortcuts from the gear menu"],
      ])('%s shows a toast when Firefox rejects the privileged URL', async (action, message) => {
        mockTabsCreate.mockRejectedValueOnce(new Error('Illegal URL'))
        await expect(handleAction(action)).resolves.toBe(true)
        expect(showPageToast).toHaveBeenCalledWith(message)
      })

      it('uses the Mac shortcut in the toast on macOS', async () => {
        vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0; rv:153.0) Gecko/20100101 Firefox/153.0' })
        mockTabsCreate.mockRejectedValueOnce(new Error('Illegal URL'))
        await handleAction('openextensions')
        expect(showPageToast).toHaveBeenCalledWith("Firefox doesn't let extensions open about:addons. Press Cmd+Shift+A instead")
      })

      it('shows no toast when Firefox opens the page', async () => {
        await handleAction('opensettings')
        expect(showPageToast).not.toHaveBeenCalled()
      })
    })

    it('views source', async () => {
      await handleAction('viewsource')
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'view-source:https://example.com' })
      expect(showPageToast).not.toHaveBeenCalled()
    })

    it('does not nest view-source on a tab already showing source', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ ...defaultTab, url: 'view-source:https://example.com/' }])
      await handleAction('viewsource')
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledWith('Already viewing the page source')
    })

    it('does not open view-source:undefined on a tab without a URL', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ ...defaultTab, url: undefined }])
      await handleAction('viewsource')
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledWith("Can't view the source of this page")
    })

    describe('history actions use the tabs API (#1572)', () => {
      it.each([
        ['back', mockTabsGoBack],
        ['forward', mockTabsGoForward],
        ['reload', mockTabsReload],
      ] as const)('%s works without injecting a script', async (action, api) => {
        expect(await handleAction(action)).toBe(true)
        expect(api).toHaveBeenCalledTimes(1)
        expect(executeScript).not.toHaveBeenCalled()
      })

      it('reload does not bypass the cache', async () => {
        await handleAction('reload')
        expect(mockTabsReload).toHaveBeenCalledWith()
      })

      it.each([
        ['back', mockTabsGoBack],
        ['forward', mockTabsGoForward],
      ] as const)('%s is a silent no-op at the end of history', async (action, api) => {
        api.mockRejectedValueOnce(new Error('Cannot find a next page in history.'))
        await expect(handleAction(action)).resolves.toBe(true)
        expect(showPageToast).not.toHaveBeenCalled()
      })
    })

    describe('injected page functions (#1247)', () => {
      afterEach(() => { vi.unstubAllGlobals() })

      it('print injects a function that calls only window.print', async () => {
        const page = { back: vi.fn(), forward: vi.fn(), reload: vi.fn(), print: vi.fn() }
        vi.stubGlobal('window', {
          history: { back: page.back, forward: page.forward },
          location: { reload: page.reload },
          print: page.print,
        })

        await handleAction('print')

        expect(executeScript).toHaveBeenCalledTimes(1)
        const [fn] = vi.mocked(executeScript).mock.calls[0]
        ;(fn as () => void)()
        for (const [name, spy] of Object.entries(page)) {
          expect(spy).toHaveBeenCalledTimes(name === 'print' ? 1 : 0)
        }
      })
    })
  })

  describe('show latest download', () => {
    it('shows the most recent completed download that still exists on disk', async () => {
      vi.mocked(chrome.downloads.search).mockResolvedValue([{ id: 42 }, { id: 7 }] as any)
      const result = await handleAction('showlatestdownload')
      expect(chrome.downloads.search).toHaveBeenCalledWith({ orderBy: ['-startTime'], state: 'complete', exists: true })
      expect(chrome.downloads.show).toHaveBeenCalledWith(42)
      expect(result).toBe(true)
    })

    it('shows a toast when no downloaded file exists', async () => {
      vi.mocked(chrome.downloads.search).mockResolvedValue([])
      const result = await handleAction('showlatestdownload')
      expect(chrome.downloads.show).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No downloaded files to show')
      expect(result).toBe(true)
    })

    it('resolves true when downloads.show is unavailable', async () => {
      const originalShow = chrome.downloads.show
      vi.mocked(chrome.downloads.search).mockResolvedValue([{ id: 42 }] as any)
      // @ts-ignore
      chrome.downloads.show = undefined
      try {
        await expect(handleAction('showlatestdownload')).resolves.toBe(true)
      } finally {
        chrome.downloads.show = originalShow
      }
    })
  })

  describe('bookmarks', () => {
    it('togglebookmark bookmarks the active tab when it is not bookmarked', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, title: 'Example' }])
      mockBookmarksSearch.mockResolvedValue([])

      expect(await handleAction('togglebookmark')).toBe(true)

      expect(mockBookmarksSearch).toHaveBeenCalledWith({ url: 'https://example.com' })
      expect(mockBookmarksCreate).toHaveBeenCalledWith({ title: 'Example', url: 'https://example.com' })
      expect(mockBookmarksRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Bookmarked')
    })

    it('uses the selected folder when creating a bookmark, including in a macro', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, title: 'Example' }])

      await handleAction('togglebookmark', { key: 'a', action: 'togglebookmark', bookmarkFolderId: 'folder-1' })
      await handleAction('macro', { key: 'a', action: 'macro', macroSteps: [{ action: 'togglebookmark', bookmarkFolderId: 'folder-2' }] })

      expect(mockBookmarksCreate).toHaveBeenNthCalledWith(1, { title: 'Example', url: 'https://example.com', parentId: 'folder-1' })
      expect(mockBookmarksCreate).toHaveBeenNthCalledWith(2, { title: 'Example', url: 'https://example.com', parentId: 'folder-2' })
    })

    it('does not silently use the default if the selected folder is unavailable', async () => {
      mockBookmarksCreate.mockRejectedValueOnce(new Error('Folder not found'))
      await expect(handleAction('togglebookmark', { key: 'a', action: 'togglebookmark', bookmarkFolderId: 'deleted' })).rejects.toThrow('Folder not found')
      expect(mockBookmarksCreate).toHaveBeenCalledTimes(1)
    })

    it('togglebookmark removes the existing bookmark for the active tab', async () => {
      mockBookmarksSearch.mockResolvedValue([{ id: 'bm42', url: 'https://example.com' }])

      expect(await handleAction('togglebookmark', { key: 'a', action: 'togglebookmark', bookmarkFolderId: 'folder-1' })).toBe(true)

      expect(mockBookmarksRemove).toHaveBeenCalledWith('bm42')
      expect(mockBookmarksCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Bookmark removed')
    })

    it.each([undefined, '', '   '])('togglebookmark leaves bookmarks alone for URL %j (#1541)', async (url) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, title: 'Loading', url }])

      expect(await handleAction('togglebookmark')).toBe(true)

      expect(mockBookmarksSearch).not.toHaveBeenCalled()
      expect(mockBookmarksCreate).not.toHaveBeenCalled()
      expect(mockBookmarksRemove).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('This tab has no URL to bookmark')
    })

    it('togglebookmark removes every bookmark for the active tab', async () => {
      mockBookmarksSearch.mockResolvedValue([
        { id: 'bm1', url: 'https://example.com' },
        { id: 'bm2', url: 'https://example.com' },
      ])

      expect(await handleAction('togglebookmark')).toBe(true)

      expect(mockBookmarksRemove).toHaveBeenCalledTimes(2)
      expect(mockBookmarksRemove).toHaveBeenCalledWith('bm1')
      expect(mockBookmarksRemove).toHaveBeenCalledWith('bm2')
      expect(mockBookmarksCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ 2 bookmarks removed')
    })

    describe('bookmarklets on Chromium', () => {
      beforeEach(() => {
        // @ts-ignore
        globalThis.chrome.userScripts = { register: vi.fn() }
      })
      afterEach(() => {
        // @ts-ignore
        delete globalThis.chrome.userScripts
      })

      it.each([
        'javascript:document.title%20%3D%20%22Done%22',
        ' \tJaVaScRiPt:document.title = "100%"',
        'java\nscript:document.title = "Done"',
      ])('runs the bookmarklet registered under the shortcut id for %j without navigating', async (url) => {
        mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url }])

        await handleAction('openbookmark', { key: 'a', id: 'bm-shortcut', action: 'openbookmark', bookmark: 'Script' })

        expect(executeScript).toHaveBeenCalledWith(expect.any(Function), ['["bm-shortcut"]'])
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockTabsCreate).not.toHaveBeenCalled()
        expect(mockShowPageToast).not.toHaveBeenCalled()

        const [fn, args] = vi.mocked(executeScript).mock.calls[0]
        const fakeDocument = new EventTarget()
        const dispatched: Event[] = []
        fakeDocument.addEventListener('shortkeys_js_run', (e) => dispatched.push(e))
        vi.stubGlobal('document', fakeDocument)
        try {
          ;(fn as (id: string) => void)(...(args as [string]))
        } finally {
          vi.unstubAllGlobals()
        }
        expect(dispatched).toHaveLength(1)
        expect((dispatched[0] as CustomEvent).detail).toBe('["bm-shortcut"]')
      })

      it('explains why a bookmarklet cannot run when user scripts are not allowed', async () => {
        // @ts-ignore
        delete globalThis.chrome.userScripts
        mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url: 'javascript:void 0' }])

        await handleAction('openbookmark', { key: 'a', id: 'bm-shortcut', action: 'openbookmark', bookmark: 'Script' })

        expect(executeScript).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith(expect.stringContaining('Allow User Scripts'))
      })

      it('explains why a bookmarklet cannot run when reading chrome.userScripts throws', async () => {
        Object.defineProperty(globalThis.chrome, 'userScripts', {
          configurable: true,
          get() { throw new Error('User scripts are disabled') },
        })
        mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url: 'javascript:void 0' }])

        await handleAction('openbookmark', { key: 'a', id: 'bm-shortcut', action: 'openbookmark', bookmark: 'Script' })

        expect(executeScript).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith(expect.stringContaining('Allow User Scripts'))
      })

      it('asks to save the shortcut when a bookmarklet runs without a shortcut id', async () => {
        mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url: 'javascript:void 0' }])

        await handleAction('openbookmark', { key: 'a', action: 'openbookmark', bookmark: 'Script' })

        expect(executeScript).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith(expect.stringContaining('Save this shortcut'))
        expect(mockShowPageToast).not.toHaveBeenCalledWith(expect.stringContaining('Allow User Scripts'))
      })

      it('dispatches a macro bookmarklet step under its step id', async () => {
        mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url: 'javascript:void 0' }])

        await handleAction('macro', {
          key: 'a', id: 'parent', action: 'macro',
          macroSteps: [{ action: 'newtab' }, { action: 'openbookmark', bookmark: 'Script' }],
        })

        expect(executeScript).toHaveBeenCalledWith(expect.any(Function), ['["parent",1]'])
      })
    })

    describe.each([
      'openbookmark', 'openbookmarknewtab',
      'openbookmarkbackgroundtab', 'openbookmarkbackgroundtabandclose',
    ])('%s scheme checks', (action) => {
      it.each([
        ['data:text/html,<script>alert(1)</script>', 'data:'],
        [' \tDaTa:text/html,test', 'data:'],
        ['da\nta:text/html,test', 'data:'],
        ['vbscript:msgbox(1)', 'vbscript:'],
        ['Vb\tScript:msgbox(1)', 'vbscript:'],
      ])('toasts and does not navigate to or execute %j', async (url, protocol) => {
        mockBookmarksSearch.mockResolvedValue([{ title: 'Blocked', url }])

        expect(await handleAction(action, { key: 'a', action, bookmark: 'Blocked' })).toBe(true)

        expect(mockShowPageToast).toHaveBeenCalledWith(`Shortkeys can't open ${protocol} bookmarks`)
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockTabsCreate).not.toHaveBeenCalled()
        expect(executeScript).not.toHaveBeenCalled()
      })
    })

    describe.each([
      'openbookmark', 'openbookmarknewtab',
      'openbookmarkbackgroundtab', 'openbookmarkbackgroundtabandclose',
    ])('%s with no matching bookmark', (action) => {
      it.each([
        ['no results', []],
        ['a non-matching title', [{ title: 'Docs (old)', url: 'https://docs.test' }]],
        ['a folder with the title', [{ title: 'Docs' }]],
      ])('toasts and opens nothing for %s', async (_, results) => {
        mockBookmarksSearch.mockResolvedValue(results)

        expect(await handleAction(action, { key: 'a', action, bookmark: 'Docs' })).toBe(true)

        expect(mockShowPageToast).toHaveBeenCalledWith('No bookmark named "Docs"')
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockTabsCreate).not.toHaveBeenCalled()
        expect(executeScript).not.toHaveBeenCalled()
      })

      it.each([undefined, '', '  \t'])('asks to choose a bookmark without searching when the title is %j', async (bookmark) => {
        expect(await handleAction(action, { key: 'a', action, bookmark })).toBe(true)

        expect(mockBookmarksSearch).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('Choose a bookmark for this shortcut')
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockTabsCreate).not.toHaveBeenCalled()
      })
    })

    describe.each([
      'openbookmarknewtab', 'openbookmarkbackgroundtab', 'openbookmarkbackgroundtabandclose',
    ])('%s with a javascript: bookmarklet', (action) => {
      it.each([false, true])('toasts instead of opening a tab (firefox: %s)', async (firefox) => {
        firefoxState.firefox = firefox
        try {
          mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url: 'javascript:alert(1)' }])

          expect(await handleAction(action, { key: 'a', action, bookmark: 'Script' })).toBe(true)

          expect(mockShowPageToast).toHaveBeenCalledWith("Bookmarklets can't open in a new tab. Use the Open bookmark action instead")
          expect(mockTabsCreate).not.toHaveBeenCalled()
          expect(browserMock.tabs.onUpdated.addListener).not.toHaveBeenCalled()
          expect(browserMock.tabs.onRemoved.addListener).not.toHaveBeenCalled()
          expect(executeScript).not.toHaveBeenCalled()
        } finally {
          firefoxState.firefox = false
        }
      })
    })

    it('opens a bookmark in current tab', async () => {
      mockBookmarksSearch.mockResolvedValue([
        { title: 'My Bookmark', url: 'https://bookmark.com' },
      ])
      await handleAction('openbookmark', { bookmark: 'My Bookmark' } as any)
      expect(mockBookmarksSearch).toHaveBeenCalledWith({ title: 'My Bookmark' })
      expect(mockTabsUpdate).toHaveBeenCalled()
    })

    it('opens a bookmark in new tab', async () => {
      mockBookmarksSearch.mockResolvedValue([
        { title: 'Test', url: 'https://test.com' },
      ])
      await handleAction('openbookmarknewtab', { bookmark: 'Test' } as any)
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://test.com' })
    })

    it('opens a bookmark in a background tab', async () => {
      mockBookmarksSearch.mockResolvedValue([{ title: 'Docs', url: 'https://docs.test/page' }])

      expect(await handleAction('openbookmarkbackgroundtab', { key: 'a', action: 'openbookmarkbackgroundtab', bookmark: 'Docs' })).toBe(true)

      expect(mockTabsCreate).toHaveBeenCalledTimes(1)
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://docs.test/page', active: false })
    })

    describe('javascript: bookmarks in Firefox', () => {
      const request = { key: 'a', action: 'openbookmark', bookmark: 'Script' }
      beforeEach(() => {
        firefoxState.firefox = true
        mockBookmarksSearch.mockResolvedValue([{ title: 'Script', url: 'javascript:alert(1)' }])
      })
      afterEach(() => { firefoxState.firefox = false })

      it('runs the bookmarklet as a user script in the active tab, never executeScript', async () => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, id: 7 }])

        expect(await handleAction('openbookmark', request)).toBe(true)

        expect(mockTabsQuery).toHaveBeenCalledWith({ active: true, currentWindow: true })
        expect(executeFirefoxUserScript).toHaveBeenCalledWith(7, request)
        expect(executeScript).not.toHaveBeenCalled()
        expect(mockTabsUpdate).not.toHaveBeenCalled()
      })

      it('rejects when there is no active tab', async () => {
        mockTabsQuery.mockResolvedValue([])

        await expect(handleAction('openbookmark', request)).rejects.toThrow('No active tab is available for this script.')
        expect(executeFirefoxUserScript).not.toHaveBeenCalled()
        expect(executeScript).not.toHaveBeenCalled()
      })
    })

    describe('openbookmarkbackgroundtabandclose auto-close', () => {
      const request = { key: 'a', action: 'openbookmarkbackgroundtabandclose', bookmark: 'Ping' }
      const onUpdated = browserMock.tabs.onUpdated
      const onRemoved = browserMock.tabs.onRemoved

      async function openAndCaptureListener() {
        mockBookmarksSearch.mockResolvedValue([{ title: 'Ping', url: 'https://ping.example/' }])
        mockTabsCreate.mockResolvedValue({ id: 42 })
        await handleAction('openbookmarkbackgroundtabandclose', request)
        expect(onUpdated.addListener).toHaveBeenCalledTimes(1)
        expect(onRemoved.addListener).toHaveBeenCalledTimes(1)
        return onUpdated.addListener.mock.calls[0][0] as (tabId: number, info: { status?: string }) => void
      }

      it('opens the bookmark in an inactive tab and registers one listener', async () => {
        await openAndCaptureListener()
        expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://ping.example/', active: false })
        expect(mockTabsRemove).not.toHaveBeenCalled()
      })

      it('closes the created tab and unregisters itself once it completes', async () => {
        const listener = await openAndCaptureListener()
        listener(42, { status: 'complete' })
        expect(mockTabsRemove).toHaveBeenCalledWith(42)
        expect(onUpdated.removeListener).toHaveBeenCalledWith(listener)
        expect(onRemoved.removeListener).toHaveBeenCalledWith(onRemoved.addListener.mock.calls[0][0])
      })

      it('unregisters both listeners without removing the tab when it is closed before completing', async () => {
        const listener = await openAndCaptureListener()
        const removed = onRemoved.addListener.mock.calls[0][0] as (tabId: number) => void
        removed(42)
        expect(onUpdated.removeListener).toHaveBeenCalledWith(listener)
        expect(onRemoved.removeListener).toHaveBeenCalledWith(removed)
        expect(mockTabsRemove).not.toHaveBeenCalled()
      })

      it('keeps both listeners when a different tab is closed', async () => {
        await openAndCaptureListener()
        const removed = onRemoved.addListener.mock.calls[0][0] as (tabId: number) => void
        removed(7)
        expect(onUpdated.removeListener).not.toHaveBeenCalled()
        expect(onRemoved.removeListener).not.toHaveBeenCalled()
      })

      it.each([
        ['another tab completes', 7, 'complete'],
        ['the created tab is still loading', 42, 'loading'],
      ])('keeps the tab and listener when %s', async (_label, tabId, status) => {
        const listener = await openAndCaptureListener()
        listener(tabId, { status })
        expect(mockTabsRemove).not.toHaveBeenCalled()
        expect(onUpdated.removeListener).not.toHaveBeenCalled()
      })

      it('creates no tab or listener when no bookmark matches the title', async () => {
        mockBookmarksSearch.mockResolvedValue([{ title: 'Other', url: 'https://other.example/' }])
        await handleAction('openbookmarkbackgroundtabandclose', request)
        expect(mockTabsCreate).not.toHaveBeenCalled()
        expect(onUpdated.addListener).not.toHaveBeenCalled()
      })
    })
  })

  describe('go to tab', () => {
    it('jumps to tab by URL when found', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 5, windowId: 1 }])
      await handleAction('gototab', { matchurl: '*example*', openurl: 'https://example.com' } as any)
      expect(mockTabsQuery).toHaveBeenCalledWith({ url: '*example*' })
      expect(mockTabsQuery.mock.calls[0][0]).not.toHaveProperty('currentWindow')
      expect(mockTabsUpdate).toHaveBeenCalledWith(5, { active: true })
    })

    it('limits the URL query to the current window when currentWindow is set', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 6, windowId: 2 }])
      await handleAction('gototab', { matchurl: '*example*', openurl: 'https://example.com', currentWindow: true } as any)
      expect(mockTabsQuery).toHaveBeenCalledWith({ url: '*example*', currentWindow: true })
      expect(mockTabsUpdate).toHaveBeenCalledWith(6, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(2, { focused: true })
      expect(mockTabsCreate).not.toHaveBeenCalled()
    })

    it('creates new tab when URL not found', async () => {
      mockTabsQuery.mockResolvedValueOnce([])
      await handleAction('gototab', { matchurl: '*notfound*', openurl: 'https://new.com' } as any)
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://new.com' })
    })

    it('shows a toast and opens nothing when URL not found and no openurl is set', async () => {
      mockTabsQuery.mockResolvedValueOnce([])
      await expect(handleAction('gototab', { matchurl: '*notfound*' } as any)).resolves.toBe(true)
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No tab URL matches "*notfound*"')
    })

    it('treats a blank openurl as unset when URL not found', async () => {
      mockTabsQuery.mockResolvedValueOnce([])
      await handleAction('gototab', { matchurl: '*notfound*', openurl: '   ' } as any)
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No tab URL matches "*notfound*"')
    })

    it('trims whitespace around matchurl before querying', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 5, windowId: 1 }])
      await handleAction('gototab', { matchurl: ' *://mail.google.com/* ', openurl: 'https://mail.google.com' } as any)
      expect(mockTabsQuery).toHaveBeenCalledWith({ url: '*://mail.google.com/*' })
      expect(mockTabsUpdate).toHaveBeenCalledWith(5, { active: true })
    })

    it('shows a toast and opens openurl when matchurl is not a valid match pattern', async () => {
      mockTabsQuery.mockRejectedValueOnce(new Error('Invalid url pattern'))
      await expect(handleAction('gototab', { matchurl: 'mail.google.com', openurl: 'https://mail.google.com' } as any)).resolves.toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('Invalid URL pattern \u2014 use e.g. *://mail.google.com/*')
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://mail.google.com' })
      expect(mockTabsUpdate).not.toHaveBeenCalled()
    })

    it('finishes the invalid-pattern toast before opening openurl', async () => {
      const order: string[] = []
      mockTabsQuery.mockRejectedValueOnce(new Error('Invalid url pattern'))
      mockShowPageToast.mockImplementationOnce(async () => {
        await Promise.resolve()
        order.push('toast')
      })
      mockTabsCreate.mockImplementationOnce(async () => { order.push('create') })
      await handleAction('gototab', { matchurl: 'mail.google.com', openurl: 'https://mail.google.com' } as any)
      expect(order).toEqual(['toast', 'create'])
    })

    it('only shows a toast for an invalid matchurl when no openurl is set', async () => {
      mockTabsQuery.mockRejectedValueOnce(new Error('Invalid url pattern'))
      await expect(handleAction('gototab', { matchurl: 'mail.google.com' } as any)).resolves.toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('Invalid URL pattern \u2014 use e.g. *://mail.google.com/*')
      expect(mockTabsCreate).not.toHaveBeenCalled()
    })

    it('does not open a blank tab for an invalid matchurl when openurl is only spaces', async () => {
      mockTabsQuery.mockRejectedValueOnce(new Error('Invalid url pattern'))
      await expect(handleAction('gototab', { matchurl: 'mail.google.com', openurl: '   ' } as any)).resolves.toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('Invalid URL pattern \u2014 use e.g. *://mail.google.com/*')
      expect(mockTabsCreate).not.toHaveBeenCalled()
    })

    it('rethrows tab query failures that are not about the match pattern', async () => {
      mockTabsQuery.mockRejectedValueOnce(new Error('Extension context invalidated.'))
      await expect(handleAction('gototab', { matchurl: '*://mail.google.com/*', openurl: 'https://mail.google.com' } as any)).rejects.toThrow('Extension context invalidated.')
      expect(mockShowPageToast).not.toHaveBeenCalled()
      expect(mockTabsCreate).not.toHaveBeenCalled()
    })

    it('treats a non-Error invalid-pattern rejection as an invalid matchurl', async () => {
      mockTabsQuery.mockRejectedValueOnce("Invalid url pattern 'foo'")
      await expect(handleAction('gototab', { matchurl: 'foo', openurl: 'https://mail.google.com' } as any)).resolves.toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('Invalid URL pattern \u2014 use e.g. *://mail.google.com/*')
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://mail.google.com' })
    })

    it('rethrows unrelated non-Error tab query rejections', async () => {
      mockTabsQuery.mockRejectedValueOnce('Extension context invalidated.')
      await expect(handleAction('gototab', { matchurl: '*://mail.google.com/*', openurl: 'https://mail.google.com' } as any)).rejects.toBe('Extension context invalidated.')
      expect(mockShowPageToast).not.toHaveBeenCalled()
      expect(mockTabsCreate).not.toHaveBeenCalled()
    })

    it('creates new tab when no matchurl', async () => {
      await handleAction('gototab', { openurl: 'https://direct.com' } as any)
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://direct.com' })
    })

    it.each([
      ['neither field set', {}],
      ['blank matchurl and openurl', { matchurl: '  ', openurl: ' ' }],
    ])('shows a toast and opens nothing with %s', async (_label, request) => {
      await expect(handleAction('gototab', request as any)).resolves.toBe(true)
      expect(mockTabsQuery).not.toHaveBeenCalled()
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledTimes(1)
      expect(mockShowPageToast).toHaveBeenCalledWith('Set a URL to match or open for this shortcut')
    })
  })

  describe('configured URLs without a scheme (#1507)', () => {
    it.each([
      ['example.com', 'https://example.com'],
      ['  https://example.com  ', 'https://example.com'],
      ['example.com/a', 'https://example.com/a'],
      ['localhost:3000', 'https://localhost:3000'],
      ['example.com:8080/x', 'https://example.com:8080/x'],
      ['javascript:alert(1)', 'javascript:alert(1)'],
      ['https://x.com', 'https://x.com'],
      ['about:blank', 'about:blank'],
      ['chrome://settings', 'chrome://settings'],
      ['tel:15551234567', 'tel:15551234567'],
      ['javascript:1/2', 'javascript:1/2'],
      ['SMS:5551234', 'SMS:5551234'],
    ])('openurl %j opens %s', async (openurl, expected) => {
      await handleAction('openurl', { openurl } as any)
      expect(mockTabsUpdate).toHaveBeenCalledWith(undefined, { url: expected })
    })

    it.each([
      ['missing', {}],
      ['empty', { openurl: '' }],
      ['whitespace-only', { openurl: '   ' }],
    ])('openurl shows a toast and opens nothing for a %s URL', async (_label, request) => {
      await handleAction('openurl', request as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledExactlyOnceWith('Set a URL to open for this shortcut')
    })

    it('gototab with no matching tab opens openurl with https://', async () => {
      mockTabsQuery.mockResolvedValueOnce([])
      await handleAction('gototab', { matchurl: '*example*', openurl: 'example.com' } as any)
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://example.com' })
    })

    it('gototab with no matchurl opens openurl with https://', async () => {
      await handleAction('gototab', { openurl: ' example.com ' } as any)
      expect(mockTabsCreate).toHaveBeenCalledWith({ url: 'https://example.com' })
    })
  })

  describe('go to tab by title', () => {
    it('activates and focuses the first matching tab', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 7, windowId: 3 }, { id: 8, windowId: 4 }])
      await handleAction('gototabbytitle', { matchtitle: '*Inbox*' } as any)
      expect(mockTabsQuery).toHaveBeenCalledWith({ title: '*Inbox*' })
      expect(mockTabsUpdate).toHaveBeenCalledWith(7, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(3, { focused: true })
    })

    it('limits the query to the current window when currentWindow is set', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 7, windowId: 3 }])
      await handleAction('gototabbytitle', { matchtitle: '*Inbox*', currentWindow: true } as any)
      expect(mockTabsQuery).toHaveBeenCalledWith({ title: '*Inbox*', currentWindow: true })
    })

    it('shows a toast and switches nothing when no tab matches', async () => {
      mockTabsQuery.mockResolvedValueOnce([])
      await handleAction('gototabbytitle', { matchtitle: '*Missing*' } as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockWindowsUpdate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledWith('No tab title matches "*Missing*"')
    })

    it('trims surrounding whitespace from the title pattern', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 7, windowId: 3 }])
      await handleAction('gototabbytitle', { matchtitle: '  *Inbox*  ' } as any)
      expect(mockTabsQuery).toHaveBeenCalledWith({ title: '*Inbox*' })
      expect(showPageToast).not.toHaveBeenCalled()
    })

    it.each([
      ['missing', {}],
      ['empty', { matchtitle: '' }],
      ['whitespace-only', { matchtitle: '   ' }],
    ])('shows a toast and queries no tabs for a %s matchtitle', async (_label, request) => {
      await handleAction('gototabbytitle', request as any)
      expect(mockTabsQuery).not.toHaveBeenCalled()
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledExactlyOnceWith('Set a tab title to match for this shortcut')
    })
  })

  describe.each([
    ['gototab', { matchurl: '*example*', openurl: 'https://example.com' }],
    ['gototabbytitle', { matchtitle: '*Inbox*' }],
  ])('%s cycles through matching tabs (#1503)', (action, params) => {
    const a = { id: 11, windowId: 1, index: 0 }
    const b = { id: 12, windowId: 1, index: 3 }
    const c = { id: 13, windowId: 2, index: 1 }

    it('moves from the active match to the next one in window/tab order', async () => {
      mockTabsQuery.mockResolvedValueOnce([c, b, a]).mockResolvedValueOnce([b])
      await handleAction(action, params as any)
      expect(mockTabsUpdate).toHaveBeenCalledWith(13, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(2, { focused: true })
    })

    it('wraps from the last match to the first', async () => {
      mockTabsQuery.mockResolvedValueOnce([b, c, a]).mockResolvedValueOnce([c])
      await handleAction(action, params as any)
      expect(mockTabsUpdate).toHaveBeenCalledWith(11, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(1, { focused: true })
    })

    it('goes to the first match when the active tab is not a match', async () => {
      mockTabsQuery.mockResolvedValueOnce([c, b, a]).mockResolvedValueOnce([{ id: 99, windowId: 1, index: 1 }])
      await handleAction(action, params as any)
      expect(mockTabsUpdate).toHaveBeenCalledWith(11, { active: true })
    })

    it('goes to the first match when there is no active tab', async () => {
      mockTabsQuery.mockResolvedValueOnce([c, b, a]).mockResolvedValueOnce([])
      await handleAction(action, params as any)
      expect(mockTabsUpdate).toHaveBeenCalledWith(11, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(1, { focused: true })
    })

    it('changes nothing when the only match is already active', async () => {
      mockTabsQuery.mockResolvedValueOnce([a]).mockResolvedValueOnce([a])
      await handleAction(action, params as any)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockWindowsUpdate).not.toHaveBeenCalled()
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })
  })

  describe('app launch', () => {
    it('launches app by ID', async () => {
      await handleAction('openapp', { openappid: 'app123' } as any)
      expect(mockManagementLaunchApp).toHaveBeenCalledWith('app123')
    })

    it.each([undefined, '', '   '])('asks for an app ID when it is %j', async (openappid) => {
      await expect(handleAction('openapp', { openappid } as any)).resolves.toBe(true)
      expect(mockManagementLaunchApp).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Set a Chrome app ID for this shortcut')
    })

    it('trims the app ID before launching', async () => {
      await handleAction('openapp', { openappid: '  app123 ' } as any)
      expect(mockManagementLaunchApp).toHaveBeenCalledWith('app123')
    })

    it('shows a friendly message when launchApp rejects', async () => {
      mockManagementLaunchApp.mockRejectedValueOnce(new Error('Failed to find extension with id nope'))
      await expect(handleAction('openapp', { openappid: 'nope' } as any)).resolves.toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('No installed Chrome app with ID "nope"')
    })

    it('shows a Chrome-only message when launchApp is unavailable', async () => {
      const management = browser.management as any
      const originalLaunchApp = management.launchApp
      management.launchApp = undefined
      try {
        await expect(handleAction('openapp', { openappid: 'app123' } as any)).resolves.toBe(true)
      } finally {
        management.launchApp = originalLaunchApp
      }
      expect(mockShowPageToast).toHaveBeenCalledWith('Open Chrome app is available in Chrome only')
    })

    it('shows a Chrome-only message on Firefox without calling launchApp', async () => {
      firefoxState.firefox = true
      try {
        await expect(handleAction('openapp', { openappid: 'app123' } as any)).resolves.toBe(true)
      } finally {
        firefoxState.firefox = false
      }
      expect(mockManagementLaunchApp).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Open Chrome app is available in Chrome only')
    })
  })

  describe('disable (no-op)', () => {
    it('returns true without doing anything', async () => {
      const result = await handleAction('disable')
      expect(result).toBe(true)
    })
  })

  describe('new tab to the right (#615)', () => {
    it('creates tab at current index + 1', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 3 }])
      await handleAction('newtabright')
      expect(mockTabsCreate).toHaveBeenCalledWith({ index: 4 })
    })
  })

  describe('audible tab (#487)', () => {
    it('switches to first audible tab', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 7, windowId: 2, index: 0 }]) // audible query
      await handleAction('audibletab')
      expect(mockTabsUpdate).toHaveBeenCalledWith(7, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(2, { focused: true })
    })

    it('cycles from the active audible tab to the next one and wraps around (#1500)', async () => {
      const a = { id: 1, windowId: 1, index: 2 }
      const b = { id: 9, windowId: 1, index: 5 }
      mockTabsQuery.mockResolvedValueOnce([b, a]).mockResolvedValueOnce([a])
      await handleAction('audibletab')
      expect(mockTabsUpdate).toHaveBeenCalledWith(9, { active: true })

      mockTabsUpdate.mockClear()
      mockTabsQuery.mockResolvedValueOnce([a, b]).mockResolvedValueOnce([b])
      await handleAction('audibletab')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { active: true })
    })

    it('orders audible tabs by window then index (#1500)', async () => {
      const current = { id: 1, windowId: 1, index: 4 }
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 5, windowId: 2, index: 0 }, { id: 3, windowId: 1, index: 1 }])
        .mockResolvedValueOnce([current])
      await handleAction('audibletab')
      expect(mockTabsUpdate).toHaveBeenCalledWith(5, { active: true })
      expect(mockWindowsUpdate).toHaveBeenCalledWith(2, { focused: true })
    })

    it('switches to the first audible tab when there is no active tab (#1500)', async () => {
      mockTabsQuery.mockResolvedValueOnce([{ id: 8, index: 3 }, { id: 6, index: 1 }]).mockResolvedValueOnce([])
      await handleAction('audibletab')
      expect(mockTabsUpdate).toHaveBeenCalledWith(6, { active: true })
    })

    it('shows a toast when already on the only audible tab (#1500)', async () => {
      mockTabsQuery.mockResolvedValueOnce([defaultTab]).mockResolvedValueOnce([defaultTab])
      await handleAction('audibletab')
      expect(mockShowPageToast).toHaveBeenCalledWith('Already on the tab playing audio')
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockWindowsUpdate).not.toHaveBeenCalled()
    })

    it('shows toast when no audible tabs', async () => {
      mockTabsQuery.mockResolvedValueOnce([]) // no audible tabs
      await handleAction('audibletab')
      expect(mockShowPageToast).toHaveBeenCalledWith('No tabs playing audio')
      expect(mockTabsUpdate).not.toHaveBeenCalled()
    })
  })

  describe('tab groups (#786)', () => {
    it('grouptab groups all highlighted tabs', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0 }, { id: 2, index: 1 }])
      await handleAction('grouptab')
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1, 2] })
    })

    it('grouptab requests tabGroups permission when needed', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0 }, { id: 2, index: 1 }])
      await handleAction('grouptab')
      expect(mockPermissionsRequest).toHaveBeenCalledWith({ permissions: ['tabGroups'] })
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1, 2] })
    })

    it('grouptab sets group name when groupname is provided', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0 }])
      await handleAction('grouptab', { groupname: 'Research' } as any)
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1] })
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(1, { title: 'Research' })
    })

    it('grouptab leaves the group unnamed when groupname is whitespace-only', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0 }])
      await handleAction('grouptab', { groupname: '   ' } as any)
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1] })
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
    })

    it('grouptab trims a padded groupname', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0 }])
      await handleAction('grouptab', { groupname: ' Work ' } as any)
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(1, { title: 'Work' })
    })

    it('grouptab does nothing when no highlighted tabs', async () => {
      mockTabsQuery.mockResolvedValue([])
      await handleAction('grouptab')
      expect(chrome.tabs.group).not.toHaveBeenCalled()
    })

    it('grouptab skips highlighted tabs without ids', async () => {
      mockTabsQuery.mockResolvedValue([{ id: undefined, index: 0 }, { id: 2, index: 1 }, { id: 3, index: 2 }])
      await handleAction('grouptab')
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [2, 3] })
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ 2 tabs added to new group')
    })

    it('grouptab shows toast when tabGroups permission is denied', async () => {
      mockPermissionsRequest.mockResolvedValue(false)
      await handleAction('grouptab')
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required for this action')
    })

    it('grouptab returns true when chrome.tabs.group is unavailable', async () => {
      const originalGroup = chrome.tabs.group
      // @ts-ignore
      chrome.tabs.group = undefined
      const result = await handleAction('grouptab')
      expect(result).toBe(true)
      chrome.tabs.group = originalGroup
    })

    it('ungrouptab ungroups all highlighted tabs', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 3, index: 0 }, { id: 4, index: 1 }])
      await handleAction('ungrouptab')
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([3, 4])
    })

    it('ungrouptab skips highlighted tabs without ids', async () => {
      mockTabsQuery.mockResolvedValue([{ id: undefined, index: 0 }, { id: 5, index: 1 }])
      await handleAction('ungrouptab')
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([5])
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Tab removed from group')
    })

    it('ungrouptab does nothing when no highlighted tabs', async () => {
      mockTabsQuery.mockResolvedValue([])
      await handleAction('ungrouptab')
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('togglegrouptab ungroups when any tab is grouped', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 5 }, { id: 2, index: 1, groupId: -1 }])
      await handleAction('togglegrouptab')
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([1, 2])
      expect(chrome.tabs.group).not.toHaveBeenCalled()
    })

    it('togglegrouptab shows singular toast when ungrouping one tab', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 7, index: 0, groupId: 3 }])
      await handleAction('togglegrouptab')
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([7])
      expect(showPageToast).toHaveBeenCalledWith('✓ Tab ungrouped')
    })

    it('togglegrouptab groups when no tab is grouped', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: -1 }, { id: 2, index: 1, groupId: -1 }])
      await handleAction('togglegrouptab')
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1, 2] })
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('togglegrouptab sets group name when grouping', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: -1 }])
      await handleAction('togglegrouptab', { groupname: 'Work' } as any)
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1] })
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(1, { title: 'Work' })
    })

    it('togglegrouptab leaves the group unnamed when groupname is whitespace-only', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: -1 }])
      await handleAction('togglegrouptab', { groupname: '   ' } as any)
      expect(chrome.tabs.group).toHaveBeenCalledWith({ tabIds: [1] })
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
    })

    it('togglegrouptab trims a padded groupname', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: -1 }])
      await handleAction('togglegrouptab', { groupname: ' Work ' } as any)
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(1, { title: 'Work' })
    })

    it('ungrouptab shows toast when tabGroups permission is denied', async () => {
      mockPermissionsRequest.mockResolvedValue(false)
      mockTabsQuery.mockResolvedValue([{ id: 3, index: 0, groupId: 5 }])
      await handleAction('ungrouptab')
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required for this action')
    })

    it('ungrouptab returns without querying when chrome.tabs.ungroup is unavailable', async () => {
      const originalUngroup = chrome.tabs.ungroup
      // @ts-ignore
      chrome.tabs.ungroup = undefined
      try {
        const result = await handleAction('ungrouptab')
        expect(result).toBe(true)
        expect(mockTabsQuery).not.toHaveBeenCalled()
      } finally {
        chrome.tabs.ungroup = originalUngroup
      }
    })

    it('togglegrouptab shows toast when tabGroups permission is denied', async () => {
      mockPermissionsRequest.mockResolvedValue(false)
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 5 }])
      await handleAction('togglegrouptab')
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required for this action')
    })

    it.each(['group', 'ungroup'] as const)('togglegrouptab is a no-op when chrome.tabs.%s is unavailable', async (api) => {
      const original = chrome.tabs[api]
      // @ts-ignore
      chrome.tabs[api] = undefined
      try {
        mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 5 }])
        const result = await handleAction('togglegrouptab')
        expect(result).toBe(true)
        expect(mockTabsQuery).not.toHaveBeenCalled()
      } finally {
        // @ts-ignore
        chrome.tabs[api] = original
      }
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
    })

    it('togglegrouptab does nothing when no highlighted tabs', async () => {
      mockTabsQuery.mockResolvedValue([])
      await handleAction('togglegrouptab')
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('togglegrouptab does nothing when highlighted tabs have no ids', async () => {
      mockTabsQuery.mockResolvedValue([{ index: 0, groupId: 5 }, { index: 1, groupId: -1 }])
      await handleAction('togglegrouptab')
      expect(chrome.tabs.group).not.toHaveBeenCalled()
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled()
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('namegroup sets title on current tab group', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 7 }])
      await handleAction('namegroup', { groupname: 'My Group' } as any)
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(7, { title: 'My Group' })
    })

    it.each([
      [{}],
      [{ groupname: '' }],
      [{ groupname: '   ' }],
    ])('namegroup asks for a group name when it is blank (%j)', async (request) => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 7 }])
      expect(await handleAction('namegroup', request as any)).toBe(true)
      expect(mockShowPageToast).toHaveBeenCalledWith('Set a group name for this shortcut')
      expect(mockPermissionsRequest).not.toHaveBeenCalled()
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
    })

    it('namegroup trims the group name', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 7 }])
      await handleAction('namegroup', { groupname: '  Research ' } as any)
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(7, { title: 'Research' })
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Group named "Research"')
    })

    it('namegroup shows toast when tab is not in a group', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: -1 }])
      await handleAction('namegroup', { groupname: 'Test' } as any)
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab is not in a group')
    })

    it('namegroup shows toast when tabGroups permission is denied', async () => {
      mockPermissionsRequest.mockResolvedValue(false)
      await handleAction('namegroup', { groupname: 'My Group' } as any)
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required for this action')
    })

    it('namegroup does nothing when tabGroups.update is unavailable', async () => {
      const originalUpdate = chrome.tabGroups.update
      ;(chrome.tabGroups as any).update = undefined
      try {
        expect(await handleAction('namegroup', { groupname: 'My Group' } as any)).toBe(true)
      } finally {
        ;(chrome.tabGroups as any).update = originalUpdate
      }
      expect(mockTabsQuery).not.toHaveBeenCalled()
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('namegroup treats a tab without groupId as ungrouped', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0 }])
      await handleAction('namegroup', { groupname: 'Test' } as any)
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab is not in a group')
    })

    it('collapsegroup does nothing when tabGroups.update is unavailable', async () => {
      const originalUpdate = chrome.tabGroups.update
      ;(chrome.tabGroups as any).update = undefined
      try {
        expect(await handleAction('collapsegroup')).toBe(true)
      } finally {
        ;(chrome.tabGroups as any).update = originalUpdate
      }
      expect(mockTabsQuery).not.toHaveBeenCalled()
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('collapsegroup collapses current tab group', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 3 }])
      await handleAction('collapsegroup')
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(3, { collapsed: true })
    })

    it('collapsegroup shows a saved-group error when Chrome rejects the update', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 3 }])
      vi.mocked(chrome.tabGroups.update).mockRejectedValueOnce(new Error('Saved groups are not editable'))
      await handleAction('collapsegroup')
      expect(mockShowPageToast).toHaveBeenCalledWith('Chrome cannot change saved tab groups')
    })

    it('collapsegroup shows a failure toast when the group state does not change', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 3 }])
      vi.mocked(chrome.tabGroups.update).mockResolvedValueOnce({ collapsed: false } as any)
      vi.mocked(chrome.tabGroups.get).mockResolvedValueOnce({ collapsed: false } as any)
      await handleAction('collapsegroup')
      expect(mockShowPageToast).toHaveBeenCalledWith('Chrome could not collapse this tab group')
    })

    it('collapsegroup succeeds when tabGroups.get confirms the group collapsed after update', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 3 }])
      vi.mocked(chrome.tabGroups.update).mockResolvedValueOnce({ collapsed: false } as any)
      vi.mocked(chrome.tabGroups.get).mockResolvedValueOnce({ collapsed: true } as any)
      await handleAction('collapsegroup')
      expect(chrome.tabGroups.get).toHaveBeenCalledWith(3)
      expect(mockShowPageToast).toHaveBeenCalledWith('✓ Group collapsed')
    })

    it('collapsegroup shows a failure toast when update does not collapse and tabGroups.get is unavailable', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 3 }])
      vi.mocked(chrome.tabGroups.update).mockResolvedValueOnce({ collapsed: false } as any)
      const originalGet = chrome.tabGroups.get
      ;(chrome.tabGroups as any).get = undefined
      try {
        await handleAction('collapsegroup')
      } finally {
        ;(chrome.tabGroups as any).get = originalGet
      }
      expect(mockShowPageToast).toHaveBeenCalledWith('Chrome could not collapse this tab group')
      expect(mockShowPageToast).not.toHaveBeenCalledWith('✓ Group collapsed')
    })

    it('collapsegroup shows a generic failure toast when update rejects with a non-saved-group error', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: 3 }])
      vi.mocked(chrome.tabGroups.update).mockRejectedValueOnce(new Error('boom'))
      await handleAction('collapsegroup')
      expect(mockShowPageToast).toHaveBeenCalledWith('Chrome could not collapse this tab group')
      expect(mockShowPageToast).not.toHaveBeenCalledWith('Chrome cannot change saved tab groups')
    })

    it('collapsegroup shows toast when tab is not in a group', async () => {
      mockTabsQuery.mockResolvedValue([{ id: 1, index: 0, groupId: -1 }])
      await handleAction('collapsegroup')
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab is not in a group')
    })

    it('collapsegroup shows toast when tabGroups permission is denied', async () => {
      mockPermissionsRequest.mockResolvedValue(false)
      await handleAction('collapsegroup')
      expect(chrome.tabGroups.update).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab group permission is required for this action')
    })

    it('selecttableft extends selection one tab to the left', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }, { id: 3, index: 2 }]) // all tabs
        .mockResolvedValueOnce([{ id: 2, index: 1 }]) // highlighted tabs
      await handleAction('selecttableft')
      expect(chrome.tabs.highlight).toHaveBeenCalledWith({ tabs: [0, 1] })
    })

    it('selecttableft does nothing when already at leftmost position', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }]) // all tabs
        .mockResolvedValueOnce([{ id: 1, index: 0 }]) // highlighted tabs (already leftmost)
      await handleAction('selecttableft')
      expect(chrome.tabs.highlight).not.toHaveBeenCalled()
    })

    it('selecttabright extends selection one tab to the right', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }, { id: 3, index: 2 }]) // all tabs
        .mockResolvedValueOnce([{ id: 2, index: 1 }]) // highlighted tabs
      await handleAction('selecttabright')
      expect(chrome.tabs.highlight).toHaveBeenCalledWith({ tabs: [1, 2] })
    })

    it('selecttabright does nothing when already at rightmost position', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }]) // all tabs
        .mockResolvedValueOnce([{ id: 2, index: 1 }]) // highlighted tabs (already rightmost)
      await handleAction('selecttabright')
      expect(chrome.tabs.highlight).not.toHaveBeenCalled()
    })

    it('selecttableft keeps an out-of-order multi-tab selection and extends from the leftmost', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([0, 1, 2, 3, 4].map((index) => ({ id: index + 1, index })))
        .mockResolvedValueOnce([{ id: 4, index: 3 }, { id: 2, index: 1 }])
      await handleAction('selecttableft')
      expect(chrome.tabs.highlight).toHaveBeenCalledWith({ tabs: [0, 1, 3] })
    })

    it('selecttabright keeps an out-of-order multi-tab selection and extends from the rightmost', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([0, 1, 2, 3].map((index) => ({ id: index + 1, index })))
        .mockResolvedValueOnce([{ id: 3, index: 2 }, { id: 1, index: 0 }])
      await handleAction('selecttabright')
      expect(chrome.tabs.highlight).toHaveBeenCalledWith({ tabs: [0, 2, 3] })
    })

    it('selecttableft keeps the active tab focused by passing its index first (#1573)', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([0, 1, 2].map((index) => ({ id: index + 1, index })))
        .mockResolvedValueOnce([{ id: 2, index: 1, active: true }])
      await handleAction('selecttableft')
      expect(chrome.tabs.highlight).toHaveBeenCalledWith({ tabs: [1, 0] })
    })

    it('selecttabright keeps the active tab focused after the selection was extended left (#1573)', async () => {
      mockTabsQuery
        .mockResolvedValueOnce([0, 1, 2, 3, 4].map((index) => ({ id: index + 1, index })))
        .mockResolvedValueOnce([{ id: 3, index: 2 }, { id: 4, index: 3, active: true }])
      await handleAction('selecttabright')
      expect(chrome.tabs.highlight).toHaveBeenCalledWith({ tabs: [3, 2, 4] })
    })

    it.each(['selecttableft', 'selecttabright'])('%s returns true without highlighting when no tab is highlighted', async (action) => {
      mockTabsQuery
        .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }])
        .mockResolvedValueOnce([])
      expect(await handleAction(action)).toBe(true)
      expect(chrome.tabs.highlight).not.toHaveBeenCalled()
    })
  })

  describe('insert text (#495)', () => {
    it('calls executeScript with configured text', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('inserttext', { inserttext: 'hello world' } as any)
      expect(executeScript).toHaveBeenCalled()
    })

    it.each([{}, { inserttext: '' }])('shows a toast and injects nothing without inserttext config (%o)', async (request) => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockClear()
      vi.mocked(showPageToast).mockClear()
      await handleAction('inserttext', request as any)
      expect(executeScript).not.toHaveBeenCalled()
      expect(showPageToast).toHaveBeenCalledWith('Set the text to insert for this shortcut')
    })

    it('still inserts whitespace-only text', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockClear()
      vi.mocked(showPageToast).mockClear()
      await handleAction('inserttext', { inserttext: ' ' } as any)
      expect(executeScript).toHaveBeenCalledWith(expect.any(Function), [' '])
      expect(showPageToast).not.toHaveBeenCalled()
    })

    it('shows a toast when no text field is focused', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: false }] as any)
      vi.mocked(showPageToast).mockClear()
      await handleAction('inserttext', { inserttext: 'hello' } as any)
      expect(showPageToast).toHaveBeenCalledTimes(1)
      expect(showPageToast).toHaveBeenCalledWith('Click into a text field to insert text')
    })

    it('does not show a toast when text was inserted', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: true }] as any)
      vi.mocked(showPageToast).mockClear()
      await handleAction('inserttext', { inserttext: 'hello' } as any)
      expect(showPageToast).not.toHaveBeenCalled()
    })
  })

  describe('copy actions with toast', () => {
    it('copyurl trims whitespace (#630)', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: '  https://example.com  ' }])
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('copyurl')
      // copyToClipboard calls executeScript with the trimmed URL
      expect(executeScript).toHaveBeenCalled()
    })

    it('copytitleurlmarkdown formats as markdown link', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, title: 'Example', url: 'https://example.com' }])
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('copytitleurlmarkdown')
      // Verify executeScript was called (copies [title](url))
      expect(executeScript).toHaveBeenCalled()
    })

    describe('copied link text (#1487)', () => {
      async function copiedText(action: string, tab: Record<string, unknown>) {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, ...tab }])
        const { executeScript } = await import('../src/utils/execute-script')
        vi.mocked(executeScript).mockClear()
        await handleAction(action)
        return vi.mocked(executeScript).mock.calls[0][1]![0]
      }

      it('uses the URL as link text for an untitled tab', async () => {
        expect(await copiedText('copytitleurlmarkdown', { title: '', url: 'https://example.com' }))
          .toBe('[https://example.com](https://example.com)')
        expect(await copiedText('copytitleurlmarkdown', { title: undefined, url: 'https://example.com' }))
          .toBe('[https://example.com](https://example.com)')
      })

      it('escapes brackets and backslashes in the title', async () => {
        expect(await copiedText('copytitleurlmarkdown', { title: 'a [b', url: 'https://example.com' }))
          .toBe('[a \\[b](https://example.com)')
        expect(await copiedText('copytitleurlmarkdown', { title: 'x\\] y', url: 'https://example.com' }))
          .toBe('[x\\\\\\] y](https://example.com)')
      })

      it('percent-encodes spaces and parentheses in the URL', async () => {
        expect(await copiedText('copytitleurlmarkdown', { title: 'T', url: 'https://example.com/a b)(' }))
          .toBe('[T](https://example.com/a%20b%29%28)')
      })

      it('copytitleurl copies just the URL when there is no title', async () => {
        expect(await copiedText('copytitleurl', { title: undefined, url: 'https://example.com' }))
          .toBe('https://example.com')
        expect(await copiedText('copytitleurl', { title: 'Example', url: 'https://example.com' }))
          .toBe('Example - https://example.com')
      })

      it('copypagetitle copies the trimmed title (#1492)', async () => {
        expect(await copiedText('copypagetitle', { title: '  Example  ' })).toBe('Example')
      })

      it.each([undefined, '', '   '])('copypagetitle skips the clipboard for title %j (#1492)', async (title) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, title }])
        vi.mocked(executeScript).mockClear()
        mockShowPageToast.mockClear()
        expect(await handleAction('copypagetitle')).toBe(true)
        expect(executeScript).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('This tab has no title')
        expect(mockShowPageToast).not.toHaveBeenCalledWith('✓ Title copied')
      })

      it.each([undefined, '', '   '])('copyurl skips the clipboard for URL %j (#1541)', async (url) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
        vi.mocked(executeScript).mockClear()
        mockShowPageToast.mockClear()
        expect(await handleAction('copyurl')).toBe(true)
        expect(executeScript).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('This tab has no URL')
        expect(mockShowPageToast).not.toHaveBeenCalledWith('✓ URL copied')
      })

      it.each([
        ['copytitleurl', '✓ Title & URL copied'],
        ['copytitleurlmarkdown', '✓ Markdown link copied'],
      ].flatMap(([action, success]) => [undefined, '', '   '].map((url) => [action, url, success] as const)))(
        '%s skips the clipboard for URL %j (#1555)',
        async (action, url, success) => {
          mockTabsQuery.mockResolvedValue([{ ...defaultTab, title: 'Example', url }])
          vi.mocked(executeScript).mockClear()
          mockShowPageToast.mockClear()
          expect(await handleAction(action)).toBe(true)
          expect(executeScript).not.toHaveBeenCalled()
          expect(mockShowPageToast).toHaveBeenCalledWith('This tab has no URL')
          expect(mockShowPageToast).not.toHaveBeenCalledWith(success)
        },
      )
    })

    describe('injected copyToClipboard function (#1216)', () => {
      afterEach(() => { vi.unstubAllGlobals() })

      it('writes one text/plain ClipboardItem with the trimmed URL', async () => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: '  https://example.com/page  ' }])
        const write = vi.fn().mockResolvedValue(undefined)
        class FakeClipboardItem {
          constructor(public items: Record<string, Blob>) {}
        }
        vi.stubGlobal('ClipboardItem', FakeClipboardItem)
        vi.stubGlobal('navigator', { clipboard: { write } })

        await handleAction('copyurl')
        expect(executeScript).toHaveBeenCalledTimes(1)
        const [fn, args] = vi.mocked(executeScript).mock.calls[0]
        expect(args).toEqual(['https://example.com/page'])
        ;(fn as (text: string) => void)(...(args as [string]))

        expect(write).toHaveBeenCalledTimes(1)
        const [data] = write.mock.calls[0]
        expect(data).toHaveLength(1)
        expect(data[0]).toBeInstanceOf(FakeClipboardItem)
        expect(Object.keys(data[0].items)).toEqual(['text/plain'])
        const blob = data[0].items['text/plain'] as Blob
        expect(blob.type).toBe('text/plain')
        expect(await blob.text()).toBe('https://example.com/page')
      })

      it.each([
        ['resolves', vi.fn().mockResolvedValue(undefined), true],
        ['rejects', vi.fn().mockRejectedValue(new Error('Document is not focused')), false],
      ])('resolves the write result when clipboard.write %s (#1483)', async (_label, write, expected) => {
        vi.stubGlobal('ClipboardItem', class { constructor(public items: Record<string, Blob>) {} })
        vi.stubGlobal('navigator', { clipboard: { write } })

        await handleAction('copyurl')
        const [fn, args] = vi.mocked(executeScript).mock.calls[0]
        await expect((fn as (text: string) => Promise<boolean>)(...(args as [string]))).resolves.toBe(expected)
      })
    })

    const copyCases = [
      ['copyurl', '✓ URL copied'],
      ['copypagetitle', '✓ Title copied'],
      ['copytitleurl', '✓ Title & URL copied'],
      ['copytitleurlmarkdown', '✓ Markdown link copied'],
    ] as const

    describe.each(copyCases)('%s clipboard result (#1483)', (action, successToast) => {
      beforeEach(() => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, title: 'Example' }])
      })

      it('shows the success toast when the copy worked', async () => {
        vi.mocked(executeScript).mockResolvedValueOnce([{ result: true }] as any)
        expect(await handleAction(action)).toBe(true)
        expect(mockShowPageToast).toHaveBeenCalledWith(successToast)
        expect(mockShowPageToast).not.toHaveBeenCalledWith('Could not copy to clipboard')
      })

      it('shows the failure toast when the clipboard write fails', async () => {
        vi.mocked(executeScript).mockResolvedValueOnce([{ result: false }] as any)
        expect(await handleAction(action)).toBe(true)
        expect(mockShowPageToast).toHaveBeenCalledWith('Could not copy to clipboard')
        expect(mockShowPageToast).not.toHaveBeenCalledWith(successToast)
      })

      it('shows the failure toast without throwing when executeScript rejects', async () => {
        vi.mocked(executeScript).mockRejectedValueOnce(new Error('Cannot access contents of the page'))
        await expect(handleAction(action)).resolves.toBe(true)
        expect(mockShowPageToast).toHaveBeenCalledWith('Could not copy to clipboard')
        expect(mockShowPageToast).not.toHaveBeenCalledWith(successToast)
      })
    })
  })

  describe('open URL from clipboard (#1173)', () => {
    const cases = [
      {
        action: 'openclipboardurl',
        opener: mockTabsUpdate,
        expectOpened: (url: string) => expect(mockTabsUpdate).toHaveBeenCalledWith(undefined, { url }),
      },
      {
        action: 'openclipboardurlnewtab',
        opener: mockTabsCreate,
        expectOpened: (url: string) => expect(mockTabsCreate).toHaveBeenCalledWith({ url }),
      },
    ]

    for (const { action, opener, expectOpened } of cases) {
      describe(action, () => {
        it('shows a toast and opens nothing when clipboard permission is denied', async () => {
          mockPermissionsRequest.mockResolvedValueOnce(false)
          expect(await handleAction(action)).toBe(true)
          expect(mockPermissionsRequest).toHaveBeenCalledWith({ permissions: ['clipboardRead'] })
          expect(mockShowPageToast).toHaveBeenCalledWith('Clipboard permission is required for this action')
          expect(executeScript).not.toHaveBeenCalled()
          expect(opener).not.toHaveBeenCalled()
        })

        it('adds https:// to a bare domain', async () => {
          vi.mocked(executeScript).mockResolvedValueOnce([{ result: 'example.com' }] as any)
          await handleAction(action)
          expectOpened('https://example.com')
        })

        it('keeps an existing scheme and trims whitespace', async () => {
          vi.mocked(executeScript).mockResolvedValueOnce([{ result: '  http://x.test/a \n' }] as any)
          await handleAction(action)
          expectOpened('http://x.test/a')
        })

        it.each([
          ['HTTPS://example.com/a', 'HTTPS://example.com/a'],
          ['Http://example.com', 'Http://example.com'],
          ['ftp://ftp.example.com/f', 'ftp://ftp.example.com/f'],
          ['file:///home/me/a.html', 'file:///home/me/a.html'],
          ['example.com', 'https://example.com'],
          ['localhost:3000/x', 'https://localhost:3000/x'],
        ])('opens %s as %s (#1422)', async (text, expected) => {
          vi.mocked(executeScript).mockResolvedValueOnce([{ result: text }] as any)
          await handleAction(action)
          expectOpened(expected)
        })

        it.each(['javascript://%0aalert(1)', 'data://text/html,x', 'vbscript://x', 'not a url'])(
          'refuses to open %s (#1422)',
          async (text) => {
            vi.mocked(executeScript).mockResolvedValueOnce([{ result: text }] as any)
            await handleAction(action)
            expect(opener).not.toHaveBeenCalled()
            expect(mockShowPageToast).toHaveBeenCalledWith('Clipboard text is not a URL that can be opened')
          },
        )

        it.each(['mailto:bob@example.com', 'MAILTO:bob@example.com', 'tel:+15551234', 'sms:+15551234', 'about:blank'])(
          'refuses to open opaque-scheme text %s (#1608)',
          async (text) => {
            vi.mocked(executeScript).mockResolvedValueOnce([{ result: text }] as any)
            await handleAction(action)
            expect(opener).not.toHaveBeenCalled()
            expect(mockShowPageToast).toHaveBeenCalledWith('Clipboard text is not a URL that can be opened')
          },
        )

        it.each([
          ['whitespace', [{ result: '   ' }]],
          ['an empty string', [{ result: '' }]],
          ['no result', [{}]],
          ['an empty result list', []],
          ['undefined', undefined],
        ])('shows a toast and opens nothing when the clipboard read gives %s (#1499)', async (_label, results) => {
          vi.mocked(executeScript).mockResolvedValueOnce(results as any)
          expect(await handleAction(action)).toBe(true)
          expect(opener).not.toHaveBeenCalled()
          expect(mockShowPageToast).toHaveBeenCalledWith('Clipboard is empty')
        })

        it('injects a reader that resolves to the clipboard text', async () => {
          await handleAction(action)
          expect(executeScript).toHaveBeenCalledTimes(1)
          const [fn] = vi.mocked(executeScript).mock.calls[0]
          const readText = vi.fn().mockResolvedValue('example.com')
          vi.stubGlobal('navigator', { clipboard: { readText } })
          try {
            await expect((fn as () => Promise<string>)()).resolves.toBe('example.com')
            expect(readText).toHaveBeenCalledTimes(1)
          } finally {
            vi.unstubAllGlobals()
          }
        })
      })
    }
  })

  describe('maximized windows (#645)', () => {
    it('new window opens maximized', async () => {
      await handleAction('newwindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ state: 'maximized' })
    })

    it('new private window opens maximized', async () => {
      await handleAction('newprivatewindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ incognito: true, state: 'maximized' })
    })

    const otherWindowTab = { id: 2, index: 1, incognito: false }
    const useMoveWindowTabs = (active: Record<string, unknown>, others: Record<string, unknown>[]) => {
      mockTabsQuery.mockImplementation(async (q: { active?: boolean }) => (q.active ? [active] : [active, ...others]))
    }

    it('move tab to new window moves the existing tab into a maximized window', async () => {
      useMoveWindowTabs(defaultTab, [otherWindowTab])
      await handleAction('movetabtonewwindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ tabId: 1, incognito: false, state: 'maximized' })
      expect(mockTabsRemove).not.toHaveBeenCalled()
    })

    it('move tab to new window keeps a private tab in a private window', async () => {
      useMoveWindowTabs({ ...defaultTab, incognito: true }, [{ ...otherWindowTab, incognito: true }])
      await handleAction('movetabtonewwindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ tabId: 1, incognito: true, state: 'maximized' })
    })

    it('move tab to new window shows a toast instead of reopening a window with only one tab', async () => {
      useMoveWindowTabs(defaultTab, [])
      await handleAction('movetabtonewwindow')
      expect(mockWindowsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Tab is already in its own window')
    })

    it('open incognito opens maximized', async () => {
      await handleAction('openincognito')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ url: 'https://example.com', incognito: true, state: 'maximized' })
    })
  })

  describe('private windows on Firefox (#1534)', () => {
    const hint = 'Allow Shortkeys to run in private windows (about:addons → Shortkeys → Run in Private Windows) to use this action'
    beforeEach(() => { firefoxState.firefox = true })
    afterEach(() => { firefoxState.firefox = false })

    it.each(['newprivatewindow', 'openincognito'])('%s shows a hint instead of failing without private access', async (action) => {
      mockIsAllowedIncognitoAccess.mockResolvedValueOnce(false)
      await expect(handleAction(action)).resolves.toBe(true)
      expect(mockWindowsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith(hint)
    })

    it('newprivatewindow opens a maximized private window with private access', async () => {
      await handleAction('newprivatewindow')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ incognito: true, state: 'maximized' })
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    it('openincognito opens the tab URL in a maximized private window with private access', async () => {
      await handleAction('openincognito')
      expect(mockWindowsCreate).toHaveBeenCalledWith({ url: 'https://example.com', incognito: true, state: 'maximized' })
    })

    it('does not check private access on Chrome', async () => {
      firefoxState.firefox = false
      await handleAction('newprivatewindow')
      expect(mockIsAllowedIncognitoAccess).not.toHaveBeenCalled()
      expect(mockWindowsCreate).toHaveBeenCalled()
    })
  })

  describe('video controls (#632)', () => {
    it('videoplaypause calls executeScript', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('videoplaypause')
      expect(executeScript).toHaveBeenCalled()
    })

    it('videospeedup calls executeScript', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('videospeedup')
      expect(executeScript).toHaveBeenCalled()
    })

    it.each([
      ['videospeedup', 1.25, '✓ Speed 1.25×'],
      ['videospeeddown', 0.75, '✓ Speed 0.75×'],
      ['videospeedreset', 1, '✓ Speed reset to 1×'],
    ])('%s shows the resulting speed', async (action, rate, toast) => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: rate }] as any)
      vi.mocked(showPageToast).mockClear()
      await handleAction(action)
      expect(showPageToast).toHaveBeenCalledWith(toast)
    })

    it.each(['videospeedup', 'videospeeddown', 'videospeedreset'])(
      '%s says no video was found when the page has none',
      async (action) => {
        const { executeScript, showPageToast } = await import('../src/utils/execute-script')
        vi.mocked(executeScript).mockResolvedValueOnce([{ result: null }] as any)
        vi.mocked(showPageToast).mockClear()
        await handleAction(action)
        expect(showPageToast).toHaveBeenCalledWith('No video found on this page')
        expect(showPageToast).toHaveBeenCalledTimes(1)
      },
    )

    it.each(['videoplaypause', 'videomute', 'videofullscreen', 'videoskipforward', 'videoskipback'])(
      '%s says no video was found when the page has none',
      async (action) => {
        const { executeScript, showPageToast } = await import('../src/utils/execute-script')
        vi.mocked(executeScript).mockResolvedValueOnce([{ result: false }] as any)
        vi.mocked(showPageToast).mockClear()
        await handleAction(action)
        expect(showPageToast).toHaveBeenCalledWith('No video found on this page')
        expect(showPageToast).toHaveBeenCalledTimes(1)
      },
    )

    it.each(['videoplaypause', 'videomute', 'videofullscreen', 'videoskipforward', 'videoskipback'])(
      '%s shows no toast when a video is found',
      async (action) => {
        const { executeScript, showPageToast } = await import('../src/utils/execute-script')
        vi.mocked(executeScript).mockResolvedValueOnce([{ result: true }] as any)
        vi.mocked(showPageToast).mockClear()
        await handleAction(action)
        expect(showPageToast).not.toHaveBeenCalled()
      },
    )

    it('videoskipforward calls executeScript', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('videoskipforward')
      expect(executeScript).toHaveBeenCalled()
    })
  })

  describe('search providers (#658)', () => {
    it('searchyoutube opens YouTube with selection', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: 'test query' }])
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 2 }])
      await handleAction('searchyoutube')
      expect(mockTabsCreate).toHaveBeenCalledWith({
        url: 'https://www.youtube.com/results?search_query=test%20query',
        index: 3,
      })
    })

    it('searchwikipedia opens Wikipedia with selection', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: 'quantum' }])
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 2 }])
      await handleAction('searchwikipedia')
      expect(mockTabsCreate).toHaveBeenCalledWith({
        url: 'https://en.wikipedia.org/w/index.php?search=quantum',
        index: 3,
      })
    })

    it('searchgithub opens GitHub with selection', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: 'react hooks' }])
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 2 }])
      await handleAction('searchgithub')
      expect(mockTabsCreate).toHaveBeenCalledWith({
        url: 'https://github.com/search?q=react%20hooks&type=repositories',
        index: 3,
      })
    })

    it('searchgoogle opens Google with selection', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: 'test query' }])
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 2 }])
      await handleAction('searchgoogle')
      expect(mockTabsCreate).toHaveBeenCalledWith({
        url: 'https://www.google.com/search?q=test%20query',
        index: 3,
      })
    })

    it.each([
      ['searchgoogle', ''],
      ['searchgoogle', undefined],
      ['searchyoutube', ''],
      ['searchyoutube', undefined],
      ['searchwikipedia', ''],
      ['searchwikipedia', undefined],
      ['searchgithub', ''],
      ['searchgithub', undefined],
      ['searchgoogle', '  \n '],
      ['searchyoutube', '  \n '],
      ['searchwikipedia', '  \n '],
      ['searchgithub', '  \n '],
    ])('%s does not open a tab when selection is %j', async (action, selection) => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: selection }])
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 2 }])
      await handleAction(action)
      expect(mockTabsCreate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Select some text to search')
    })

    it('trims surrounding whitespace from the selection in the search URL', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: '  test query\n ' }])
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, index: 2 }])
      await handleAction('searchgoogle')
      expect(mockTabsCreate).toHaveBeenCalledWith({
        url: 'https://www.google.com/search?q=test%20query',
        index: 3,
      })
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })

    describe('injected selection reader', () => {
      let dom: JSDOM
      beforeEach(() => {
        dom = new JSDOM('<!doctype html><body><p id="t">hello selected world</p></body>')
        vi.stubGlobal('window', dom.window)
      })
      afterEach(() => { vi.unstubAllGlobals() })

      const readerFor = async (action: string) => {
        await handleAction(action)
        expect(executeScript).toHaveBeenCalledTimes(1)
        const [fn] = vi.mocked(executeScript).mock.calls[0]
        return fn as () => unknown
      }

      it.each(['searchgoogle', 'searchyoutube', 'searchwikipedia', 'searchgithub'])(
        '%s returns the selected text as a string',
        async (action) => {
          const reader = await readerFor(action)
          const text = dom.window.document.getElementById('t')!.firstChild!
          const range = dom.window.document.createRange()
          range.setStart(text, 6)
          range.setEnd(text, 14)
          dom.window.getSelection()!.addRange(range)
          const result = reader()
          expect(typeof result).toBe('string')
          expect(result).toBe('selected')
        },
      )

      it.each(['searchgoogle', 'searchyoutube', 'searchwikipedia', 'searchgithub'])(
        '%s returns text selected inside a focused textarea or input',
        async (action) => {
          const reader = await readerFor(action)
          const doc = dom.window.document
          const textarea = doc.createElement('textarea')
          textarea.value = 'hello world'
          doc.body.appendChild(textarea)
          textarea.focus()
          textarea.setSelectionRange(0, 5)
          expect(reader()).toBe('hello')

          const input = doc.createElement('input')
          input.value = 'search terms'
          doc.body.appendChild(input)
          input.focus()
          input.setSelectionRange(7, 12)
          expect(reader()).toBe('terms')
        },
      )

      it('returns an empty string when the window has no selection', async () => {
        const reader = await readerFor('searchgoogle')
        vi.spyOn(dom.window, 'getSelection').mockReturnValue(null)
        expect(reader()).toBe('')
      })

      it('returns an empty string for a focused field with only a caret', async () => {
        const reader = await readerFor('searchgoogle')
        const doc = dom.window.document
        const textarea = doc.createElement('textarea')
        textarea.value = 'hello world'
        doc.body.appendChild(textarea)
        textarea.focus()
        textarea.setSelectionRange(3, 3)
        expect(reader()).toBe('')
      })

      it('does not read a selection inside a password field', async () => {
        const reader = await readerFor('searchgoogle')
        const doc = dom.window.document
        const input = doc.createElement('input')
        input.type = 'password'
        input.value = 'secret'
        doc.body.appendChild(input)
        input.focus()
        input.setSelectionRange(0, 6)
        expect(reader()).not.toBe('secret')
      })

      it.each(['searchgoogle', 'searchyoutube', 'searchwikipedia', 'searchgithub'])(
        '%s returns an empty string with no selection',
        async (action) => {
          const reader = await readerFor(action)
          expect(reader()).toBe('')
        },
      )
    })
  })

  describe('macro (chained actions)', () => {
    it('uses each step URL rather than the parent or previous step URL (#919)', async () => {
      await handleAction('macro', {
        key: 'a', action: 'macro', openurl: 'https://parent.example',
        macroSteps: [
          { action: 'openurl', openurl: 'https://first.example' },
          { action: 'openurl', openurl: 'https://second.example' },
          { action: 'openurl' },
        ],
      })
      expect(mockTabsUpdate.mock.calls).toEqual([
        [undefined, { url: 'https://first.example' }],
        [undefined, { url: 'https://second.example' }],
      ])
    })

    it('passes each action its own parameters', async () => {
      mockBookmarksSearch.mockResolvedValue([{ title: 'Step bookmark', url: 'https://bookmark.example' }])
      await handleAction('macro', {
        key: 'a', action: 'macro', inserttext: 'parent', openappid: 'parent',
        macroSteps: [
          { action: 'openapp', openappid: 'step-app' },
          { action: 'inserttext', inserttext: 'step text' },
          { action: 'openbookmarknewtab', bookmark: 'Step bookmark' },
          { action: 'gototabbytitle', matchtitle: '*Step*', currentWindow: true },
        ],
      })
      const { executeScript } = await import('../src/utils/execute-script')
      expect(mockManagementLaunchApp).toHaveBeenCalledWith('step-app')
      expect(executeScript).toHaveBeenCalledWith(expect.any(Function), ['step text'])
      expect(mockBookmarksSearch).toHaveBeenCalledWith({ title: 'Step bookmark' })
      expect(mockTabsQuery).toHaveBeenCalledWith({ title: '*Step*', currentWindow: true })
    })

    it('forwards trigger parameters without parent identity or macro data', async () => {
      mockTabsSendMessage.mockResolvedValue(undefined)
      await handleAction('macro', {
        key: 'a', id: 'parent', action: 'macro', trigger: 'wrong',
        macroSteps: [{ action: 'trigger', trigger: 'ctrl+b' }],
      })
      expect(mockTabsSendMessage).toHaveBeenCalledWith(1, {
        key: 'a', action: 'trigger', trigger: 'ctrl+b',
      })
    })

    it('clicks the step selector before switching tabs', async () => {
      const order: string[] = []
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockImplementationOnce(async () => { order.push('click'); return [] })
      mockTabsQuery.mockResolvedValue([defaultTab, { ...defaultTab, id: 2 }])
      mockTabsUpdate.mockImplementationOnce(async () => { order.push('switch') })
      await handleAction('macro', {
        key: 'a', action: 'macro', button: '#wrong',
        macroSteps: [{ action: 'buttonnexttab', button: '#step-button' }],
      })
      expect(executeScript).toHaveBeenCalledWith(expect.any(Function), ['#step-button'])
      expect(order).toEqual(['click', 'switch'])
    })

    it('does not recursively dispatch imported macro steps', async () => {
      await handleAction('macro', {
        key: 'a', action: 'macro',
        macroSteps: [{ action: 'macro' }, { action: 'newtab' }],
      })
      expect(mockTabsCreate).toHaveBeenCalledOnce()
    })

    it('reports content step failures rather than silently skipping them', async () => {
      mockTabsSendMessage.mockRejectedValueOnce(new Error('No receiver'))
      await expect(handleAction('macro', {
        key: 'a', action: 'macro', macroSteps: [{ action: 'trigger', trigger: 'a' }],
      })).rejects.toThrow('No receiver')
    })

    it('runs a Chrome javascript step through its user script handler, then later steps', async () => {
      ;(chrome as any).userScripts = { getScripts: vi.fn().mockResolvedValue([{ id: 'shortkeys-actions' }]) }
      try {
        await handleAction('macro', {
          id: 'm', key: 'a', action: 'macro',
          macroSteps: [{ action: 'javascript', code: 'window.x = 1' }, { action: 'newtab' }],
        })
      } finally {
        delete (chrome as any).userScripts
      }
      expect(executeScript).toHaveBeenCalledWith(expect.any(Function), ['["m",0]'])
      expect(mockTabsCreate).toHaveBeenCalled()
      expect(executeFirefoxUserScript).not.toHaveBeenCalled()
    })

    it('returns true with no macroSteps', async () => {
      const result = await handleAction('macro', { key: 'a', action: 'macro' })
      expect(result).toBe(true)
    })

    it('returns true with empty macroSteps', async () => {
      const result = await handleAction('macro', { key: 'a', action: 'macro', macroSteps: [] })
      expect(result).toBe(true)
    })

    it('executes background actions sequentially', async () => {
      const callOrder: string[] = []
      mockTabsCreate.mockImplementation(async () => { callOrder.push('newtab'); return { id: 99 } })
      mockTabsQuery.mockImplementation(async () => { callOrder.push('query'); return [defaultTab] })

      await handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'newtab' },
          { action: 'closetab' },
        ],
      })

      expect(mockTabsCreate).toHaveBeenCalled()
      expect(mockTabsRemove).toHaveBeenCalled()
    })

    it('forwards content-script-only actions to the active tab', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, id: 42 }])
      mockTabsSendMessage.mockResolvedValue(undefined)

      await handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'showcheatsheet' },
          { action: 'toggledarkmode' },
        ],
      })

      expect(mockTabsSendMessage).toHaveBeenCalledTimes(2)
      expect(mockTabsSendMessage).toHaveBeenCalledWith(42, expect.objectContaining({ action: 'showcheatsheet' }))
      expect(mockTabsSendMessage).toHaveBeenCalledWith(42, expect.objectContaining({ action: 'toggledarkmode' }))
    })

    it('handles mix of background and content-script actions', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, id: 5 }])
      mockTabsSendMessage.mockResolvedValue(undefined)

      await handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'newtab' },
          { action: 'showcheatsheet' },
          { action: 'closetab' },
        ],
      })

      expect(mockTabsCreate).toHaveBeenCalled()
      expect(mockTabsSendMessage).toHaveBeenCalledWith(5, expect.objectContaining({ action: 'showcheatsheet' }))
      expect(mockTabsRemove).toHaveBeenCalled()
    })

    it('respects delay between steps', async () => {
      vi.useFakeTimers()
      const start = Date.now()

      const promise = handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'newtab', delay: 200 },
          { action: 'closetab', delay: 100 },
        ],
      })

      // Advance past both delays
      await vi.advanceTimersByTimeAsync(300)
      await promise

      expect(mockTabsCreate).toHaveBeenCalled()
      expect(mockTabsRemove).toHaveBeenCalled()

      vi.useRealTimers()
    })

    it('caps steps at MAX_MACRO_STEPS', async () => {
      const steps = Array.from({ length: 15 }, () => ({ action: 'newtab' }))

      await handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: steps,
      })

      // MAX_MACRO_STEPS is 10, so only 10 calls
      expect(mockTabsCreate).toHaveBeenCalledTimes(10)
    })

    it('gracefully handles sendMessage failure for content-script actions', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, id: 7 }])
      mockTabsSendMessage.mockRejectedValue(new Error('No receiver'))

      // Should not throw
      const result = await handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'javascript' },
          { action: 'newtab' },
        ],
      })

      expect(result).toBe(true)
      expect(mockTabsCreate).toHaveBeenCalled()
    })

    it('shows a toast for a Chrome JS macro step when user scripts are unavailable, then runs later steps', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockClear()
      mockShowPageToast.mockClear()

      await handleAction('macro', {
        id: 'm',
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'javascript', code: 'console.log("hello")' },
          { action: 'newtab' },
        ],
      })

      expect(executeScript).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith(expect.stringContaining('Allow User Scripts'))
      expect(mockTabsCreate).toHaveBeenCalled()
    })

    it('shows a toast for a Chrome JS macro step when userScripts.getScripts rejects, then runs later steps', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockClear()
      mockShowPageToast.mockClear()
      mockTabsCreate.mockClear()
      const getScripts = vi.fn().mockRejectedValue(new Error('User scripts are disabled'))
      ;(chrome as any).userScripts = { getScripts }

      try {
        await handleAction('macro', {
          id: 'm',
          key: 'a',
          action: 'macro',
          macroSteps: [
            { action: 'javascript', code: 'console.log("hello")' },
            { action: 'newtab' },
          ],
        })
      } finally {
        delete (chrome as any).userScripts
      }

      expect(getScripts).toHaveBeenCalled()
      expect(executeScript).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith(expect.stringContaining('Allow User Scripts'))
      expect(mockTabsCreate).toHaveBeenCalled()
    })

    it('skips JS macro step with no code', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockClear()

      await handleAction('macro', {
        key: 'a',
        action: 'macro',
        macroSteps: [
          { action: 'javascript' },
        ],
      })

      expect(executeScript).not.toHaveBeenCalled()
    })
  })

  describe('URL increment/decrement (#754)', () => {
    it('urlinc increments the last number in URL', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/page/3' }])
      await handleAction('urlinc')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/page/4' })
    })

    it('urlinc preserves leading zeros', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/img007.jpg' }])
      await handleAction('urlinc')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/img008.jpg' })
    })

    it('urldec decrements the last number in URL', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/page/5' }])
      await handleAction('urldec')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/page/4' })
    })

    it.each(['https://example.com/page/0', 'https://example.com/page/000'])('urldec stays put with a toast at zero (%s)', async (url) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
      await handleAction('urldec')
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Already at 0')
    })

    it('urldec keeps zero padding', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/page/010' }])
      await handleAction('urldec')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/page/009' })
    })

    it('urlinc increments numbers beyond MAX_SAFE_INTEGER exactly', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://x.com/user/status/1734567890123456789' }])
      await handleAction('urlinc')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://x.com/user/status/1734567890123456790' })
    })

    it('urldec decrements numbers beyond MAX_SAFE_INTEGER exactly', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://x.com/user/status/1734567890123456789' }])
      await handleAction('urldec')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://x.com/user/status/1734567890123456788' })
    })

    it('urlinc shows toast when no number in URL', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/' }])
      await handleAction('urlinc')
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No number found in URL')
    })

    it.each([
      ['urlinc', 'http://localhost:3000/about'],
      ['urldec', 'http://localhost:3000/about'],
      ['urlinc', 'https://www.w3.org/TR/'],
      ['urldec', 'https://www.w3.org/TR/'],
      ['urlinc', 'https://web2.example.com/'],
      ['urlinc', 'https://user1:pass2@example.com/'],
    ])('%s never changes the host or port (%s)', async (action, url) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
      await handleAction(action)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No number found in URL')
    })

    it.each([
      ['urlinc', 'https://a.com:8080/page/5', 'https://a.com:8080/page/6'],
      ['urldec', 'https://a.com:8080/page/5', 'https://a.com:8080/page/4'],
      ['urlinc', 'https://web2.example.com/list?p=9#top', 'https://web2.example.com/list?p=10#top'],
      ['urlinc', 'http://localhost:3000/#/item/41', 'http://localhost:3000/#/item/42'],
    ])('%s changes only the number after the origin (%s)', async (action, url, expected) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
      await handleAction(action)
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: expected })
    })

    it.each([
      ['urlinc', 'https://example.com/page/3?q=hello%20world', 'https://example.com/page/4?q=hello%20world'],
      ['urldec', 'https://example.com/page/3?q=hello%20world', 'https://example.com/page/2?q=hello%20world'],
      ['urlinc', 'https://example.com/files/7/a%2Fb', 'https://example.com/files/8/a%2Fb'],
      ['urldec', 'https://example.com/files/7/a%2Fb', 'https://example.com/files/6/a%2Fb'],
      ['urlinc', 'https://example.com/q?s=100%25', 'https://example.com/q?s=101%25'],
      ['urlinc', 'https://example.com/a%205', 'https://example.com/a%206'],
    ])('%s skips digits inside percent-escapes (%s)', async (action, url, expected) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
      await handleAction(action)
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: expected })
    })

    it.each(['urlinc', 'urldec'])('%s shows toast when the only digits are in percent-escapes', async (action) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/search?q=caf%C3%A9' }])
      await handleAction(action)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('No number found in URL')
    })

    it.each([
      ['urlinc', 'example.com/page/5', 'example.com/page/6'],
      ['urldec', 'example.com/page/5', 'example.com/page/4'],
    ])('%s changes the last number in a URL without a scheme (%s)', async (action, url, expected) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
      await handleAction(action)
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: expected })
    })

    it.each(['urlup', 'urlroot', 'urlinc', 'urldec'])('%s does nothing when the tab has no URL', async (action) => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: undefined }])
      await expect(handleAction(action)).resolves.toBe(true)
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).not.toHaveBeenCalled()
    })
  })

  describe('prev/next page navigation (#754)', () => {
    it('nextpage calls executeScript', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('nextpage')
      expect(executeScript).toHaveBeenCalled()
    })

    it('nextpage shows toast when no link found', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: false }] as any)
      await handleAction('nextpage')
      expect(showPageToast).toHaveBeenCalledWith('No next page link found')
    })

    it('nextpage does not show toast when link is found', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: true }] as any)
      vi.mocked(showPageToast).mockClear()
      await handleAction('nextpage')
      expect(showPageToast).not.toHaveBeenCalled()
    })

    it('prevpage calls executeScript', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('prevpage')
      expect(executeScript).toHaveBeenCalled()
    })

    it('prevpage shows toast when no link found', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: false }] as any)
      await handleAction('prevpage')
      expect(showPageToast).toHaveBeenCalledWith('No previous page link found')
    })

    it('prevpage does not show toast when link is found', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: true }] as any)
      vi.mocked(showPageToast).mockClear()
      await handleAction('prevpage')
      expect(showPageToast).not.toHaveBeenCalled()
    })
  })

  describe('focus input (#754)', () => {
    it('calls executeScript to focus input', async () => {
      const { executeScript } = await import('../src/utils/execute-script')
      await handleAction('focusinput')
      expect(executeScript).toHaveBeenCalled()
    })

    it('shows toast when no input found on page', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: false }] as any)
      await handleAction('focusinput')
      expect(showPageToast).toHaveBeenCalledWith('No text input found on page')
    })

    it('does not show toast when input is found', async () => {
      const { executeScript, showPageToast } = await import('../src/utils/execute-script')
      vi.mocked(executeScript).mockResolvedValueOnce([{ result: true }] as any)
      vi.mocked(showPageToast).mockClear()
      await handleAction('focusinput')
      expect(showPageToast).not.toHaveBeenCalled()
    })
  })
  
  describe('coverage of all registered actions', () => {
    const allActions = getAllActionValues()
    // Dispatch to other modules; covered in 'screenshot and last used tab dispatch'
    const specialActions = ['lastusedtab', 'capturescreenshot', 'capturefullsizescreenshot', 'forcecapturefullsizescreenshot']

    // These actions are handled in the content script, not the background action handlers
    const contentScriptActions = ['javascript', 'trigger', 'buttonnexttab', 'showcheatsheet', 'toggledarkmode', 'editurl', 'linkhints', 'linkhintsnew']

    for (const action of allActions) {
      if (specialActions.includes(action) || contentScriptActions.includes(action)) continue

      it(`handles action: ${action}`, async () => {
        const result = await handleAction(action, { action } as any)
        expect(result).toBe(true)
      })
    }
  })

  describe('manifest commands', () => {
    // background.ts runs handleAction(command.split('-')[1]) for every command in wxt.config.ts
    for (const { command, action } of getManifestCommandActions()) {
      it(`handles command: ${command}`, async () => {
        expect(await handleAction(action, { action } as any), `No handler for action "${action}" (command ${command})`).toBe(true)
      })
    }
  })

  describe('content-script action forwarding without an active tab', () => {
    it.each([
      ['no tab', []],
      ['a tab without an id', [{}]],
    ])('rejects showcheatsheet when tabs.query returns %s', async (_label, tabs) => {
      mockTabsQuery.mockResolvedValueOnce(tabs)
      await expect(handleAction('showcheatsheet', { key: 'a', action: 'showcheatsheet' }))
        .rejects.toThrow('No active tab is available for this action.')
      expect(mockTabsSendMessage).not.toHaveBeenCalled()
    })
  })

  describe('injected page functions run against a real DOM', () => {
    let dom: JSDOM

    beforeEach(() => {
      dom = new JSDOM('<!doctype html><body></body>')
      vi.stubGlobal('document', dom.window.document)
      vi.mocked(executeScript).mockImplementation(async (fn: any, args?: any[]) => {
        fn(...(args ?? []))
        return [{ result: null }] as any
      })
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.mocked(executeScript).mockReset()
      vi.mocked(executeScript).mockResolvedValue([{ result: null }] as any)
      dom.window.close()
    })

    const twoTabs = () => mockTabsQuery
      .mockResolvedValueOnce([{ id: 1, index: 0 }, { id: 2, index: 1 }])
      .mockResolvedValueOnce([{ id: 1, index: 0 }])

    it('buttonnexttab clicks the matching button and selects the next tab', async () => {
      dom.window.document.body.innerHTML = '<button id="next">Next</button>'
      const onClick = vi.fn()
      dom.window.document.getElementById('next')!.addEventListener('click', onClick)
      twoTabs()

      expect(await handleAction('buttonnexttab', { key: 'a', action: 'buttonnexttab', button: '#next' })).toBe(true)

      expect(onClick).toHaveBeenCalledOnce()
      expect(mockTabsUpdate).toHaveBeenCalledWith(2, { active: true })
    })

    it('buttonnexttab with an unmatched selector does not throw and still selects the next tab', async () => {
      twoTabs()

      expect(await handleAction('buttonnexttab', { key: 'a', action: 'buttonnexttab', button: '#missing' })).toBe(true)

      expect(executeScript).toHaveBeenCalledWith(expect.any(Function), ['#missing'])
      expect(mockTabsUpdate).toHaveBeenCalledWith(2, { active: true })
    })

    it('buttonnexttab without a selector skips the click and still selects the next tab', async () => {
      twoTabs()

      expect(await handleAction('buttonnexttab', { key: 'a', action: 'buttonnexttab' })).toBe(true)

      expect(executeScript).not.toHaveBeenCalled()
      expect(mockTabsUpdate).toHaveBeenCalledWith(2, { active: true })
    })

    it('runs a Chrome macro javascript step through the MAIN-world user script', async () => {
      const getScripts = vi.fn().mockResolvedValue([{ id: 'shortkeys-actions' }])
      ;(chrome as any).userScripts = { getScripts }
      vi.stubGlobal('CustomEvent', dom.window.CustomEvent)
      const ran: string[] = []
      dom.window.document.addEventListener('shortkeys_js_run', (e: any) => ran.push(e.detail))
      try {
        await handleAction('macro', {
          id: 'm', key: 'a', action: 'macro',
          macroSteps: [{ action: 'javascript', code: "document.body.dataset.ran = '1'" }],
        })
      } finally {
        delete (chrome as any).userScripts
      }

      expect(getScripts).toHaveBeenCalledWith({ ids: ['shortkeys-actions'] })
      expect(ran).toEqual(['["m",0]'])
      expect(dom.window.document.body.dataset.ran).toBeUndefined()
      expect(executeFirefoxUserScript).not.toHaveBeenCalled()
    })
  })

  describe('screenshot and last used tab dispatch', () => {
    it.each([
      ['capturescreenshot', []],
      ['capturefullsizescreenshot', [{ fullsize: true }]],
      ['forcecapturefullsizescreenshot', [{ fullsize: true, force: true }]],
    ])('%s calls captureScreenshot with the right options', async (action, args) => {
      vi.mocked(captureScreenshot).mockClear()
      expect(await handleAction(action)).toBe(true)
      expect(captureScreenshot).toHaveBeenCalledTimes(1)
      expect(vi.mocked(captureScreenshot).mock.calls[0]).toEqual(args)
    })

    it('lastusedtab switches to the last used tab', async () => {
      vi.mocked(switchToLastUsedTab).mockClear()
      expect(await handleAction('lastusedtab')).toBe(true)
      expect(switchToLastUsedTab).toHaveBeenCalledTimes(1)
    })
  })

  describe('URL hierarchy navigation (#754)', () => {
    it('urlup navigates to parent path', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/foo/bar/baz' }])
      await handleAction('urlup')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/foo/bar' })
    })

    it('urlup strips query and hash', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/foo/bar?q=1#section' }])
      await handleAction('urlup')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/foo' })
    })

    it('urlup navigates from a single-segment path to the site root', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/foo' }])
      await handleAction('urlup')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/' })
    })

    it('urlup navigates from a single-segment path with trailing slash to the site root', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/foo/' }])
      await handleAction('urlup')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/' })
    })

    it('urlup shows a toast and does not navigate at root (#1450)', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/' }])
      await handleAction('urlup')
      expect(mockTabsUpdate).not.toHaveBeenCalled()
      expect(mockShowPageToast).toHaveBeenCalledWith('Already at the top level')
    })

    it.each(['https://example.com/?q=1#x', 'https://example.com/?q=1', 'https://example.com/#x'])(
      'urlup strips the query and hash at root: %s (#1450)',
      async (pageUrl) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: pageUrl }])
        await handleAction('urlup')
        expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com/' })
        expect(mockShowPageToast).not.toHaveBeenCalled()
      },
    )

    it.each(['about:blank', 'about:config', 'data:text/plain,a/b'])(
      'urlup does not reload opaque-path URL %s (#1446)',
      async (pageUrl) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: pageUrl }])
        await handleAction('urlup')
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('Already at the top level')
      },
    )

    it('urlroot navigates to origin', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'https://example.com/foo/bar?q=1' }])
      await handleAction('urlroot')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com' })
    })

    it('urlroot goes to file:/// on file URLs (#1443)', async () => {
      mockTabsQuery.mockResolvedValue([{ ...defaultTab, url: 'file:///home/me/a.html' }])
      await handleAction('urlroot')
      expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'file:///' })
    })

    it.each(['chrome://settings/privacy', 'about:blank', 'data:text/html,hi'])(
      'urlroot shows a toast instead of navigating to "null" on %s (#1443)',
      async (url) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
        await handleAction('urlroot')
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('No root URL for this page')
      },
    )

    it.each(['https://example.com/', 'file:///'])(
      'urlroot shows a toast instead of reloading when already at the root on %s (#1556)',
      async (url) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
        await handleAction('urlroot')
        expect(mockTabsUpdate).not.toHaveBeenCalled()
        expect(mockShowPageToast).toHaveBeenCalledWith('Already at the root')
      },
    )

    it.each(['https://example.com/?q=1', 'https://example.com/#x'])(
      'urlroot still navigates to the origin from %s (#1556)',
      async (url) => {
        mockTabsQuery.mockResolvedValue([{ ...defaultTab, url }])
        await handleAction('urlroot')
        expect(mockTabsUpdate).toHaveBeenCalledWith(1, { url: 'https://example.com' })
      },
    )
  })
})

describe('Firefox javascript execution', () => {
  beforeEach(() => { firefoxState.firefox = true })
  afterEach(() => { firefoxState.firefox = false })

  it('runs javascript actions through the installed user script, never executeScript', async () => {
    const request = { key: 'a', action: 'javascript', code: 'alert(1)' }
    await expect(handleAction('javascript', request)).resolves.toBe(true)
    expect(executeFirefoxUserScript).toHaveBeenCalledWith(defaultTab.id, request)
    expect(executeScript).not.toHaveBeenCalled()
    expect(mockTabsSendMessage).not.toHaveBeenCalled()
  })

  it('rejects javascript actions when there is no active tab', async () => {
    mockTabsQuery.mockResolvedValueOnce([])
    await expect(handleAction('javascript', { key: 'a', action: 'javascript', code: 'alert(1)' }))
      .rejects.toThrow('No active tab is available for this script.')
    expect(executeFirefoxUserScript).not.toHaveBeenCalled()
  })

  it('runs a javascript macro step through the user script with its step index', async () => {
    const request = {
      key: 'a', action: 'macro',
      macroSteps: [{ action: 'newtab' }, { action: 'javascript', code: 'alert(1)' }],
    }
    await handleAction('macro', request)
    expect(executeFirefoxUserScript).toHaveBeenCalledWith(defaultTab.id, request, 1)
    expect(executeScript).not.toHaveBeenCalled()
  })

  it('rejects a javascript macro step when there is no active tab', async () => {
    mockTabsQuery.mockResolvedValueOnce([])
    await expect(handleAction('macro', {
      key: 'a', action: 'macro', macroSteps: [{ action: 'javascript', code: 'alert(1)' }],
    })).rejects.toThrow('No active tab is available for this script.')
    expect(executeFirefoxUserScript).not.toHaveBeenCalled()
  })

  it('opens a regular URL bookmark macro step through the normal openbookmark handler', async () => {
    const { getFirefoxScriptCode: actualGetFirefoxScriptCode } =
      await vi.importActual<typeof import('../src/utils/firefox-user-scripts')>('../src/utils/firefox-user-scripts')
    vi.mocked(getFirefoxScriptCode).mockImplementationOnce(actualGetFirefoxScriptCode)
    mockBookmarksSearch.mockResolvedValue([{ title: 'Docs', url: 'https://docs.test/page' }])
    const step = { action: 'openbookmark', bookmark: 'Docs' }

    await expect(handleAction('macro', { key: 'a', action: 'macro', macroSteps: [step] })).resolves.toBe(true)

    expect(getFirefoxScriptCode).toHaveBeenCalledWith('openbookmark', step)
    await expect(vi.mocked(getFirefoxScriptCode).mock.results[0].value).resolves.toBe('')
    expect(mockTabsUpdate).toHaveBeenCalledWith(undefined, { url: 'https://docs.test/page' })
    expect(executeFirefoxUserScript).not.toHaveBeenCalled()
    expect(executeScript).not.toHaveBeenCalled()
  })
})
