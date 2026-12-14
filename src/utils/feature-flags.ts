/**
 * Minimal feature flags for extension pages (options, popup).
 *
 * Every flag defaults to off, which keeps today's behavior. To try a flag,
 * open the extension page's DevTools console and run:
 *   localStorage.setItem('shortkeys-flag-<name>', 'on')
 * Use 'off' or removeItem to turn it back off. Extension pages share one
 * origin, so the override applies to the popup and the options page alike.
 */
export const FEATURE_FLAGS = {
  /** Popup arrow keys wrap from the last result to the first and back. */
  'popup-wrap-navigation': false,
  /** Popup footer "New" and "Settings" render as keyboard-focusable buttons. */
  'popup-footer-buttons': false,
  /** Popup search and results expose combobox/listbox semantics to screen readers. */
  'popup-aria-results': false,
  /** Popup "no matches" state offers a button that opens quick-add. */
  'popup-empty-create': false,
  /** Shortcut recorder: stopping without pressing a key restores the previous shortcut instead of leaving it blank. */
  'recorder-restore-on-cancel': false,
  /** Options page: "/" focuses the shortcut filter and Escape clears it. */
  'options-slash-search': false,
  /** Options page: icon-only filter-clear and group collapse buttons get accessible names. */
  'options-aria-labels': false,
  /** Options page: the shortcut filter also matches group names (e.g. an imported pack). */
  'options-search-groups': false,
  /** Options page: while the filter is active, collapsed groups expand to show their matches. */
  'options-search-expand-groups': false,
  /** Popup follows the theme chosen on the options page (or the OS preference) instead of always light. */
  'popup-dark-theme': false,
  /** Action/parameter pickers (options + popup): open with the current choice highlighted and scrolled into view. */
  'options-picker-current': false,
  /** Options page: on/off toggle switches expose role="switch", their on/off state and a name to screen readers. */
  'options-aria-switches': false,
} as const

export type FeatureFlag = keyof typeof FEATURE_FLAGS

export const FLAG_STORAGE_PREFIX = 'shortkeys-flag-'

export function isFeatureEnabled(flag: FeatureFlag, storage?: Pick<Storage, 'getItem'>): boolean {
  let override: string | null = null
  try {
    // Resolved here because reading globalThis.localStorage can itself throw.
    const source = storage ?? globalThis.localStorage
    override = source?.getItem(FLAG_STORAGE_PREFIX + flag) ?? null
  } catch {
    // Storage can throw when access is blocked; fall back to the default.
  }
  if (override === 'on') return true
  if (override === 'off') return false
  return FEATURE_FLAGS[flag]
}
