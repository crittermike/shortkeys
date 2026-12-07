/**
 * Accessible names for icon-only controls on the options page.
 * Each helper returns no attributes when disabled so today's markup is unchanged.
 */
export function filterClearAttrs(enabled: boolean): Record<string, string> {
  return enabled ? { 'aria-label': 'Clear filter', title: 'Clear filter' } : {}
}

export function groupCollapseAttrs(enabled: boolean, group: string, collapsed: boolean): Record<string, string> {
  if (!enabled) return {}
  const label = `${collapsed ? 'Expand' : 'Collapse'} group "${group}"`
  return { 'aria-label': label, 'aria-expanded': String(!collapsed), title: label }
}
