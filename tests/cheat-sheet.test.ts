import { describe, expect, it } from 'vitest'
import { getCheatSheetSections } from '@/utils/cheat-sheet'

describe('getCheatSheetSections', () => {
  it('returns one unnamed section when every shortcut is in the same group', () => {
    const sections = getCheatSheetSections([
      { key: 'j', action: 'scrolldown', group: 'Vim' },
      { key: 'k', action: 'scrollup', group: 'Vim' },
    ])
    expect(sections).toEqual([{ name: null, keys: [expect.objectContaining({ key: 'j' }), expect.objectContaining({ key: 'k' })] }])
  })

  it('returns no sections when nothing is active', () => {
    expect(getCheatSheetSections([{ key: 'j', action: 'scrolldown', enabled: false }, { key: '', action: 'scrollup' }])).toEqual([])
  })

  it('groups by group name with My Shortcuts first, then groups in first-seen order', () => {
    const sections = getCheatSheetSections([
      { key: 'g', action: 'top', group: 'YouTube' },
      { key: 'j', action: 'scrolldown', group: 'Vim' },
      { key: 't', action: 'newtab' },
      { key: 'p', action: 'pause', group: 'YouTube' },
      { key: 'w', action: 'closetab', group: '  ' },
    ])
    expect(sections.map((s) => [s.name, s.keys.map((k) => k.key)])).toEqual([
      ['My Shortcuts', ['t', 'w']],
      ['YouTube', ['g', 'p']],
      ['Vim', ['j']],
    ])
  })

  it('leaves out disabled and incomplete shortcuts and the groups they empty', () => {
    const sections = getCheatSheetSections([
      { key: 'j', action: 'scrolldown' },
      { key: 'k', action: 'scrollup', group: 'Vim', enabled: false },
      { key: 'x', action: '', group: 'Other' },
    ])
    expect(sections).toEqual([{ name: null, keys: [expect.objectContaining({ key: 'j' })] }])
  })
})
