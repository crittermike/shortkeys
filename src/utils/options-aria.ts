/**
 * Accessible names for icon-only controls on the options page.
 */
export function filterClearAttrs(): Record<string, string> {
  return { 'aria-label': 'Clear filter', title: 'Clear filter' }
}

export function groupCollapseAttrs(group: string, collapsed: boolean): Record<string, string> {
  const label = `${collapsed ? 'Expand' : 'Collapse'} group "${group}"`
  return { 'aria-label': label, 'aria-expanded': String(!collapsed), title: label }
}

/** Name and on/off state for a text-less toggle switch button. */
export function switchAttrs(label: string, on: boolean): Record<string, string> {
  return { role: 'switch', 'aria-checked': String(on), 'aria-label': label }
}

/** Per-card name for a shortcut's enable switch, so a list of switches stays distinguishable. */
export function enableSwitchLabel(label?: string, key?: string): string {
  const name = label?.trim() || key?.trim()
  return name ? `Enable "${name}"` : 'Enable shortcut'
}

/** Name and platform-correct keyboard hint for the header undo/redo buttons (⌘ on macOS, Ctrl elsewhere). */
export function historyButtonAttrs(kind: 'undo' | 'redo', mac: boolean): Record<string, string> {
  const name = kind === 'undo' ? 'Undo' : 'Redo'
  const keys = mac ? (kind === 'undo' ? '⌘Z' : '⇧⌘Z') : (kind === 'undo' ? 'Ctrl+Z' : 'Ctrl+Shift+Z')
  return { 'aria-label': name, title: `${name} (${keys})` }
}
