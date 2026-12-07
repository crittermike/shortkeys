import { describe, it, expect } from 'vitest'
import { filterClearAttrs, groupCollapseAttrs } from '../src/utils/options-aria'

describe('options aria helpers', () => {
  it('add nothing while the flag is off', () => {
    expect(filterClearAttrs(false)).toEqual({})
    expect(groupCollapseAttrs(false, 'Vim', false)).toEqual({})
  })

  it('name the filter clear button', () => {
    expect(filterClearAttrs(true)).toEqual({ 'aria-label': 'Clear filter', title: 'Clear filter' })
  })

  it('name the group toggle and report its expanded state', () => {
    expect(groupCollapseAttrs(true, 'Vim', false)).toEqual({
      'aria-label': 'Collapse group "Vim"', 'aria-expanded': 'true', title: 'Collapse group "Vim"',
    })
    expect(groupCollapseAttrs(true, 'Vim', true)).toEqual({
      'aria-label': 'Expand group "Vim"', 'aria-expanded': 'false', title: 'Expand group "Vim"',
    })
  })
})
