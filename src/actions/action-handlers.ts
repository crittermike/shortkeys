import { executeScript, RUN_IMMEDIATELY, showPageToast } from '../utils/execute-script'
import { JS_SNIPPETS } from '../utils/js-snippets'
import { runVideoCommand, type VideoCommand } from '../utils/video-command'
import { IS_FIREFOX, getActionDataTypes, hasFirefoxDataConsent } from '../utils/firefox-consent'
import { executeFirefoxUserScript, getFirefoxScriptCode } from '../utils/firefox-user-scripts'
import { USER_SCRIPT_ID } from '../utils/user-script-registration'
import { macroStepHandlerId, shortcutHandlerId } from '../utils/user-script-handler-id'
import type { KeySetting } from '../utils/url-matching'
import { copyActionParameters } from '../utils/action-parameters'
import type { Browser } from 'wxt/browser'
import { switchToLastUsedTab } from './last-used-tab'
import captureScreenshot from './capture-screenshot'

/** A request may carry the user-script handler ID to run, for a macro step's bookmarklet. */
type ActionRequest = KeySetting & { handlerId?: string }
type ActionHandler = (request: ActionRequest) => Promise<boolean> | boolean

/** Actions handled in the content script, not the background action registry. */
const CONTENT_SCRIPT_ACTIONS = ['javascript', 'showcheatsheet', 'toggledarkmode', 'trigger', 'editurl', 'linkhints', 'linkhintsnew']

/** Maximum number of steps allowed in a macro. */
const MAX_MACRO_STEPS = 10

type RestorableWindowState = 'normal' | 'maximized'

/** Window state before entering fullscreen, keyed by window id (mirrored to storage.session to survive worker restarts). */
const preFullscreenStates = new Map<number, RestorableWindowState>()
const PRE_FULLSCREEN_KEY_PREFIX = 'preFullscreenState:'

function sessionStorageArea() {
  return (browser as any).storage?.session as Browser.storage.StorageArea | undefined
}

async function rememberPreFullscreenState(windowId: number, state: string | undefined): Promise<void> {
  if (state !== 'normal' && state !== 'maximized') return
  preFullscreenStates.set(windowId, state)
  try {
    await sessionStorageArea()?.set({ [PRE_FULLSCREEN_KEY_PREFIX + windowId]: state })
  } catch {}
}

/** Returns the state to restore when leaving fullscreen, defaulting to maximized. */
async function readPreFullscreenState(windowId: number): Promise<RestorableWindowState> {
  const key = PRE_FULLSCREEN_KEY_PREFIX + windowId
  let state: string | undefined = preFullscreenStates.get(windowId)
  try {
    if (!state) state = (await sessionStorageArea()?.get(key))?.[key] as string | undefined
  } catch {}
  return state === 'normal' ? 'normal' : 'maximized'
}

async function forgetPreFullscreenState(windowId: number): Promise<void> {
  preFullscreenStates.delete(windowId)
  try {
    await sessionStorageArea()?.remove(PRE_FULLSCREEN_KEY_PREFIX + windowId)
  } catch {}
}

let fullscreenQueue: Promise<unknown> = Promise.resolve()

/** Serialize fullscreen work so overlapping presses and events each see the state left by the previous one. */
function enqueueFullscreen<T>(task: () => Promise<T>): Promise<T> {
  const run = fullscreenQueue.then(task)
  fullscreenQueue = run.catch(() => {})
  return run
}

async function toggleFullscreen(): Promise<void> {
  const win = await browser.windows.getCurrent()
  const id = win.id!
  if (win.state === 'fullscreen') {
    const prior = await readPreFullscreenState(id)
    await browser.windows.update(id, { state: prior })
    await forgetPreFullscreenState(id)
  } else {
    await rememberPreFullscreenState(id, win.state)
    await browser.windows.update(id, { state: 'fullscreen' })
  }
}

/**
 * Drop a window's saved pre-fullscreen state when it leaves fullscreen some other way
 * (F11, browser UI) or closes, so a later toggle doesn't restore a stale state.
 * windows.onBoundsChanged is Chromium-only; elsewhere the record is only cleared by the toggle itself.
 */
export function initFullscreenStateTracking(): void {
  const windows = browser.windows as any
  windows.onBoundsChanged?.addListener((win: Browser.windows.Window) => {
    if (win.id === undefined || win.state === 'fullscreen') return
    const id = win.id
    void enqueueFullscreen(async () => {
      if (!preFullscreenStates.has(id) && !sessionStorageArea()) return
      const current = await browser.windows.get(id).catch(() => undefined)
      if (current && current.state !== 'fullscreen') await forgetPreFullscreenState(id)
    })
  })
  windows.onRemoved?.addListener((id: number) => {
    void enqueueFullscreen(() => forgetPreFullscreenState(id))
  })
}

type TabDirection = 'next' | 'previous' | 'first' | 'last'

/** Select the next, previous, first or last tab in the current window. */
async function selectTab(direction: TabDirection): Promise<void> {
  const tabs = await browser.tabs.query({ currentWindow: true })
  if (tabs.length <= 1) return

  const [currentTab] = await browser.tabs.query({ currentWindow: true, active: true })
  const currentIndex = tabs.findIndex((t) => t.id === currentTab.id)
  let target: Browser.tabs.Tab

  switch (direction) {
    case 'next':
      target = tabs[(currentIndex + 1) % tabs.length]
      break
    case 'previous':
      target = tabs[(currentIndex - 1 + tabs.length) % tabs.length]
      break
    case 'first':
      target = tabs[0]
      break
    case 'last':
      target = tabs[tabs.length - 1]
      break
  }

  if (target.id) {
    await browser.tabs.update(target.id, { active: true })
  }
}

type TabPosition = { windowId: number, index: number }

function compareTabPosition(a: TabPosition, b: TabPosition): number {
  return a.windowId - b.windowId || a.index - b.index
}

function sortTabsByPosition<T extends TabPosition>(tabs: T[]): T[] {
  return [...tabs].sort(compareTabPosition)
}

// chrome.tabs.highlight focuses the first index it is given, so lead with the active tab to keep it shown.
function activeFirst(highlighted: Browser.tabs.Tab[], indices: number[]): number[] {
  const active = highlighted.find((t) => t.active)
  return [...new Set(active ? [active.index, ...indices] : indices)]
}

// Cycles through matches in window/tab order: from a matching active tab to the next match, otherwise to the first.
async function activateNextMatchingTab(tabs: Browser.tabs.Tab[]): Promise<void> {
  const sorted = sortTabsByPosition(tabs)
  const [current] = await browser.tabs.query({ currentWindow: true, active: true })
  const currentIndex = current ? sorted.findIndex(t => t.id === current.id) : -1
  const target = currentIndex === -1 ? sorted[0] : sorted[(currentIndex + 1) % sorted.length]
  if (current && target.id === current.id) return
  await browser.tabs.update(target.id!, { active: true })
  await browser.windows.update(target.windowId!, { focused: true })
}

/**
 * Injected into the page: returns the selected text, including a selection inside a text
 * input or textarea, which window.getSelection() does not report. Must stay self-contained.
 */
function readSelectedText(): string {
  const el = window.document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
  if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'password'))) {
    try {
      const { selectionStart: start, selectionEnd: end, value } = el
      if (start != null && end != null && start !== end) return value.slice(start, end)
    } catch {
      // Input types without a text selection (e.g. number) throw on selectionStart
    }
  }
  return window.getSelection()?.toString() ?? ''
}

