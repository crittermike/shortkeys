import { ref } from 'vue'
import type { KeySetting } from '@/utils/url-matching'
import { executeJavascriptOnTab } from '@/utils/test-javascript'
import { resolveUserscriptUrl, parseUserscript } from '@/utils/fetch-userscript'
import { useShortcuts } from './useShortcuts'
import { useToast } from './useToast'
import { IS_FIREFOX } from '@/utils/firefox-consent'

const openTabs = ref<{ id: number; title: string; url: string; favIconUrl?: string }[]>([])
const selectedTabId = ref<number | null>(null)
const bookmarks = ref<{ title: string; url: string }[]>([])
const bookmarkFolders = ref<{ id: string; path: string }[]>([])
const userscriptUrl = ref('')
const userscriptLoading = ref(false)
const userscriptMessage = ref('')

export function useJsTools() {
  const { keys } = useShortcuts()
  const { showSnack } = useToast()

  async function refreshTabs() {
    const tabs = await chrome.tabs.query({})
    openTabs.value = tabs
      .filter((t) => t.url && !t.url.startsWith('chrome') && t.id)
      .map((t) => ({ id: t.id!, title: t.title || '', url: t.url!, favIconUrl: t.favIconUrl }))
    if (openTabs.value.length > 0 && !selectedTabId.value) {
      selectedTabId.value = openTabs.value[0].id
    }
  }

  async function testJavascript(row: KeySetting) {
    if (!selectedTabId.value) {
      showSnack('Select a tab to test on', 'danger')
      return
    }
    const result = await executeJavascriptOnTab(selectedTabId.value, row.code || '', row)
    if (result.success) {
      showSnack(`✓ Ran on ${result.hostname}`)
    } else {
      showSnack(result.error, 'danger')
    }
  }

  async function importUserscript(index: number) {
    if (IS_FIREFOX) {
      userscriptMessage.value = 'Remote userscript loading is unavailable in Firefox.'
      return
    }
    const url = userscriptUrl.value.trim()
    if (!url) return
    userscriptLoading.value = true
    userscriptMessage.value = ''
    try {
      const codeUrl = resolveUserscriptUrl(url)
      const resp: any = await browser.runtime.sendMessage({ action: 'fetchUrl', url: codeUrl })
      if (resp?.error) {
        userscriptMessage.value = '❌ ' + resp.error
        return
      }
      const { code, name } = parseUserscript(resp.text)
      keys.value[index].code = code
      userscriptMessage.value = '✓ Imported: ' + name
      userscriptUrl.value = ''
    } catch (e: any) {
      userscriptMessage.value = '❌ ' + (e.message || 'Failed to fetch')
    } finally {
      userscriptLoading.value = false
    }
  }

  async function loadBookmarks() {
    try {
      const tree = await chrome.bookmarks.getTree()
      const loadedBookmarks: typeof bookmarks.value = []
      const loadedFolders: typeof bookmarkFolders.value = []
      const process = (nodes: chrome.bookmarks.BookmarkTreeNode[], path: string[], readOnly: boolean) => {
        for (const node of nodes) {
          if (node.url) {
            loadedBookmarks.push({ title: node.title, url: node.url })
          } else {
            const folderPath = node.title ? [...path, node.title] : path
            const folderReadOnly = readOnly || !!node.unmodifiable
            if (node.parentId && !folderReadOnly) loadedFolders.push({ id: node.id, path: folderPath.join(' / ') })
            if (node.children) process(node.children, folderPath, folderReadOnly)
          }
        }
      }
      process(tree, [], false)
      bookmarks.value = loadedBookmarks
      bookmarkFolders.value = loadedFolders
    } catch (error) {
      console.error('Failed to load bookmarks:', error)
      showSnack('Could not load bookmarks and folders.', 'danger')
    }
  }

  return {
    openTabs,
    selectedTabId,
    bookmarks,
    bookmarkFolders,
    userscriptUrl,
    userscriptLoading,
    userscriptMessage,
    refreshTabs,
    testJavascript,
    importUserscript,
    loadBookmarks,
  }
}
