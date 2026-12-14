import { describe, it, expect } from 'vitest'
import { filterClearAttrs, groupCollapseAttrs, switchAttrs, enableSwitchLabel } from '../src/utils/options-aria'

describe('options aria helpers', () => {
  it('add nothing while the flag is off', () => {
    expect(filterClearAttrs(false)).toEqual({})
    expect(groupCollapseAttrs(false, 'Vim', false)).toEqual({})
    expect(switchAttrs(false, 'Smooth scrolling', true)).toEqual({})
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

  it('expose toggle switches as named switches with their on/off state', () => {
    expect(switchAttrs(true, 'Smooth scrolling', true)).toEqual({
      role: 'switch', 'aria-checked': 'true', 'aria-label': 'Smooth scrolling',
    })
    expect(switchAttrs(true, 'Active in form inputs', false)).toEqual({
      role: 'switch', 'aria-checked': 'false', 'aria-label': 'Active in form inputs',
    })
  })

  it('name each enable switch after its shortcut', () => {
    expect(enableSwitchLabel('Scroll down', 'j')).toBe('Enable "Scroll down"')
    expect(enableSwitchLabel('  ', 'ctrl+b')).toBe('Enable "ctrl+b"')
    expect(enableSwitchLabel(undefined, '')).toBe('Enable shortcut')
  })
})