/** Whether Chrome's userScripts API is usable (it throws or is missing until "Allow User Scripts" is on). */
function hasUserScriptsApi(): boolean {
  try {
    return typeof (globalThis as any).chrome?.userScripts?.register === 'function'
  } catch {
    return false
  }
}

/**
 * Find the most recent bookmark with a URL titled exactly `title`. Toast and return
 * nothing when no bookmark is chosen, none matches, or it uses a blocked scheme.
 */
async function findBookmark(title: string | undefined): Promise<{ url: string } | undefined> {
  if (!title?.trim()) {
    showPageToast('Choose a bookmark for this shortcut')
    return undefined
  }
  const nodes = await browser.bookmarks.search({ title })
  const node = nodes.reverse().find((n) => n.url && n.title === title)
  if (!node?.url) {
    showPageToast(`No bookmark named "${title}"`)
    return undefined
  }
  const { protocol } = new URL(node.url)
  if (protocol === 'data:' || protocol === 'vbscript:') {
    showPageToast(`Shortkeys can't open ${protocol} bookmarks`)
    return undefined
  }
  return { url: node.url }
}

/**
 * Find a bookmark to open in a new tab. Browsers refuse extension navigations to
 * `javascript:` URLs, so toast for bookmarklets instead of letting tabs.create fail.
 */
async function findTabBookmarkUrl(title: string | undefined): Promise<string | undefined> {
  const node = await findBookmark(title)
  if (!node) return undefined
  if (new URL(node.url).protocol === 'javascript:') {
    showPageToast("Bookmarklets can't open in a new tab. Use the Open bookmark action instead")
    return undefined
  }
  return node.url
}

/** Open a search for the trimmed page selection in a tab to the right, or toast when nothing is selected. */
async function searchSelection(buildUrl: (query: string) => string): Promise<boolean> {
  const results = await executeScript(readSelectedText)
  const selection = String(results?.[0]?.result ?? '').trim()
  if (!selection) {
    await showPageToast('Select some text to search')
    return true
  }
  const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
  await browser.tabs.create({ url: buildUrl(encodeURIComponent(selection)), index: tab.index + 1 })
  return true
}

/**
 * Find the last run of digits in a URL's path, query or fragment, never in the
 * scheme or authority (host, port, userinfo), so urlinc/urldec stay on the same site.
 * Digits inside percent-escapes (%20, %C3) are skipped.
 */
function matchLastUrlNumber(url: string): { prefix: string; numStr: string; suffix: string } | null {
  const origin = url.match(/^[a-z][a-z0-9+.-]*:(\/\/[^/?#]*)?/i)?.[0] ?? ''
  const rest = url.slice(origin.length)
  let last: RegExpMatchArray | null = null
  for (const m of rest.matchAll(/%[0-9a-f]{2}|\d+/gi)) {
    if (m[0][0] !== '%') last = m
  }
  if (!last || last.index === undefined) return null
  const end = last.index + last[0].length
  return { prefix: origin + rest.slice(0, last.index), numStr: last[0], suffix: rest.slice(end) }
}

const OPAQUE_URL_SCHEMES = new Set([
  'about', 'blob', 'callto', 'data', 'fax', 'geo', 'javascript', 'mailto', 'sms', 'tel', 'urn', 'view-source',
])

/**
 * Turn clipboard text into a URL to open: keep text that already has a scheme
 * followed by `//` (any case), otherwise prepend https://. Returns null when the
 * result is unparseable, uses an unsafe scheme, or starts with an opaque scheme
 * like `mailto:` (prepending https:// would turn it into userinfo on another host).
 */
export function clipboardTextToUrl(text: string): string | null {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1].toLowerCase()
  if (scheme && OPAQUE_URL_SCHEMES.has(scheme)) return null
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
  try {
    const { protocol } = new URL(url)
    const unsafe = protocol === 'javascript:' || protocol === 'data:' || protocol === 'vbscript:'
    return unsafe ? null : url
  } catch {
    return null
  }
}

/**
 * Normalize a configured URL for the tabs API: trim it and prepend https:// when
 * it has no scheme, so `example.com` or `localhost:3000` don't resolve relative
 * to the extension. URLs with a scheme (`javascript:`, `about:`, ...) are kept.
 */
export function normalizeConfiguredUrl(url: string | undefined): string | undefined {
  const trimmed = url?.trim()
  if (!trimmed) return undefined
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1].toLowerCase()
  if (scheme && OPAQUE_URL_SCHEMES.has(scheme)) return trimmed
  // `host:port` (e.g. localhost:3000) parses as a scheme, so only a non-numeric payload counts as one.
  return /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(trimmed) ? trimmed : `https://${trimmed}`
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    const results = await executeScript(
      (text: string) => {
        const blob = new Blob([text], { type: 'text/plain' })
        const data = [new ClipboardItem({ 'text/plain': blob })]
        return navigator.clipboard.write(data).then(() => true, () => false)
      },
      [text],
    )
    return results?.[0]?.result === true
  } catch {
    return false
  }
}

function formatMarkdownLink(title: string | undefined, href: string): string {
  const text = (title || '').trim() || href
  const escapedText = text.replace(/[\\[\]]/g, (c) => `\\${c}`)
  const urlEscapes: Record<string, string> = { ' ': '%20', '(': '%28', ')': '%29' }
  const escapedHref = href.replace(/[ ()]/g, (c) => urlEscapes[c])
  return `[${escapedText}](${escapedHref})`
}

async function copyWithToast(text: string, successMessage: string): Promise<void> {
  const copied = await copyToClipboard(text)
  showPageToast(copied ? successMessage : 'Could not copy to clipboard')
}

function isSavedTabGroupError(error: unknown): boolean {
  return error instanceof Error && /saved groups are not editable/i.test(error.message)
}

async function getCurrentTabGroupId(): Promise<number | null> {
  const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
  const groupId = (tab as any).groupId ?? -1
  return groupId === -1 ? null : groupId
}

async function updateTabGroupCollapsed(groupId: number, collapsed: boolean): Promise<'success' | 'saved' | 'failed'> {
  try {
    const updatedGroup = await chrome.tabGroups!.update(groupId, { collapsed })
    if (updatedGroup?.collapsed === collapsed) return 'success'
    if (chrome.tabGroups?.get) {
      const group = await chrome.tabGroups.get(groupId)
      if (group.collapsed === collapsed) return 'success'
    }
  } catch (error) {
    if (isSavedTabGroupError(error)) return 'saved'
  }
  return 'failed'
}

function showTabGroupCollapseError(result: 'saved' | 'failed'): void {
  if (result === 'saved') {
    showPageToast('Chrome cannot change saved tab groups')
    return
  }
  showPageToast('Chrome could not collapse this tab group')
}

function showVideoSpeedToast(rate: unknown, successMessage?: string): void {
  if (typeof rate !== 'number') {
    showPageToast('No video found on this page')
    return
  }
  showPageToast(successMessage ?? `✓ Speed ${Number(rate.toFixed(2))}×`)
}

function showNoVideoToastUnlessFound(results: Array<{ result?: unknown }> | null | undefined): void {
  if (results?.[0]?.result !== true) showPageToast('No video found on this page')
}

async function videoAction(command: VideoCommand): Promise<boolean> {
  showNoVideoToastUnlessFound(await executeScript(runVideoCommand, [command]))
  return true
}

async function videoSpeedAction(command: VideoCommand, successMessage?: string): Promise<boolean> {
  const results = await executeScript(runVideoCommand, [command])
  showVideoSpeedToast(results?.[0]?.result, successMessage)
  return true
}

