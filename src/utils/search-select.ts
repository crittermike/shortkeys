/**
 * Index to highlight when the action picker opens. With `startAtCurrent`,
 * the current value is highlighted so Enter keeps it and the list opens
 * scrolled to it; otherwise (or when no option matches) the first option.
 */
export function initialHighlightIndex(
  options: ReadonlyArray<{ value: string }>,
  currentValue: string,
  startAtCurrent: boolean,
): number {
  if (!startAtCurrent || !currentValue) return 0
  return Math.max(0, options.findIndex((o) => o.value === currentValue))
}
