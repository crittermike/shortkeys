import { describe, it, expect } from 'vitest'
import { formatKeyParts } from '../src/utils/format-key'

describe('formatKeyParts', () => {
  it('keeps a single combo as one step', () => {
    expect(formatKeyParts('shift+a')).toEqual([['shift', 'a']])
  })

  it('splits multi-key sequences into steps', () => {
    expect(formatKeyParts('ctrl+k ctrl+s')).toEqual([['ctrl', 'k'], ['ctrl', 's']])
    expect(formatKeyParts('g g')).toEqual([['g'], ['g']])
  })

  it('ignores extra whitespace between steps', () => {
    expect(formatKeyParts('  g   i ')).toEqual([['g'], ['i']])
  })
})