// Browsers reject zoom factors outside their range: Chrome 0.25-5, Firefox 0.3-5.
const ZOOM_MAX = 5

function getZoomMin(): number {
  return IS_FIREFOX ? 0.3 : 0.25
}

export function getNextZoom(current: number, step: number, min = getZoomMin()): number {
  const next = Math.round((current + step) * 100) / 100
  return Math.min(ZOOM_MAX, Math.max(min, next))
}

function isFirefoxUserAgent(): boolean {
  return navigator.userAgent.includes('Firefox')
}

function firefoxAddonsShortcut(): string {
  return navigator.userAgent.includes('Mac') ? 'Cmd+Shift+A' : 'Ctrl+Shift+A'
}

const FIREFOX_PRIVATE_ACCESS_HINT = 'Allow Shortkeys to run in private windows (about:addons → Shortkeys → Run in Private Windows) to use this action'

// Firefox throws on windows.create({ incognito: true }) unless the user allowed the extension in private windows.
async function canOpenPrivateWindow(): Promise<boolean> {
  if (!IS_FIREFOX) return true
  if (await browser.extension.isAllowedIncognitoAccess()) return true
  showPageToast(FIREFOX_PRIVATE_ACCESS_HINT)
  return false
}

// Firefox rejects tabs.create for privileged about: URLs, so tell the user how to get there.
async function openFirefoxPrivilegedPage(url: string, hint: string): Promise<void> {
  try {
    await browser.tabs.create({ url, active: true })
  } catch {
    showPageToast(`Firefox doesn't let extensions open ${url}. ${hint}`)
  }
}

async function nameNewGroup(groupId: number, groupname: unknown): Promise<void> {
  const title = typeof groupname === 'string' ? groupname.trim() : ''
  if (title && chrome.tabGroups?.update) {
    await chrome.tabGroups.update(groupId, { title })
  }
}

/**
 * Map of action name → handler function.
 * Each handler receives the full request object and returns true if handled.
 */
