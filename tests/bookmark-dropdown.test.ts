import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
}))

// Mock chrome.bookmarks.getTree to return test bookmarks
const mockGetTree = vi.fn()
const mockTabsQuery = vi.fn().mockResolvedValue([])

const originalChrome = globalThis.chrome
const originalBrowser = globalThis.browser

// @ts-ignore
globalThis.chrome = {
  ...(originalChrome ?? {}),
  bookmarks: { ...(originalChrome?.bookmarks ?? {}), getTree: mockGetTree },
  tabs: { ...(originalChrome?.tabs ?? {}), query: mockTabsQuery },
}

// @ts-ignore
globalThis.browser = {
  ...(originalBrowser ?? {}),
  runtime: { ...(originalBrowser?.runtime ?? {}), sendMessage: vi.fn() },
}

afterAll(() => {
  globalThis.chrome = originalChrome
  globalThis.browser = originalBrowser
})

import { useJsTools } from '../src/composables/useJsTools'

const MOCK_BOOKMARK_TREE = [{
  id: '0',
  title: '',
  children: [
    { id: 'b1', parentId: '0', title: 'GitHub', url: 'https://github.com' },
    { id: 'f1', parentId: '0', title: 'Work', children: [
      { id: 'b2', parentId: 'f1', title: 'Jira', url: 'https://jira.example.com' },
      { id: 'f2', parentId: 'f1', title: 'Subfolder', children: [
        { id: 'b3', parentId: 'f2', title: 'Deep Link', url: 'https://deep.example.com' },
      ]},
    ]},
    { id: 'f3', parentId: '0', title: 'Empty Folder', children: [] },
    { id: 'managed', parentId: '0', title: 'Managed', unmodifiable: 'managed', children: [
      { id: 'managed-child', parentId: 'managed', title: 'Read only', children: [] },
    ] },
  ],
}]

describe('bookmark dropdown (#816)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset shared bookmark state between tests
    const { bookmarks, bookmarkFolders } = useJsTools()
    bookmarks.value = []
    bookmarkFolders.value = []
  })

  it('loadBookmarks populates the shared bookmarks list', async () => {
    mockGetTree.mockResolvedValue(MOCK_BOOKMARK_TREE)
    const { loadBookmarks, bookmarks } = useJsTools()
    await loadBookmarks()

    expect(bookmarks.value).toHaveLength(3)
    expect(bookmarks.value.map(b => b.title)).toEqual(['GitHub', 'Jira', 'Deep Link'])
    expect(bookmarks.value.map(b => b.url)).toEqual([
      'https://github.com',
      'https://jira.example.com',
      'https://deep.example.com',
    ])
  })

  it('bookmarks loaded once are visible from any useJsTools() call', async () => {
    mockGetTree.mockResolvedValue(MOCK_BOOKMARK_TREE)

    // First call loads bookmarks (simulates App.vue onMounted)
    const loader = useJsTools()
    await loader.loadBookmarks()

    // Second call reads them (simulates ShortcutDetails.vue rendering the dropdown)
    const reader = useJsTools()
    expect(reader.bookmarks.value).toHaveLength(3)
    expect(reader.bookmarks.value[0].title).toBe('GitHub')
  })

  it('bookmark options for SearchSelect are correctly shaped', async () => {
    mockGetTree.mockResolvedValue(MOCK_BOOKMARK_TREE)
    const { loadBookmarks, bookmarks } = useJsTools()
    await loadBookmarks()

    // This mirrors the exact expression in ShortcutDetails.vue line 91:
    // bookmarks.map(bm => ({ value: bm.title, label: bm.title || bm.url, sublabel: bm.url }))
    const options = bookmarks.value.map(bm => ({
      value: bm.title,
      label: bm.title || bm.url,
      sublabel: bm.url,
    }))

    expect(options).toHaveLength(3)
    expect(options[0]).toEqual({ value: 'GitHub', label: 'GitHub', sublabel: 'https://github.com' })
    expect(options[1]).toEqual({ value: 'Jira', label: 'Jira', sublabel: 'https://jira.example.com' })
  })

  it('all useJsTools() calls return the same refs (singleton guard)', () => {
    const a = useJsTools()
    const b = useJsTools()
    expect(a.bookmarks).toBe(b.bookmarks)
    expect(a.bookmarkFolders).toBe(b.bookmarkFolders)
    expect(a.openTabs).toBe(b.openTabs)
    expect(a.selectedTabId).toBe(b.selectedTabId)
  })

  it('handles empty bookmark tree gracefully', async () => {
    mockGetTree.mockResolvedValue([{ children: [] }])
    const { loadBookmarks, bookmarks } = useJsTools()
    await loadBookmarks()
    expect(bookmarks.value).toHaveLength(0)
  })

  it('loads writable folders with distinct IDs and full paths, and refreshes without duplicates', async () => {
    mockGetTree.mockResolvedValue(MOCK_BOOKMARK_TREE)
    const { loadBookmarks, bookmarkFolders, bookmarks } = useJsTools()
    await loadBookmarks()
    await loadBookmarks()
    expect(bookmarkFolders.value).toEqual([
      { id: 'f1', path: 'Work' },
      { id: 'f2', path: 'Work / Subfolder' },
      { id: 'f3', path: 'Empty Folder' },
    ])
    expect(bookmarks.value).toHaveLength(3)
  })
})
