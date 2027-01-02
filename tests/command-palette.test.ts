import { describe, expect, it } from 'vitest'
import { getPaletteItems, getQuickAddKeyWarnings, isPaletteAction, stepPaletteIndex } from '../src/utils/command-palette'
import type { KeySetting } from '../src/utils/url-matching'

describe('command palette', () => {
  it('exposes zero-config actions even without native browser commands', () => {
    const actions = getPaletteItems([], '', {}).map(item => item.action)
    expect(actions).toContain('onlytab')
    expect(actions).toContain('movetabtonewwindow')
    expect(actions).toContain('lastusedtab')
    expect(actions).toContain('script-qr-code')
    expect(actions).not.toContain('openurl')
    expect(actions).not.toContain('javascript')
    expect(actions).not.toContain('macro')
    expect(actions).not.toContain('disable')
  })

  it('puts configured shortcuts first without duplicating built-ins', () => {
    const keys: KeySetting[] = [{ id: 'saved', key: 'a', action: 'onlytab', label: 'Focus' }]
    const items = getPaletteItems(keys, 'https://example.com', {})
    expect(items[0].id).toBe('saved')
    expect(items.filter(item => item.action === 'onlytab')).toHaveLength(1)
  })

  it('does not bypass disabled, site, or group restrictions with built-ins', () => {
    const keys: KeySetting[] = [
      { id: 'disabled', key: 'a', action: 'newtab', enabled: false },
      { id: 'site', key: 'b', action: 'onlytab', blacklist: 'whitelist', sites: '*allowed.example*' },
      { id: 'group', key: 'c', action: 'movetabtonewwindow', group: 'Work' },
    ]
    const items = getPaletteItems(keys, 'https://blocked.example', { Work: { activateOn: 'allowed.example' } })
    expect(items.some(item => ['newtab', 'onlytab', 'movetabtonewwindow'].includes(item.action))).toBe(false)
    expect(getPaletteItems(keys, 'https://allowed.example', { Work: { activateOn: 'allowed.example' } }).slice(0, 2).map(item => item.id)).toEqual(['site', 'group'])
  })

  it('searches keys, custom labels, action names, descriptions and categories', () => {
    const keys: KeySetting[] = [{ id: 'saved', key: 'ctrl+alt+x', action: 'onlytab', label: 'Focus workspace' }]
    for (const query of ['ctrl+alt+x', 'focus workspace', 'onlytab', 'Close other tabs']) {
      expect(getPaletteItems(keys, '', {}, query).some(item => item.id === 'saved')).toBe(true)
    }
    expect(getPaletteItems([], '', {}, 'Scrolling').length).toBeGreaterThan(0)
    expect(getPaletteItems([], '', {}, 'immediately to the right').map(item => item.action)).toContain('newtabright')
    expect(isPaletteAction('not-an-action')).toBe(false)
  })

  it('matches every query word in any order and across fields', () => {
    expect(getPaletteItems([], '', {}, 'google search').map(item => item.action)).toContain('searchgoogle')
    expect(getPaletteItems([], '', {}, '  tab   close ').map(item => item.action)).toContain('closetab')
    const keys: KeySetting[] = [{ id: 'saved', key: 'ctrl+alt+x', action: 'onlytab', label: 'Focus workspace' }]
    expect(getPaletteItems(keys, '', {}, 'workspace ctrl+alt+x').map(item => item.id)).toEqual(['saved'])
    expect(getPaletteItems([], '', {}, 'google wikipedia')).toEqual([])
  })

  it('ranks items containing the whole phrase ahead of scattered word matches', () => {
    const results = getPaletteItems([], '', {}, 'Close other tabs').map(item => item.action)
    expect(results[0]).toBe('onlytab')
    expect(results).toContain('closeduplicatetabs')
    // copypagetitle precedes copytitleurl in the registry, so this fails without phrase ranking.
    const copy = getPaletteItems([], '', {}, 'Copy title').map(item => item.action)
    expect(copy.indexOf('copytitleurl')).toBeGreaterThanOrEqual(0)
    expect(copy.indexOf('copytitleurl')).toBeLessThan(copy.indexOf('copypagetitle'))
  })

  it('labels unlabeled shortcuts with the registry label, or the raw action when unknown', () => {
    const keys: KeySetting[] = [
      { id: 'known', key: 'a', action: 'newtab' },
      { id: 'unknown', key: 'b', action: 'not-an-action' },
    ]
    const items = getPaletteItems(keys, '', {})
    expect(items.find(item => item.id === 'known')?.label).toBe('New tab')
    expect(items.find(item => item.id === 'unknown')?.label).toBe('not-an-action')
  })

  it('gives shortcuts without an id (v4 data) a positional palette id', () => {
    const keys = [
      { id: 'first', key: 'a', action: 'newtab' },
      { key: 'b', action: 'onlytab' },
    ] as KeySetting[]
    const items = getPaletteItems(keys, '', {})
    expect(items[1]).toMatchObject({ id: 'shortcut:1', action: 'onlytab' })
  })

  it('wraps arrow navigation at both ends', () => {
    expect(stepPaletteIndex(0, -1, 5)).toBe(4)
    expect(stepPaletteIndex(4, 1, 5)).toBe(0)
    expect(stepPaletteIndex(2, 1, 5)).toBe(3)
    expect(stepPaletteIndex(0, 1, 0)).toBe(0)
    expect(stepPaletteIndex(2, -1, 5)).toBe(1)
  })
})

describe('getQuickAddKeyWarnings', () => {
  const keys: KeySetting[] = [
    { id: 'a', key: 'ctrl+shift+k', action: 'closetab', label: 'Close it' },
    { id: 'b', key: 'alt+j', action: 'newtab' },
  ]

  it('names the saved shortcuts that already use the key, in any modifier order', () => {
    expect(getQuickAddKeyWarnings('shift+ctrl+k', keys, false)).toEqual(['Already used by "Close it".'])
    expect(getQuickAddKeyWarnings('alt+j', keys, false)).toEqual(['Already used by "New tab".'])
  })

  it('warns about browser defaults for the current platform', () => {
    const [warning] = getQuickAddKeyWarnings('ctrl+t', [], false)
    expect(warning).toMatch(/^Browser shortcut conflict:/)
    expect(getQuickAddKeyWarnings('ctrl+t', [], true)).toEqual([])
  })

  it('flags site-limited shortcuts, since quick-add shortcuts run on every site, and skips empty or unused keys', () => {
    const siteOnly: KeySetting[] = [{ id: 'c', key: 'alt+q', action: 'newtab', blacklist: 'whitelist', sites: '*example.com*' }]
    expect(getQuickAddKeyWarnings('alt+q', siteOnly, false)).toEqual(['Already used by "New tab".'])
    expect(getQuickAddKeyWarnings('', keys, false)).toEqual([])
    expect(getQuickAddKeyWarnings('alt+x', keys, false)).toEqual([])
  })
})
