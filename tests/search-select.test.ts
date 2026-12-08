import { describe, it, expect } from 'vitest'
import { initialHighlightIndex } from '../src/utils/search-select'

const options = [{ value: 'scrolldown' }, { value: 'newtab' }, { value: 'closetab' }]

describe('initialHighlightIndex', () => {
  it('starts at the first option when the flag is off', () => {
    expect(initialHighlightIndex(options, 'closetab', false)).toBe(0)
  })

  it('starts at the current value when the flag is on', () => {
    expect(initialHighlightIndex(options, 'closetab', true)).toBe(2)
  })

  it('falls back to the first option for an empty or unknown value', () => {
    expect(initialHighlightIndex(options, '', true)).toBe(0)
    expect(initialHighlightIndex(options, 'removed-action', true)).toBe(0)
    expect(initialHighlightIndex([], 'newtab', true)).toBe(0)
  })
})
