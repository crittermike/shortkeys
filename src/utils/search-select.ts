/** Index to highlight when the action picker opens, preferring the current value. */
export function initialHighlightIndex(
  options: ReadonlyArray<{ value: string }>,
  currentValue: string,
): number {
  if (!currentValue) return 0
  return Math.max(0, options.findIndex((o) => o.value === currentValue))
}

/** True when every search word appears in the option's label, group or sublabel, in any order. */
export function matchesSearch(
  option: { group: string; label: string; sublabel?: string },
  query: string,
): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const text = [option.label, option.group, option.sublabel ?? ''].join(' ').toLowerCase()
  return words.every((word) => text.includes(word))
}
