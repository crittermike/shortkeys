import { describe, it, expect } from 'vitest'
import { initialHighlightIndex, matchesSearch } from '../src/utils/search-select'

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

describe('matchesSearch', () => {
  const closeTab = { group: 'Tabs', label: 'Close tab', sublabel: 'Closes the current tab' }

  it('matches every word in any order', () => {
    expect(matchesSearch(closeTab, 'tab close')).toBe(true)
    expect(matchesSearch(closeTab, '  CLOSE   tab ')).toBe(true)
  })

  it('matches words across the label, group and sublabel', () => {
    expect(matchesSearch(closeTab, 'tabs current')).toBe(true)
    expect(matchesSearch({ group: 'Scrolling', label: 'Scroll down' }, 'down scrolling')).toBe(true)
  })

  it('rejects when any word is missing', () => {
    expect(matchesSearch(closeTab, 'close window')).toBe(false)
  })

  it('matches everything for a blank query', () => {
    expect(matchesSearch(closeTab, '   ')).toBe(true)
  })
})