const actionHandlers: Record<string, ActionHandler> = {
  // -- Downloads --
  cleardownloads: async () => {
    await browser.browsingData.remove({ since: 0 }, { downloads: true })
    showPageToast('✓ Download history cleared')
    return true
  },

  // -- View/Navigation --
  viewsource: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab?.url) {
      showPageToast("Can't view the source of this page")
      return true
    }
    if (tab.url.startsWith('view-source:')) {
      showPageToast('Already viewing the page source')
      return true
    }
    await browser.tabs.create({ url: `view-source:${tab.url}` })
    return true
  },
  print: async () => {
    await executeScript(() => window.print())
    return true
  },
  opensettings: async () => {
    if (!isFirefoxUserAgent()) {
      await browser.tabs.create({ url: 'chrome://settings', active: true })
      return true
    }
    await openFirefoxPrivilegedPage('about:preferences', 'Open Settings from the ☰ menu instead')
    return true
  },
  openextensions: async () => {
    if (!isFirefoxUserAgent()) {
      await browser.tabs.create({ url: 'chrome://extensions', active: true })
      return true
    }
    await openFirefoxPrivilegedPage('about:addons', `Press ${firefoxAddonsShortcut()} instead`)
    return true
  },
  openshortcuts: async () => {
    if (!isFirefoxUserAgent()) {
      await browser.tabs.create({ url: 'chrome://extensions/shortcuts', active: true })
      return true
    }
    await openFirefoxPrivilegedPage(
      'about:addons',
      `Press ${firefoxAddonsShortcut()}, then choose Manage Extension Shortcuts from the gear menu`,
    )
    return true
  },

  // -- Tab switching --
  nexttab: async () => { await selectTab('next'); return true },
  prevtab: async () => { await selectTab('previous'); return true },
  firsttab: async () => { await selectTab('first'); return true },
  lasttab: async () => { await selectTab('last'); return true },

  // -- Tab management --
  newtab: async () => { await browser.tabs.create({}); return true },

  addtoreadinglist: async () => {
    if (IS_FIREFOX || !chrome.readingList?.addEntry) {
      showPageToast('Add to reading list is available in Chrome only')
      return true
    }
    if (!await chrome.permissions.contains({ permissions: ['readingList'] })) {
      const granted = await chrome.permissions.request({ permissions: ['readingList'] })
      if (!granted) {
        showPageToast('Cannot add this page: Reading List permission was denied')
        return true
      }
    }
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab?.url) {
      showPageToast('This tab cannot be added to the reading list')
      return true
    }
    try {
      const existingEntries = await chrome.readingList.query({ url: tab.url })
      if (existingEntries.length > 0) {
        showPageToast('Cannot add this page: it is already in Chrome Reading List')
        return true
      }
      await chrome.readingList.addEntry({
        title: tab.title || tab.url,
        url: tab.url,
        hasBeenRead: false,
      })
      showPageToast('Added to Chrome Reading List')
    } catch (error) {
      console.error('Could not add page to Chrome Reading List:', error)
      showPageToast('Could not add this page to Chrome Reading List')
    }
    return true
  },

  newtabright: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.tabs.create({ index: tab.index + 1 })
    return true
  },

  reopentab: async () => {
    const sessions = await browser.sessions.getRecentlyClosed({ maxResults: 1 })
    if (!sessions[0]) {
      showPageToast('No recently closed tabs to reopen')
      return true
    }
    try {
      await browser.sessions.restore(sessions[0].tab?.sessionId || sessions[0].window?.sessionId)
    } catch {
      showPageToast('Could not reopen the last closed tab')
    }
    return true
  },

  closetab: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.tabs.remove(tab.id!)
    return true
  },

  clonetab: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.tabs.duplicate(tab.id!)
    return true
  },

  movetabtonewwindow: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const windowTabs = await browser.tabs.query({ currentWindow: true })
    if (windowTabs.length === 1) {
      showPageToast('Tab is already in its own window')
      return true
    }
    // Chrome picks the new window's profile from `incognito`, not from tabId.
    await browser.windows.create({ tabId: tab.id, incognito: tab.incognito, state: 'maximized' })
    return true
  },

  onlytab: async () => {
    const tabs = await browser.tabs.query({ currentWindow: true, pinned: false, active: false })
    if (tabs.length === 0) {
      showPageToast('No other tabs to close')
      return true
    }
    await browser.tabs.remove(tabs.map((t) => t.id!))
    return true
  },

  closelefttabs: async () => {
    const [activeTab] = await browser.tabs.query({ currentWindow: true, active: true })
    const tabs = await browser.tabs.query({ currentWindow: true, pinned: false, active: false })
    const ids = tabs.filter((t) => t.index < activeTab.index).map((t) => t.id!)
    if (ids.length === 0) {
      showPageToast('No tabs to the left to close')
      return true
    }
    await browser.tabs.remove(ids)
    return true
  },

  closerighttabs: async () => {
    const [activeTab] = await browser.tabs.query({ currentWindow: true, active: true })
    const tabs = await browser.tabs.query({ currentWindow: true, pinned: false, active: false })
    const ids = tabs.filter((t) => t.index > activeTab.index).map((t) => t.id!)
    if (ids.length === 0) {
      showPageToast('No tabs to the right to close')
      return true
    }
    await browser.tabs.remove(ids)
    return true
  },

  closeduplicatetabs: async () => {
    const tabs = await browser.tabs.query({ currentWindow: true })
    // Never close pinned tabs or the active tab. If a URL has neither, keep its first copy.
    const kept = new Set<number>()
    const seen = new Map<string, number>()
    for (const tab of tabs) {
      if (!tab.url) continue
      if (tab.pinned || tab.active) kept.add(tab.id!)
      if (!seen.has(tab.url)) seen.set(tab.url, tab.id!)
    }
    for (const tab of tabs) {
      if (tab.url && kept.has(tab.id!)) seen.delete(tab.url)
    }
    for (const id of seen.values()) kept.add(id)
    const toClose = tabs
      .filter((tab) => tab.url && !kept.has(tab.id!))
      .map((tab) => tab.id!)
    if (toClose.length > 0) await browser.tabs.remove(toClose)
    showPageToast(toClose.length > 0 ? `✓ Closed ${toClose.length} duplicate tab${toClose.length > 1 ? 's' : ''}` : '✓ No duplicates found')
    return true
  },

  sorttabs: async () => {
    const tabs = await browser.tabs.query({ currentWindow: true })
    const pinned = tabs.filter((t) => t.pinned)
    const unpinned = tabs.filter((t) => !t.pinned)
    if (unpinned.length === 0) {
      showPageToast('No tabs to sort')
      return true
    }
    // Sort within each contiguous run of tabs sharing a groupId, so moves never
    // pull a tab out of its tab group or drop an ungrouped tab into one.
    const groupOf = (t: (typeof tabs)[number]) => (t as { groupId?: number }).groupId ?? -1
    let start = 0
    while (start < unpinned.length) {
      let end = start + 1
      while (end < unpinned.length && groupOf(unpinned[end]) === groupOf(unpinned[start])) end++
      const run = unpinned.slice(start, end)
      run.sort((a, b) => (a.title || '').localeCompare(b.title || ''))
      for (let i = 0; i < run.length; i++) {
        await browser.tabs.move(run[i].id!, { index: pinned.length + start + i })
      }
      start = end
    }
    showPageToast(`✓ Sorted ${unpinned.length} tab${unpinned.length > 1 ? 's' : ''}`)
    return true
  },

  discardtab: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (tab.id) {
      const windowTabs = await browser.tabs.query({ currentWindow: true })
      if (windowTabs.length <= 1) {
        showPageToast("Can't suspend the only tab in the window")
        return true
      }
      // Switch to next tab first, then discard (can't discard active tab)
      await selectTab('next')
      await browser.tabs.discard(tab.id)
    }
    return true
  },

  audibletab: async () => {
    const tabs = await browser.tabs.query({ audible: true })
    if (tabs.length === 0) {
      showPageToast('No tabs playing audio')
      return true
    }
    const sorted = sortTabsByPosition(tabs)
    const [current] = await browser.tabs.query({ currentWindow: true, active: true })
    const target = current
      ? sorted.find(t => compareTabPosition(t, current) > 0) ?? sorted[0]
      : sorted[0]
    if (current && target.id === current.id) {
      showPageToast('Already on the tab playing audio')
      return true
    }
    await browser.tabs.update(target.id!, { active: true })
    await browser.windows.update(target.windowId!, { focused: true })
    return true
  },

  grouptab: async (request) => {
    const granted = await chrome.permissions.request({ permissions: ['tabGroups'] })
    if (!granted) { showPageToast('Tab group permission is required for this action'); return true }
    if (!chrome.tabs.group) return true
    const tabs = await browser.tabs.query({ currentWindow: true, highlighted: true })
    const [firstId, ...otherIds] = tabs.flatMap(t => t.id === undefined ? [] : [t.id])
    if (firstId === undefined) return true
    const tabIds: [number, ...number[]] = [firstId, ...otherIds]
    const groupId = await chrome.tabs.group({ tabIds })
    await nameNewGroup(groupId, request.groupname)
    showPageToast(`✓ ${tabIds.length === 1 ? 'Tab' : tabIds.length + ' tabs'} added to new group`)
    return true
  },

  ungrouptab: async () => {
    const granted = await chrome.permissions.request({ permissions: ['tabGroups'] })
    if (!granted) { showPageToast('Tab group permission is required for this action'); return true }
    if (!chrome.tabs.ungroup) return true
    const tabs = await browser.tabs.query({ currentWindow: true, highlighted: true })
    const [firstId, ...otherIds] = tabs.flatMap(t => t.id === undefined ? [] : [t.id])
    if (firstId === undefined) return true
    const tabIds: [number, ...number[]] = [firstId, ...otherIds]
    await chrome.tabs.ungroup(tabIds)
    showPageToast(`✓ ${tabIds.length === 1 ? 'Tab' : tabIds.length + ' tabs'} removed from group`)
    return true
  },

  togglegrouptab: async (request) => {
    const granted = await chrome.permissions.request({ permissions: ['tabGroups'] })
    if (!granted) { showPageToast('Tab group permission is required for this action'); return true }
    if (!chrome.tabs.group || !chrome.tabs.ungroup) return true
    const tabs = await browser.tabs.query({ currentWindow: true, highlighted: true })
    if (tabs.length === 0) return true
    // If any selected tab is grouped, ungroup all; otherwise group all
    const grouped = tabs.filter((t) => t.groupId !== undefined && t.groupId !== -1)
    const [firstId, ...otherIds] = tabs.flatMap(t => t.id === undefined ? [] : [t.id])
    if (firstId === undefined) return true
    const tabIds: [number, ...number[]] = [firstId, ...otherIds]
    if (grouped.length > 0) {
      await chrome.tabs.ungroup(tabIds)
      showPageToast(`✓ ${tabs.length === 1 ? 'Tab' : tabs.length + ' tabs'} ungrouped`)
    } else {
      const groupId = await chrome.tabs.group({ tabIds })
      await nameNewGroup(groupId, request.groupname)
      showPageToast(`✓ ${tabs.length === 1 ? 'Tab' : tabs.length + ' tabs'} grouped`)
    }
    return true
  },

  namegroup: async (request) => {
    const groupname = typeof request.groupname === 'string' ? request.groupname.trim() : ''
    if (!groupname) {
      await showPageToast('Set a group name for this shortcut')
      return true
    }
    const granted = await chrome.permissions.request({ permissions: ['tabGroups'] })
    if (!granted) { showPageToast('Tab group permission is required for this action'); return true }
    if (!chrome.tabGroups?.update) return true
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const groupId = (tab as any).groupId ?? -1
    if (groupId === -1) {
      showPageToast('Tab is not in a group')
      return true
    }
    await chrome.tabGroups.update(groupId, { title: groupname })
    showPageToast(`✓ Group named "${groupname}"`)
    return true
  },

  collapsegroup: async () => {
    const granted = await chrome.permissions.request({ permissions: ['tabGroups'] })
    if (!granted) { showPageToast('Tab group permission is required for this action'); return true }
    if (!chrome.tabGroups?.update) return true
    const groupId = await getCurrentTabGroupId()
    if (groupId === null) {
      showPageToast('Tab is not in a group')
      return true
    }
    const result = await updateTabGroupCollapsed(groupId, true)
    if (result === 'success') {
      showPageToast('✓ Group collapsed')
    } else {
      showTabGroupCollapseError(result)
    }
    return true
  },

  selecttableft: async () => {
    const tabs = await browser.tabs.query({ currentWindow: true })
    const highlighted = await browser.tabs.query({ currentWindow: true, highlighted: true })
    if (highlighted.length === 0 || tabs.length === 0) return true
    // Find leftmost highlighted tab and extend selection one to the left
    const indices = highlighted.map((t) => t.index).sort((a, b) => a - b)
    const leftmost = indices[0]
    if (leftmost > 0 && chrome.tabs.highlight) {
      await chrome.tabs.highlight({ tabs: activeFirst(highlighted, [leftmost - 1, ...indices]) })
    }
    return true
  },

  selecttabright: async () => {
    const tabs = await browser.tabs.query({ currentWindow: true })
    const highlighted = await browser.tabs.query({ currentWindow: true, highlighted: true })
    if (highlighted.length === 0 || tabs.length === 0) return true
    // Find rightmost highlighted tab and extend selection one to the right
    const indices = highlighted.map((t) => t.index).sort((a, b) => a - b)
    const rightmost = indices[indices.length - 1]
    if (rightmost < tabs.length - 1 && chrome.tabs.highlight) {
      await chrome.tabs.highlight({ tabs: activeFirst(highlighted, [...indices, rightmost + 1]) })
    }
    return true
  },

  togglepin: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    await browser.tabs.update(tab.id!, { pinned: !tab.pinned })
    return true
  },

  togglemute: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    await browser.tabs.update(tab.id!, { muted: !tab.mutedInfo?.muted })
    return true
  },

  copyurl: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const url = (tab.url || '').trim()
    if (!url) {
      showPageToast('This tab has no URL')
      return true
    }
    await copyWithToast(url, '✓ URL copied')
    return true
  },

  copypagetitle: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const title = (tab.title || '').trim()
    if (!title) {
      showPageToast('This tab has no title')
      return true
    }
    await copyWithToast(title, '✓ Title copied')
    return true
  },

  copytitleurl: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const url = (tab.url || '').trim()
    if (!url) {
      showPageToast('This tab has no URL')
      return true
    }
    const title = (tab.title || '').trim()
    await copyWithToast(title ? `${title} - ${url}` : url, '✓ Title & URL copied')
    return true
  },

  copytitleurlmarkdown: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const url = (tab.url || '').trim()
    if (!url) {
      showPageToast('This tab has no URL')
      return true
    }
    await copyWithToast(formatMarkdownLink(tab.title, url), '✓ Markdown link copied')
    return true
  },

  openclipboardurl: async () => {
    const granted = await browser.permissions.request({ permissions: ['clipboardRead'] })
    if (!granted) {
      showPageToast('Clipboard permission is required for this action')
      return true
    }
    const results = await executeScript(() => navigator.clipboard.readText())
    const url = results?.[0]?.result?.trim()
    if (!url) {
      showPageToast('Clipboard is empty')
      return true
    }
    const fullUrl = clipboardTextToUrl(url)
    if (fullUrl) await browser.tabs.update(undefined as any, { url: fullUrl })
    else showPageToast('Clipboard text is not a URL that can be opened')
    return true
  },

  openclipboardurlnewtab: async () => {
    const granted = await browser.permissions.request({ permissions: ['clipboardRead'] })
    if (!granted) {
      showPageToast('Clipboard permission is required for this action')
      return true
    }
    const results = await executeScript(() => navigator.clipboard.readText())
    const url = results?.[0]?.result?.trim()
    if (!url) {
      showPageToast('Clipboard is empty')
      return true
    }
    const fullUrl = clipboardTextToUrl(url)
    if (fullUrl) await browser.tabs.create({ url: fullUrl })
    else showPageToast('Clipboard text is not a URL that can be opened')
    return true
  },

  openurl: async (request) => {
    const url = normalizeConfiguredUrl(request.openurl)
    if (url) {
      await browser.tabs.update(undefined as any, { url })
    } else {
      await showPageToast('Set a URL to open for this shortcut')
    }
    return true
  },

  searchgoogle: () => searchSelection((q) => `https://www.google.com/search?q=${q}`),

  // -- Tab movement --
  movetableft: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (tab.index > 0) {
      const allTabs = await browser.tabs.query({ currentWindow: true })
      // After moving left, the new left neighbor is at original index - 2
      const newLeftNeighbor = allTabs.find((t: any) => t.index === tab.index - 2)
      const neighborGroupId = newLeftNeighbor ? ((newLeftNeighbor as any).groupId ?? -1) : -1
      const tabGroupId = (tab as any).groupId ?? -1
      const needsTabGroupsPermission =
        !!chrome.tabs?.group && !!chrome.tabs?.ungroup &&
        ((neighborGroupId !== -1 && neighborGroupId !== tabGroupId) ||
        (tabGroupId !== -1 && neighborGroupId !== tabGroupId && !!newLeftNeighbor))

      let canAdjustGroups = true
      if (needsTabGroupsPermission) {
        canAdjustGroups = await chrome.permissions.request({ permissions: ['tabGroups'] })
      }
      await browser.tabs.move(tab.id!, { index: tab.index - 1 })
      if (needsTabGroupsPermission && !canAdjustGroups) {
        showPageToast('Tab group permission is required to move tabs between groups')
      }
      if (canAdjustGroups && chrome.tabs?.group && chrome.tabs?.ungroup) {
        if (neighborGroupId !== -1 && neighborGroupId !== tabGroupId) {
          await chrome.tabs.group({ tabIds: [tab.id!], groupId: neighborGroupId })
        } else if (tabGroupId !== -1 && neighborGroupId !== tabGroupId && newLeftNeighbor) {
          await chrome.tabs.ungroup(tab.id!)
        }
      }
    }
    return true
  },

  movetabright: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const allTabs = await browser.tabs.query({ currentWindow: true })
    // After moving right, the new right neighbor is at original index + 2
    const newRightNeighbor = allTabs.find((t: any) => t.index === tab.index + 2)
    const neighborGroupId = newRightNeighbor ? ((newRightNeighbor as any).groupId ?? -1) : -1
    const tabGroupId = (tab as any).groupId ?? -1
    const needsTabGroupsPermission =
      !!chrome.tabs?.group && !!chrome.tabs?.ungroup &&
      ((neighborGroupId !== -1 && neighborGroupId !== tabGroupId) ||
      (tabGroupId !== -1 && neighborGroupId !== tabGroupId && !!newRightNeighbor))

    let canAdjustGroups = true
    if (needsTabGroupsPermission) {
      canAdjustGroups = await chrome.permissions.request({ permissions: ['tabGroups'] })
    }
    await browser.tabs.move(tab.id!, { index: tab.index + 1 })
    if (needsTabGroupsPermission && !canAdjustGroups) {
      showPageToast('Tab group permission is required to move tabs between groups')
    }
    if (canAdjustGroups && chrome.tabs?.group && chrome.tabs?.ungroup) {
      if (neighborGroupId !== -1 && neighborGroupId !== tabGroupId) {
        await chrome.tabs.group({ tabIds: [tab.id!], groupId: neighborGroupId })
      } else if (tabGroupId !== -1 && neighborGroupId !== tabGroupId && newRightNeighbor) {
        await chrome.tabs.ungroup(tab.id!)
      }
    }
    return true
  },

  movetabtofirst: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (tab.index > 0) {
      await browser.tabs.move(tab.id!, { index: 0 })
    }
    return true
  },

  movetabtolast: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.tabs.move(tab.id!, { index: -1 })
    return true
  },

  // -- Jump to tab --
  gototab: async (request) => {
    const createNewTab = () => browser.tabs.create({ url: normalizeConfiguredUrl(request.openurl) })
    const matchurl = request.matchurl?.trim()
    if (matchurl) {
      const queryOption: Browser.tabs.QueryInfo = { url: matchurl }
      if (request.currentWindow) queryOption.currentWindow = true
      let tabs: Browser.tabs.Tab[]
      try {
        tabs = await browser.tabs.query(queryOption)
      } catch (err) {
        // Chrome: "Invalid url pattern '…'"; Firefox reports similar wording. Anything else is a real failure.
        if (!/invalid (url|match) pattern/i.test(String((err as Error)?.message ?? err))) throw err
        await showPageToast('Invalid URL pattern \u2014 use e.g. *://mail.google.com/*')
        if (normalizeConfiguredUrl(request.openurl)) await createNewTab()
        return true
      }
      if (tabs.length > 0) {
        await activateNextMatchingTab(tabs)
      } else if (normalizeConfiguredUrl(request.openurl)) {
        await createNewTab()
      } else {
        await showPageToast(`No tab URL matches "${matchurl}"`)
      }
    } else if (normalizeConfiguredUrl(request.openurl)) {
      await createNewTab()
    } else {
      await showPageToast('Set a URL to match or open for this shortcut')
    }
    return true
  },

  gototabbytitle: async (request) => {
    const matchtitle = request.matchtitle?.trim()
    if (matchtitle) {
      const queryOption: Browser.tabs.QueryInfo = { title: matchtitle }
      if (request.currentWindow) queryOption.currentWindow = true
      const tabs = await browser.tabs.query(queryOption)
      if (tabs.length > 0) {
        await activateNextMatchingTab(tabs)
      } else {
        await showPageToast(`No tab title matches "${matchtitle}"`)
      }
    } else {
      await showPageToast('Set a tab title to match for this shortcut')
    }
    return true
  },

  gototabbyindex: async (request) => {
    const raw = String(request.matchindex ?? '').trim()
    if (!raw) {
      await showPageToast('Set a tab number for this shortcut')
      return true
    }
    const index = /^\d+$/.test(raw) ? Number(raw) : NaN
    const tabs = await browser.tabs.query({ currentWindow: true })
    if (!(index >= 1 && index <= tabs.length)) {
      const count = `${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`
      showPageToast(Number.isInteger(index) && index >= 1
        ? `No tab ${index} in this window (${count})`
        : `"${raw}" is not a valid tab number`)
      return true
    }
    const target = tabs[index - 1]
    if (tabs.length > 1 && !target.active && target.id) {
      await browser.tabs.update(target.id, { active: true })
    }
    return true
  },

  // -- Windows --
  newwindow: async () => { await browser.windows.create({ state: 'maximized' }); return true },
  newprivatewindow: async () => {
    if (!await canOpenPrivateWindow()) return true
    await browser.windows.create({ incognito: true, state: 'maximized' })
    return true
  },

  closewindow: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.windows.remove(tab.windowId!)
    return true
  },

  fullscreen: async () => {
    await enqueueFullscreen(toggleFullscreen)
    return true
  },

  // -- Zoom --
  zoomin: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const zoom = await browser.tabs.getZoom(tab.id!)
    const next = getNextZoom(zoom, 0.1)
    if (next === zoom) { showPageToast(`Already at maximum zoom (${Math.round(ZOOM_MAX * 100)}%)`); return true }
    await browser.tabs.setZoom(tab.id!, next)
    return true
  },

  zoomout: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    const zoom = await browser.tabs.getZoom(tab.id!)
    const next = getNextZoom(zoom, -0.1)
    if (next === zoom) { showPageToast(`Already at minimum zoom (${Math.round(getZoomMin() * 100)}%)`); return true }
    await browser.tabs.setZoom(tab.id!, next)
    return true
  },

  zoomreset: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.tabs.setZoom(tab.id!, 0)
    return true
  },

  // -- Downloads --
  showlatestdownload: async () => {
    // Downloads deleted from disk stay in history but cannot be revealed, so skip them.
    const downloads = await chrome.downloads.search({ orderBy: ['-startTime'], state: 'complete', exists: true })
    if (!downloads?.length) {
      showPageToast('No downloaded files to show')
    } else if (chrome.downloads.show) {
      chrome.downloads.show(downloads[0].id)
    }
    return true
  },

  // -- History --
  // The tabs API needs no host access, so these also work on chrome://, Web Store, PDF and
  // other pages where scripts can't be injected. goBack/goForward reject at the end of history,
  // where window.history.back() was a silent no-op; keep that.
  back: async () => { await browser.tabs.goBack().catch(() => {}); return true },
  forward: async () => { await browser.tabs.goForward().catch(() => {}); return true },
  reload: async () => { await browser.tabs.reload(); return true },

  hardreload: async () => {
    await browser.tabs.reload({ bypassCache: true } as any)
    return true
  },
  urlup: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab.url) return true
    try {
      const url = new URL(tab.url)
      // Opaque paths (about:blank, data:) have no hierarchy and can't be changed
      if (!url.pathname.startsWith('/')) {
        showPageToast('Already at the top level')
        return true
      }
      // Remove trailing slash, then go up one level. At the site root this
      // only strips the query and hash, if any.
      const path = url.pathname.replace(/\/+$/, '')
      url.pathname = path.substring(0, path.lastIndexOf('/')) || '/'
      url.search = ''
      url.hash = ''
      const target = url.toString()
      if (target === tab.url) {
        showPageToast('Already at the top level')
        return true
      }
      await browser.tabs.update(tab.id!, { url: target })
    } catch {
      // Invalid URL, ignore
    }
    return true
  },

  urlroot: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab.url) return true
    try {
      const url = new URL(tab.url)
      let target: string
      if (url.origin !== 'null') {
        target = url.origin
      } else if (url.protocol === 'file:') {
        target = 'file:///'
      } else {
        // Opaque origins (about:, data:, chrome://) serialize as "null"
        showPageToast('No root URL for this page')
        return true
      }
      if (new URL(target).href === url.href) {
        showPageToast('Already at the root')
        return true
      }
      await browser.tabs.update(tab.id!, { url: target })
    } catch {
      // Invalid URL, ignore
    }
    return true
  },

  urlinc: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab.url) return true
    const match = matchLastUrlNumber(tab.url)
    if (!match) { showPageToast('No number found in URL'); return true }
    const { prefix, numStr, suffix } = match
    const incremented = String(BigInt(numStr) + 1n).padStart(numStr.length, '0')
    await browser.tabs.update(tab.id!, { url: prefix + incremented + suffix })
    return true
  },

  urldec: async () => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab.url) return true
    const match = matchLastUrlNumber(tab.url)
    if (!match) { showPageToast('No number found in URL'); return true }
    const { prefix, numStr, suffix } = match
    const num = BigInt(numStr)
    if (num === 0n) { showPageToast('Already at 0'); return true }
    const decremented = String(num - 1n).padStart(numStr.length, '0')
    await browser.tabs.update(tab.id!, { url: prefix + decremented + suffix })
    return true
  },

  // -- Pagination --
  nextpage: async () => {
    const results = await executeScript(() => {
      const linkNext = document.querySelector<HTMLLinkElement>('link[rel~="next"]')
      if (linkNext?.href) { window.location.href = linkNext.href; return true }
      const aNext = document.querySelector<HTMLAnchorElement>('a[rel~="next"]')
      if (aNext) { aNext.click(); return true }
      const patterns = /^(next|next\s*page|next\s*›|next\s*»|next\s*→|›|»|→|>>|older\s*(posts|entries)?)$/i
      const candidates = document.querySelectorAll<HTMLElement>('a, button, [role="button"]')
      for (const el of candidates) {
        const text = (el.textContent || '').trim()
        const ariaLabel = el.getAttribute('aria-label') || ''
        const title = el.getAttribute('title') || ''
        if (patterns.test(text) || patterns.test(ariaLabel) || patterns.test(title)) {
          if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') continue
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) { el.click(); return true }
        }
      }
      return false
    })
    if (!results?.[0]?.result) { showPageToast('No next page link found') }
    return true
  },

  prevpage: async () => {
    const results = await executeScript(() => {
      const linkPrev = document.querySelector<HTMLLinkElement>('link[rel~="prev"], link[rel~="previous"]')
      if (linkPrev?.href) { window.location.href = linkPrev.href; return true }
      const aPrev = document.querySelector<HTMLAnchorElement>('a[rel~="prev"], a[rel~="previous"]')
      if (aPrev) { aPrev.click(); return true }
      const patterns = /^(prev|previous|prev\s*page|previous\s*page|prev\s*‹|prev\s*«|‹|«|←|<<|newer\s*(posts|entries)?)$/i
      const candidates = document.querySelectorAll<HTMLElement>('a, button, [role="button"]')
      for (const el of candidates) {
        const text = (el.textContent || '').trim()
        const ariaLabel = el.getAttribute('aria-label') || ''
        const title = el.getAttribute('title') || ''
        if (patterns.test(text) || patterns.test(ariaLabel) || patterns.test(title)) {
          if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') continue
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) { el.click(); return true }
        }
      }
      return false
    })
    if (!results?.[0]?.result) { showPageToast('No previous page link found') }
    return true
  },

  // -- Scrolling --
  // Uses focused scrollable element if available, otherwise window (#300).
  // clientHeight/Width > 0 skips inline elements like links, which Firefox reports as overflowing (#1037).
  top: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollTo({ top: 0, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  bottom: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      if (el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight) {
        el.scrollTo({ top: el.scrollHeight, behavior: s as ScrollBehavior })
      } else {
        window.scrollTo({ top: (document.scrollingElement ?? document.documentElement).scrollHeight, behavior: s as ScrollBehavior })
      }
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrollup: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollBy({ left: 0, top: -50, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrollupmore: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollBy({ left: 0, top: -500, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  pageup: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollBy({ left: 0, top: -(t === window ? window.innerHeight : (t as Element).clientHeight), behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrolldown: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollBy({ left: 0, top: 50, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrolldownmore: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollBy({ left: 0, top: 500, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  pagedown: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientHeight > 0 && el.scrollHeight > el.clientHeight ? el : window
      t.scrollBy({ left: 0, top: (t === window ? window.innerHeight : (t as Element).clientHeight), behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrollleft: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientWidth > 0 && el.scrollWidth > el.clientWidth ? el : window
      t.scrollBy({ left: -50, top: 0, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrollleftmore: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientWidth > 0 && el.scrollWidth > el.clientWidth ? el : window
      t.scrollBy({ left: -500, top: 0, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrollright: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientWidth > 0 && el.scrollWidth > el.clientWidth ? el : window
      t.scrollBy({ left: 50, top: 0, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },
  scrollrightmore: async (r) => {
    const s = r.smoothScrolling ? 'smooth' : 'auto'
    await executeScript((s: string) => {
      const el = document.activeElement
      const t = el && el !== document.body && el.clientWidth > 0 && el.scrollWidth > el.clientWidth ? el : window
      t.scrollBy({ left: 500, top: 0, behavior: s as ScrollBehavior })
    }, [s], RUN_IMMEDIATELY)
    return true
  },

  // -- Bookmarks --
  openbookmark: async (request) => {
    const openNode = await findBookmark(request.bookmark)
    if (openNode?.url) {
      if (new URL(openNode.url).protocol === 'javascript:') {
        if (IS_FIREFOX) {
          const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
          if (tab?.id === undefined) throw new Error('No active tab is available for this script.')
          await executeFirefoxUserScript(tab.id, request)
          return true
        }
        // The MAIN-world user script registers each bookmarklet under its handler id (see syncUserScript).
        if (!request.handlerId && !request.id) {
          await showPageToast('Save this shortcut before running its bookmarklet')
          return true
        }
        if (!hasUserScriptsApi()) {
          await showPageToast('Allow User Scripts in the Shortkeys extension details to run bookmarklets, then save your shortcuts again and reload the page.')
          return true
        }
        await executeScript(
          (id: string) =>
            document.dispatchEvent(new CustomEvent('shortkeys_js_run', { detail: id })),
          [request.handlerId ?? shortcutHandlerId(request.id)],
        )
      } else {
        await browser.tabs.update(undefined as any, { url: openNode.url })
      }
    }
    return true
  },

  openbookmarknewtab: async (request) => {
    const url = await findTabBookmarkUrl(request.bookmark)
    if (url) {
      await browser.tabs.create({ url })
    }
    return true
  },

  openbookmarkbackgroundtab: async (request) => {
    const url = await findTabBookmarkUrl(request.bookmark)
    if (url) {
      await browser.tabs.create({ url, active: false })
    }
    return true
  },

  openbookmarkbackgroundtabandclose: async (request) => {
    const url = await findTabBookmarkUrl(request.bookmark)
    if (url) {
      const createdTab = await browser.tabs.create({ url, active: false })
      const cleanup = () => {
        browser.tabs.onUpdated.removeListener(closeListener)
        browser.tabs.onRemoved.removeListener(removedListener)
      }
      const closeListener = (tabId: number, changeInfo: Browser.tabs.OnUpdatedInfo) => {
        if (tabId === createdTab.id && changeInfo.status === 'complete') {
          cleanup()
          browser.tabs.remove(createdTab.id!)
        }
      }
      // If the tab is closed before it finishes loading, stop listening for it.
      const removedListener = (tabId: number) => {
        if (tabId === createdTab.id) cleanup()
      }
      browser.tabs.onUpdated.addListener(closeListener)
      browser.tabs.onRemoved.addListener(removedListener)
    }
    return true
  },

  // -- Apps --
  openapp: async (request) => {
    if (IS_FIREFOX || typeof browser.management?.launchApp !== 'function') {
      showPageToast('Open Chrome app is available in Chrome only')
      return true
    }
    const appId = request.openappid?.trim()
    if (!appId) {
      showPageToast('Set a Chrome app ID for this shortcut')
      return true
    }
    try {
      await browser.management.launchApp(appId)
    } catch {
      showPageToast(`No installed Chrome app with ID "${appId}"`)
    }
    return true
  },

  // -- Misc --
  togglebookmark: async (request) => {
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    if (!tab.url?.trim()) {
      showPageToast('This tab has no URL to bookmark')
      return true
    }
    const existing = await browser.bookmarks.search({ url: tab.url })
    if (existing.length > 0) {
      for (const bookmark of existing) await browser.bookmarks.remove(bookmark.id)
      showPageToast(existing.length > 1 ? `✓ ${existing.length} bookmarks removed` : '✓ Bookmark removed')
    } else {
      await browser.bookmarks.create({
        title: tab.title,
        url: tab.url,
        ...(request.bookmarkFolderId ? { parentId: request.bookmarkFolderId } : {}),
      })
      showPageToast('✓ Bookmarked')
    }
    return true
  },

  openincognito: async () => {
    if (!await canOpenPrivateWindow()) return true
    const [tab] = await browser.tabs.query({ currentWindow: true, active: true })
    await browser.windows.create({ url: tab.url, incognito: true, state: 'maximized' })
    return true
  },

  // -- Insert text --
  inserttext: async (request) => {
    if (request.inserttext) {
      const results = await executeScript((text: string) => {
        const el = document.activeElement
        // Buttons, selects, checkboxes etc. also have `value`; only edit text-entry controls
        const textInputTypes = ['text', 'search', 'url', 'tel', 'email', 'password', 'number']
        if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && textInputTypes.includes(el.type))) {
          // The prototype setter below ignores readonly, so refuse fields the user couldn't type into
          if (el.readOnly || el.disabled) return false
          // execCommand fires a native input event that controlled inputs (React) see, and keeps undo working
          if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) return true
          const start = el.selectionStart ?? el.value.length
          const end = el.selectionEnd ?? el.value.length
          const newValue = el.value.slice(0, start) + text + el.value.slice(end)
          // Use the prototype setter so value trackers patched onto the instance (React) see a change
          let proto = Object.getPrototypeOf(el)
          let setter: ((v: string) => void) | undefined
          while (proto && !setter) {
            setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
            proto = Object.getPrototypeOf(proto)
          }
          if (setter) setter.call(el, newValue)
          else el.value = newValue
          // Inputs like type="email" have no selection API; setting it throws
          if (el.selectionStart !== null) el.selectionStart = el.selectionEnd = start + text.length
          el.dispatchEvent(new Event('input', { bubbles: true }))
          return true
        } else if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable) {
          document.execCommand('insertText', false, text)
          return true
        }
        return false
      }, [request.inserttext])
      // Only an explicit false means no text field was focused; no result means the script couldn't run
      if (results?.[0]?.result === false) {
        showPageToast('Click into a text field to insert text')
      }
    } else {
      await showPageToast('Set the text to insert for this shortcut')
    }
    return true
  },

  // -- Focus input --
  focusinput: async () => {
    const results = await executeScript(() => {
      const skippedTypes = ['hidden', 'checkbox', 'radio', 'submit', 'button', 'image', 'file', 'reset', 'range', 'color']
      const inputSelector = 'input' + skippedTypes.map((t) => `:not([type=${t}])`).join('') + ':not(:disabled):not([readonly])'
      const selector = `${inputSelector}, textarea:not(:disabled):not([readonly]), [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]`
      const elements = document.querySelectorAll<HTMLElement>(selector)
      for (const el of elements) {
        const rect = el.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
          el.focus()
          // Hidden, inert or otherwise unfocusable elements silently ignore focus()
          const active = document.activeElement
          if (active && (active === el || el.contains(active))) return true
        }
      }
      return false
    })
    if (!results?.[0]?.result) {
      showPageToast('No text input found on page')
    }
    return true
  },

  // -- Disable (no-op) --
  disable: () => true,

  // -- Video controls --
  videoplaypause: () => videoAction('playpause'),
  videomute: () => videoAction('mute'),
  videofullscreen: () => videoAction('fullscreen'),
  videospeedup: () => videoSpeedAction('speedup'),
  videospeeddown: () => videoSpeedAction('speeddown'),
  videospeedreset: () => videoSpeedAction('speedreset', '✓ Speed reset to 1×'),
  videoskipforward: () => videoAction('skipforward'),
  videoskipback: () => videoAction('skipback'),

  // -- Search providers --
  searchyoutube: () => searchSelection((q) => `https://www.youtube.com/results?search_query=${q}`),
  searchwikipedia: () => searchSelection((q) => `https://en.wikipedia.org/w/index.php?search=${q}`),
  searchgithub: () => searchSelection((q) => `https://github.com/search?q=${q}&type=repositories`),
}

actionHandlers.lastusedtab = async () => { await switchToLastUsedTab(); return true }
actionHandlers.capturescreenshot = async () => { await captureScreenshot(); return true }
actionHandlers.capturefullsizescreenshot = async () => { await captureScreenshot({ fullsize: true }); return true }
actionHandlers.forcecapturefullsizescreenshot = async () => { await captureScreenshot({ fullsize: true, force: true }); return true }
actionHandlers.buttonnexttab = async request => {
  if (request.button) {
    await executeScript((selector: string) => document.querySelector<HTMLElement>(selector)?.click(), [request.button])
  }
  await selectTab('next')
  return true
}

// -- Macro (chained actions) --
const USER_SCRIPTS_REQUIRED_MESSAGE =
  'Allow User Scripts in the Shortkeys extension details to run JavaScript steps, then save your shortcuts again.'

async function isUserScriptRegistered(): Promise<boolean> {
  try {
    const scripts = await chrome.userScripts?.getScripts({ ids: [USER_SCRIPT_ID] })
    return !!scripts?.length
  } catch {
    return false
  }
}

actionHandlers.macro = async (request) => {
  const steps = request.macroSteps
  if (!steps || steps.length === 0) return true

  const capped = steps.slice(0, MAX_MACRO_STEPS)
  for (const [stepIndex, step] of capped.entries()) {
    if (!step.action || step.action === 'macro') continue
    const stepRequest: ActionRequest = { key: request.key, action: step.action, ...copyActionParameters(step.action, step) }
    if (!IS_FIREFOX && step.action === 'openbookmark' && request.id) stepRequest.handlerId = macroStepHandlerId(request.id, stepIndex)
    if (step.delay && step.delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, step.delay))
    }

    if (step.action === 'javascript' ||
      (IS_FIREFOX && step.action === 'openbookmark' && await getFirefoxScriptCode(step.action, step))) {
      // Run the JS step's code: Firefox executes it directly, Chrome via the MAIN-world user script
      const code = IS_FIREFOX ? await getFirefoxScriptCode(step.action, step) : step.code || ''
      if (code) {
        if (IS_FIREFOX) {
          const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
          if (tab?.id === undefined) throw new Error('No active tab is available for this script.')
          await executeFirefoxUserScript(tab.id, request, stepIndex)
        } else if (request.id && await isUserScriptRegistered()) {
          // The MAIN-world user script holds the step's code; MV3's isolated-world CSP blocks eval.
          await executeScript(
            (id: string) => document.dispatchEvent(new CustomEvent('shortkeys_js_run', { detail: id })),
            [macroStepHandlerId(request.id, stepIndex)],
          )
        } else {
          await showPageToast(USER_SCRIPTS_REQUIRED_MESSAGE)
        }
      }
    } else {
      await handleAction(step.action, stepRequest)
    }
  }
  return true
}


// Register snippet-based actions
for (const snippet of JS_SNIPPETS) {
  actionHandlers['script-' + snippet.id] = async () => {
    await executeScript(snippet.run)
    return true
  }
}

/**
 * Handle an action by looking it up in the action registry.
 * Returns true if the action was handled, false otherwise.
 */
export async function handleAction(action: string, request: KeySetting = {} as KeySetting): Promise<boolean> {
  if (!await hasFirefoxDataConsent(getActionDataTypes(action))) {
    throw new Error('Allow data transmission in Shortkeys settings before running this action.')
  }
  if (IS_FIREFOX && action === 'javascript') {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    if (tab?.id === undefined) throw new Error('No active tab is available for this script.')
    await executeFirefoxUserScript(tab.id, request)
    return true
  }
  if (CONTENT_SCRIPT_ACTIONS.includes(action)) {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    if (tab?.id === undefined) throw new Error('No active tab is available for this action.')
    await browser.tabs.sendMessage(tab.id, { ...request, action })
    return true
  }
  const handler = actionHandlers[action]
  if (handler) {
    return handler(request)
  }
  return false
}

export { selectTab, CONTENT_SCRIPT_ACTIONS, MAX_MACRO_STEPS }
