/**
 * Split a stored shortcut into the chips to render. Multi-key sequences are
 * stored space-separated (e.g. "ctrl+k ctrl+s"), so each step becomes its own
 * group of chips.
 */
export function formatKeyParts(key: string): string[][] {
  return key.trim().split(/\s+/).filter(Boolean).map((step) => step.split('+').map((p) => p.trim()))
}
