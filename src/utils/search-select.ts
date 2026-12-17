/** Index to highlight when the action picker opens, preferring the current value. */
export function initialHighlightIndex(
  options: ReadonlyArray<{ value: string }>,
  currentValue: string,
): number {
  if (!currentValue) return 0
  return Math.max(0, options.findIndex((o) => o.value === currentValue))
}
