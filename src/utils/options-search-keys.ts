/**
 * Whether a keydown should move focus to the options page filter box.
 * `filterVisible` must be false when the filter is hidden (another tab is shown),
 * so the key is left to the browser (e.g. Firefox Quick Find).
 */
export function isFilterFocusKey(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'defaultPrevented' | 'target'>,
  filterVisible = true,
): boolean {
  if (!filterVisible || e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false
  const target = e.target as HTMLElement | null
  if (!target) return true
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return false
  return !target.closest?.('[contenteditable="true"], [role="textbox"], [role="combobox"], [role="searchbox"], .cm-editor')
}
