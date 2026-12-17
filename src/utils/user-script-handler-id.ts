/**
 * IDs the MAIN-world user script registers handlers under and `shortkeys_js_run` events carry.
 * Shortcut IDs are arbitrary (imports keep them), so both kinds are JSON-encoded tuples: a
 * shortcut with ID `m:0` can never share a handler with step 0 of the macro `m`.
 */
export function shortcutHandlerId(shortcutId: string | undefined): string {
  return JSON.stringify([shortcutId])
}

/** Handler ID for a macro step (JavaScript or bookmarklet) in the MAIN-world user script. */
export function macroStepHandlerId(shortcutId: string, stepIndex: number): string {
  return JSON.stringify([shortcutId, stepIndex])
}
