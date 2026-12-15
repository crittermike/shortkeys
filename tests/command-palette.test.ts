import { describe, expect, it } from 'vitest'
import { getPaletteItems, isPaletteAction, stepPaletteIndex } from '../src/utils/command-palette'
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

  it('clamps arrow navigation at both ends by default', () => {
    expect(stepPaletteIndex(0, -1, 5)).toBe(0)
    expect(stepPaletteIndex(4, 1, 5)).toBe(4)
    expect(stepPaletteIndex(2, 1, 5)).toBe(3)
    expect(stepPaletteIndex(0, 1, 0)).toBe(0)
  })

  it('wraps arrow navigation at both ends when enabled', () => {
    expect(stepPaletteIndex(0, -1, 5, true)).toBe(4)
    expect(stepPaletteIndex(4, 1, 5, true)).toBe(0)
    expect(stepPaletteIndex(2, -1, 5, true)).toBe(1)
    expect(stepPaletteIndex(0, -1, 0, true)).toBe(0)
  })
})
