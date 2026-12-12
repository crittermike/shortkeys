import { readFileSync } from 'fs'
import path from 'path'

/**
 * Reads the command keys (e.g. `01-newtab`) declared in the `commands` block of wxt.config.ts,
 * so tests check the real manifest instead of a hand-maintained copy.
 */
export function getManifestCommandKeys(): string[] {
  const source = readFileSync(path.resolve(__dirname, '../wxt.config.ts'), 'utf8')
  const start = source.indexOf('commands: {')
  if (start === -1) throw new Error('No commands block found in wxt.config.ts')

  let depth = 0
  let end = -1
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}' && --depth === 0) { end = i; break }
  }
  if (end === -1) throw new Error('Unterminated commands block in wxt.config.ts')

  return [...source.slice(start, end).matchAll(/^\s*'([^']+)'\s*:/gm)].map((m) => m[1])
}

/** The action each manifest command runs, derived the same way as background.ts: `command.split('-')[1]`. */
export function getManifestCommandActions(): { command: string; action: string }[] {
  return getManifestCommandKeys().map((command) => ({ command, action: command.split('-')[1] }))
}
