import { describe, it, expect } from 'vitest'
import { initialHighlightIndex } from '../src/utils/search-select'

const options = [{ value: 'scrolldown' }, { value: 'newtab' }, { value: 'closetab' }]

describe('initialHighlightIndex', () => {
  it('starts at the current value when one is available', () => {
    expect(initialHighlightIndex(options, 'closetab')).toBe(2)
  })

  it('falls back to the first option for an empty or unknown value', () => {
    expect(initialHighlightIndex(options, '')).toBe(0)
    expect(initialHighlightIndex(options, 'removed-action')).toBe(0)
    expect(initialHighlightIndex([], 'newtab')).toBe(0)
  })
})
