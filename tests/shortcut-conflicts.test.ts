import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  normalizeKey,
  getBrowserConflict,
  detectConflicts,
  formatBrowserConflictMessage,
  getDefaultsForPlatform,
  getSitePatterns,
  couldSiteFiltersOverlap,
  isMacOS,
} from '../src/utils/shortcut-conflicts'
import type { KeySetting } from '../src/utils/url-matching'

describe('normalizeKey', () => {
  it('lowercases all parts', () => {
    expect(normalizeKey('Ctrl+Shift+A')).toBe('ctrl+shift+a')
  })

  it('sorts modifier keys alphabetically', () => {
    expect(normalizeKey('shift+ctrl+a')).toBe('ctrl+shift+a')
    expect(normalizeKey('alt+shift+ctrl+x')).toBe('alt+ctrl+shift+x')
  })

  it('preserves non-modifier key at end', () => {
    expect(normalizeKey('ctrl+alt+delete')).toBe('alt+ctrl+delete')
  })

  it('handles single key (no modifiers)', () => {
    expect(normalizeKey('a')).toBe('a')
    expect(normalizeKey('F12')).toBe('f12')
  })

  it('handles meta/command modifier', () => {
    expect(normalizeKey('meta+t')).toBe('meta+t')
    expect(normalizeKey('command+shift+k')).toBe('meta+shift+k')
  })

  it('maps option → alt', () => {
    expect(normalizeKey('option+t')).toBe('alt+t')
    expect(normalizeKey('meta+option+i')).toBe('alt+meta+i')
    expect(normalizeKey('command+option+i')).toBe('alt+meta+i')
  })

  it('trims whitespace', () => {
    expect(normalizeKey('  ctrl+a  ')).toBe('ctrl+a')
  })

  it('returns empty string for empty input', () => {
    expect(normalizeKey('')).toBe('')
  })

  it('resolves mod per platform, matching Mousetrap', () => {
    expect(normalizeKey('mod+k', true)).toBe('meta+k')
    expect(normalizeKey('mod+k', false)).toBe('ctrl+k')
    expect(normalizeKey('g mod+shift+k', false)).toBe('g ctrl+shift+k')
  })

  it('maps escape to esc and return to enter', () => {
    expect(normalizeKey('escape')).toBe('esc')
    expect(normalizeKey('shift+return')).toBe('shift+enter')
  })

  it('sorts modifiers within each sequence step only', () => {
    expect(normalizeKey('g shift+ctrl+a')).toBe('g ctrl+shift+a')
    expect(normalizeKey('g ctrl+shift+a')).toBe('g ctrl+shift+a')
    expect(normalizeKey('shift+g ctrl+a')).toBe('shift+g ctrl+a')
    expect(normalizeKey('  g   Shift+Ctrl+A ')).toBe('g ctrl+shift+a')
  })
})

describe('getDefaultsForPlatform', () => {
  it('returns ctrl-based defaults for Windows/Linux', () => {
    const defaults = getDefaultsForPlatform(false)
    expect(defaults['ctrl+t']).toBe('Open new tab')
    expect(defaults['ctrl+w']).toBe('Close current tab')
    expect(defaults['ctrl+a']).toBe('Select all')
    // Should NOT have meta shortcuts
    expect(defaults['meta+t']).toBeUndefined()
    expect(defaults['meta+q']).toBeUndefined()
  })

  it('returns meta-based defaults for macOS', () => {
    const defaults = getDefaultsForPlatform(true)
    expect(defaults['meta+t']).toBe('Open new tab')
    expect(defaults['meta+w']).toBe('Close current tab')
    expect(defaults['meta+a']).toBe('Select all')
    expect(defaults['meta+q']).toBe('Quit browser')
    // Should NOT have ctrl variants of the same
    expect(defaults['ctrl+t']).toBeUndefined()
    expect(defaults['ctrl+a']).toBeUndefined()
  })

  it('both platforms share universal defaults', () => {
    const mac = getDefaultsForPlatform(true)
    const win = getDefaultsForPlatform(false)
    expect(mac['f12']).toBe('Open developer tools')
    expect(win['f12']).toBe('Open developer tools')
    expect(mac['f5']).toBe('Reload page')
    expect(win['f5']).toBe('Reload page')
  })
})

describe('getBrowserConflict', () => {
  describe('on Windows/Linux', () => {
    it('detects ctrl+t as new tab', () => {
      expect(getBrowserConflict('ctrl+t', false)).toBe('Open new tab')
    })

    it('detects ctrl+w as close tab', () => {
      expect(getBrowserConflict('ctrl+w', false)).toBe('Close current tab')
    })

    it('detects ctrl+a as select all', () => {
      expect(getBrowserConflict('ctrl+a', false)).toBe('Select all')
    })

    it('detects f12 as dev tools', () => {
      expect(getBrowserConflict('f12', false)).toBe('Open developer tools')
    })

    it('normalizes modifier order', () => {
      expect(getBrowserConflict('shift+ctrl+t', false)).toBe('Reopen last closed tab')
    })

    it('does NOT flag meta+t (not a Windows shortcut)', () => {
      expect(getBrowserConflict('meta+t', false)).toBeNull()
    })

    it('returns null for non-conflicting shortcuts', () => {
      expect(getBrowserConflict('ctrl+shift+k', false)).toBeNull()
      expect(getBrowserConflict('alt+z', false)).toBeNull()
    })
  })

  describe('on macOS', () => {
    it('detects meta+t as new tab', () => {
      expect(getBrowserConflict('meta+t', true)).toBe('Open new tab')
    })

    it('detects meta+w as close tab', () => {
      expect(getBrowserConflict('meta+w', true)).toBe('Close current tab')
    })

    it('detects meta+q as quit browser', () => {
      expect(getBrowserConflict('meta+q', true)).toBe('Quit browser')
    })

    it('does NOT flag ctrl+a (not a Mac browser shortcut)', () => {
      expect(getBrowserConflict('ctrl+a', true)).toBeNull()
    })

    it('does NOT flag ctrl+t (not a Mac browser shortcut)', () => {
      expect(getBrowserConflict('ctrl+t', true)).toBeNull()
    })

    it('detects f12 (universal)', () => {
      expect(getBrowserConflict('f12', true)).toBe('Open developer tools')
    })

    it('returns null for non-conflicting shortcuts', () => {
      expect(getBrowserConflict('ctrl+shift+k', true)).toBeNull()
      expect(getBrowserConflict('alt+z', true)).toBeNull()
    })
  })

  it('returns null for empty key', () => {
    expect(getBrowserConflict('', false)).toBeNull()
    expect(getBrowserConflict('', true)).toBeNull()
  })

  it('is case-insensitive', () => {
    expect(getBrowserConflict('CTRL+T', false)).toBe('Open new tab')
    expect(getBrowserConflict('META+T', true)).toBe('Open new tab')
  })

  describe('all alias forms of meta+alt+i (Mac DevTools) are detected', () => {
    const aliases = [
      'command+option+i',
      'meta+alt+i',
      'command+alt+i',
      'meta+option+i',
      'option+meta+i',
      'alt+command+i',
      'alt+meta+i',
      'option+command+i',
    ]
    for (const alias of aliases) {
      it(`detects ${alias} as Mac DevTools conflict`, () => {
        expect(getBrowserConflict(alias, true)).toBe('Open developer tools')
      })
    }
  })
})

describe('Mousetrap alias handling', () => {
  it('flags mod+t as a browser conflict on every platform', () => {
    expect(getBrowserConflict('mod+t', false)).toBe('Open new tab')
    expect(getBrowserConflict('mod+t', true)).toBe('Open new tab')
  })

  it('flags escape/esc and return/enter as duplicates', () => {
    expect(detectConflicts([{ key: 'escape' } as KeySetting, { key: 'esc' } as KeySetting]).size).toBe(2)
    expect(detectConflicts([{ key: 'shift+return' } as KeySetting, { key: 'shift+enter' } as KeySetting], false).size).toBe(2)
  })

  it('treats mod as ctrl off Mac and meta on Mac for duplicates', () => {
    const dup = (a: string, b: string, mac: boolean) =>
      detectConflicts([{ key: a } as KeySetting, { key: b } as KeySetting], mac).get(0)?.some((c) => c.type === 'duplicate') ?? false
    expect(dup('mod+k', 'ctrl+k', false)).toBe(true)
    expect(dup('mod+k', 'meta+k', false)).toBe(false)
    expect(dup('mod+k', 'meta+k', true)).toBe(true)
    expect(dup('mod+k', 'ctrl+k', true)).toBe(false)
  })
})

describe('detectConflicts', () => {
  it('detects browser conflicts on Windows', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+t', action: 'newtab' },
      { key: 'ctrl+shift+k', action: 'javascript' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.has(0)).toBe(true)
    expect(conflicts.get(0)![0].browserAction).toBe('Open new tab')
    expect(conflicts.get(0)![0].message).toBe(
      'Browser shortcut conflict: Open new tab. The browser may handle this shortcut before Shortkeys can receive it.',
    )
    expect(conflicts.has(1)).toBe(false)
  })

  it('detects browser conflicts on Mac', () => {
    const shortcuts: KeySetting[] = [
      { key: 'meta+t', action: 'newtab' },
      { key: 'ctrl+t', action: 'javascript' },
    ]
    const conflicts = detectConflicts(shortcuts, true)
    // meta+t conflicts on Mac
    expect(conflicts.has(0)).toBe(true)
    expect(conflicts.get(0)![0].browserAction).toBe('Open new tab')
    // ctrl+t does NOT conflict on Mac
    expect(conflicts.has(1)).toBe(false)
  })

  it('detects duplicate shortcuts', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab' },
      { key: 'ctrl+b', action: 'closetab' },
      { key: 'ctrl+shift+k', action: 'javascript' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.has(0)).toBe(true)
    expect(conflicts.has(1)).toBe(true)
    expect(conflicts.has(2)).toBe(false)
    expect(conflicts.get(0)!.find((c) => c.type === 'duplicate')!.duplicateIndices).toEqual([1])
  })

  it('detects duplicates with different modifier order', () => {
    const shortcuts: KeySetting[] = [
      { key: 'shift+ctrl+a', action: 'newtab' },
      { key: 'ctrl+shift+a', action: 'closetab' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.has(0)).toBe(true)
    expect(conflicts.get(0)!.some((c) => c.type === 'duplicate')).toBe(true)
  })

  it('does not flag different sequences whose modifiers sit on different steps', () => {
    const shortcuts: KeySetting[] = [
      { key: 'g ctrl+shift+a', action: 'top' },
      { key: 'shift+g ctrl+a', action: 'bottom' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.get(0)?.some((c) => c.type === 'duplicate') ?? false).toBe(false)
    expect(conflicts.get(1)?.some((c) => c.type === 'duplicate') ?? false).toBe(false)
  })

  it('detects duplicate sequences with different modifier order in a step', () => {
    const shortcuts: KeySetting[] = [
      { key: 'g shift+ctrl+a', action: 'top' },
      { key: 'g ctrl+shift+a', action: 'bottom' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.get(0)!.some((c) => c.type === 'duplicate')).toBe(true)
    expect(conflicts.get(1)!.some((c) => c.type === 'duplicate')).toBe(true)
  })

  it('detects duplicates across command/meta and option/alt aliases', () => {
    const shortcuts: KeySetting[] = [
      { key: 'command+option+i', action: 'newtab' },
      { key: 'meta+alt+i', action: 'closetab' },
      { key: 'alt+command+i', action: 'reload' },
    ]
    const conflicts = detectConflicts(shortcuts, true)
    // All three are the same normalized key — each should flag as a duplicate
    expect(conflicts.has(0)).toBe(true)
    expect(conflicts.get(0)!.some((c) => c.type === 'duplicate')).toBe(true)
    expect(conflicts.has(1)).toBe(true)
    expect(conflicts.get(1)!.some((c) => c.type === 'duplicate')).toBe(true)
    expect(conflicts.has(2)).toBe(true)
    expect(conflicts.get(2)!.some((c) => c.type === 'duplicate')).toBe(true)
  })

  it('can have both browser and duplicate conflicts simultaneously', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+t', action: 'newtab' },
      { key: 'ctrl+t', action: 'closetab' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    const c0 = conflicts.get(0)!
    expect(c0.length).toBe(2)
    expect(c0.some((c) => c.type === 'browser')).toBe(true)
    expect(c0.some((c) => c.type === 'duplicate')).toBe(true)
  })

  it('handles empty key gracefully', () => {
    const shortcuts: KeySetting[] = [
      { key: '', action: 'newtab' },
      { key: 'ctrl+b', action: 'closetab' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.has(0)).toBe(false)
  })

  it('skips whitespace-only keys without flagging them as conflicts or duplicates', () => {
    const shortcuts: KeySetting[] = [
      { key: '   ', action: 'newtab' },
      { key: 'ctrl+t', action: 'closetab' },
      { key: '   ', action: 'reload' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.has(0)).toBe(false)
    expect(conflicts.has(2)).toBe(false)
    expect(conflicts.get(1)).toEqual(detectConflicts([shortcuts[1]], false).get(0))
    expect(conflicts.get(1)!.map((c) => c.type)).toEqual(['browser'])
  })

  it('returns empty map for no conflicts', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+shift+1', action: 'newtab' },
      { key: 'ctrl+shift+2', action: 'closetab' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.size).toBe(0)
  })

  it('detects three-way duplicates', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab' },
      { key: 'ctrl+b', action: 'closetab' },
      { key: 'ctrl+b', action: 'reload' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    const dup = conflicts.get(0)!.find((c) => c.type === 'duplicate')!
    expect(dup.duplicateIndices).toEqual([1, 2])
  })

  it('marks exact duplicates (same key + same action) with exact flag', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab' },
      { key: 'ctrl+b', action: 'newtab' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    const dup = conflicts.get(0)!.find((c) => c.type === 'duplicate')!
    expect(dup.exact).toBe(true)
  })

  it('marks non-exact duplicates (same key, different action) without exact flag', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab' },
      { key: 'ctrl+b', action: 'closetab' },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    const dup = conflicts.get(0)!.find((c) => c.type === 'duplicate')!
    expect(dup.exact).toBe(false)
  })

  it('does NOT flag duplicates when shortcuts have non-overlapping site filters (#739)', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*gmail.com*'] },
      { key: 'ctrl+b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['*github.com*'] },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    // Neither should have duplicate conflicts since they never fire on the same site
    const dup0 = conflicts.get(0)?.find((c) => c.type === 'duplicate')
    const dup1 = conflicts.get(1)?.find((c) => c.type === 'duplicate')
    expect(dup0).toBeUndefined()
    expect(dup1).toBeUndefined()
  })

  it('still flags duplicates when one shortcut has no site filter (#739)', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab' }, // no site filter = everywhere
      { key: 'ctrl+b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['*github.com*'] },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.get(0)?.some((c) => c.type === 'duplicate')).toBe(true)
    expect(conflicts.get(1)?.some((c) => c.type === 'duplicate')).toBe(true)
  })

  it('still flags duplicates when both have overlapping site filters (#739)', () => {
    const shortcuts: KeySetting[] = [
      { key: 'ctrl+b', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*google.com*'] },
      { key: 'ctrl+b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['*google.com*'] },
    ]
    const conflicts = detectConflicts(shortcuts, false)
    expect(conflicts.get(0)?.some((c) => c.type === 'duplicate')).toBe(true)
  })
})

describe('getSitePatterns', () => {
  it('returns null when no blacklist field', () => {
    expect(getSitePatterns({ key: 'a', action: 'newtab' })).toBeNull()
  })

  it('returns null when blacklist is false', () => {
    expect(getSitePatterns({ key: 'a', action: 'newtab', blacklist: false })).toBeNull()
  })

  it('returns null when blacklist is "false"', () => {
    expect(getSitePatterns({ key: 'a', action: 'newtab', blacklist: 'false' })).toBeNull()
  })

  it('returns null when sitesArray is empty', () => {
    expect(getSitePatterns({ key: 'a', action: 'newtab', blacklist: true, sitesArray: [] })).toBeNull()
  })

  it('returns patterns when blacklist is true with sites', () => {
    const result = getSitePatterns({ key: 'a', action: 'newtab', blacklist: true, sitesArray: ['*gmail.com*'] })
    expect(result).toEqual(['*gmail.com*'])
  })

  it('returns patterns when blacklist is "true" with sites', () => {
    const result = getSitePatterns({ key: 'a', action: 'newtab', blacklist: 'true', sitesArray: ['*github.com*'] })
    expect(result).toEqual(['*github.com*'])
  })

  it('filters out empty strings from sitesArray', () => {
    const result = getSitePatterns({ key: 'a', action: 'newtab', blacklist: true, sitesArray: ['*gmail.com*', '', '*github.com*'] })
    expect(result).toEqual(['*gmail.com*', '*github.com*'])
  })

  it('trims patterns and drops whitespace-only lines', () => {
    expect(getSitePatterns({ key: 'a', action: 'newtab', blacklist: true, sites: ' *gmail.com* \r\n  \n*github.com*' }))
      .toEqual(['*gmail.com*', '*github.com*'])
    expect(getSitePatterns({ key: 'a', action: 'newtab', blacklist: true, sitesArray: ['  ', '\t'] })).toBeNull()
  })
})

describe('couldSiteFiltersOverlap', () => {
  it('returns true when neither has site filters', () => {
    const a: KeySetting = { key: 'a', action: 'newtab' }
    const b: KeySetting = { key: 'b', action: 'closetab' }
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
  })

  it('returns true when only one has site filters', () => {
    const a: KeySetting = { key: 'a', action: 'newtab' }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: true, sitesArray: ['*gmail.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
    expect(couldSiteFiltersOverlap(b, a)).toBe(true)
  })

  it('returns false when both have different domain allowlists', () => {
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*gmail.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['*github.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(false)
  })

  it('returns true when both have same domain allowlists', () => {
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*gmail.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['*gmail.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
  })

  it('returns true when allowlists share a domain', () => {
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*gmail.com*', '*youtube.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['*github.com*', '*youtube.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
  })

  it('returns false for completely different domains', () => {
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['https://gmail.com/*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['https://github.com/*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(false)
  })

  it('is conservative with regex patterns', () => {
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['/gmail\.com/'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: 'whitelist', sitesArray: ['/github\.com/'] }
    // Regex patterns are too complex to analyze, so be conservative
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
  })

  it('returns false when allowlist and blocklist target the same domain (mutually exclusive)', () => {
    // "Only on reddit.com" vs "Except reddit.com" = can never both fire
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*reddit.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: true, sitesArray: ['*reddit.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(false)
    expect(couldSiteFiltersOverlap(b, a)).toBe(false)
  })

  it('treats allowlist and blocklist patterns differing only in case as mutually exclusive', () => {
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['GitHub.com'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: true, sitesArray: ['github.com'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(false)
    expect(couldSiteFiltersOverlap(b, a)).toBe(false)
  })

  it('returns true when allowlist and blocklist target different domains', () => {
    // "Only on reddit.com" vs "Except gmail.com" = allowlist fires on reddit, blocklist also fires on reddit
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*reddit.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: true, sitesArray: ['*gmail.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
  })

  it('returns false when allowlist domains are a subset of blocklist domains', () => {
    // "Only on reddit.com" vs "Except reddit.com and gmail.com" = blocklist covers all allowlist domains
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*reddit.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: true, sitesArray: ['*reddit.com*', '*gmail.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(false)
  })

  it('returns true when allowlist has domains not covered by blocklist', () => {
    // "Only on reddit.com and youtube.com" vs "Except reddit.com" = youtube.com not blocked
    const a: KeySetting = { key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: ['*reddit.com*', '*youtube.com*'] }
    const b: KeySetting = { key: 'b', action: 'closetab', blacklist: true, sitesArray: ['*reddit.com*'] }
    expect(couldSiteFiltersOverlap(a, b)).toBe(true)
  })

  describe('subdomains', () => {
    const allow = (p: string): KeySetting => ({ key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: [p] })
    const block = (p: string): KeySetting => ({ key: 'a', action: 'newtab', blacklist: true, sitesArray: [p] })

    it('returns true for a wildcard subdomain vs an exact subdomain of it', () => {
      expect(couldSiteFiltersOverlap(allow('*://*.google.com/*'), allow('https://mail.google.com/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('https://mail.google.com/*'), allow('*://*.google.com/*'))).toBe(true)
    })

    it('returns false for sibling subdomains', () => {
      expect(couldSiteFiltersOverlap(allow('*mail.google.com*'), allow('*docs.google.com*'))).toBe(false)
    })

    it('does not treat a hostname suffix without a dot boundary as a subdomain', () => {
      expect(couldSiteFiltersOverlap(allow('https://notgoogle.com/*'), allow('https://google.com/*'))).toBe(false)
    })

    it('treats a blocklisted parent domain as covering an allowlisted subdomain', () => {
      expect(couldSiteFiltersOverlap(allow('https://mail.google.com/*'), block('*://*.google.com/*'))).toBe(false)
    })

    it('does not treat a blocklisted subdomain as covering an allowlisted parent domain', () => {
      expect(couldSiteFiltersOverlap(allow('*://*.google.com/*'), block('https://mail.google.com/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('*google.com*'), block('*mail.google.com*'))).toBe(true)
    })

    it('does not treat a blocklisted apex host as covering an allowlisted subdomain', () => {
      expect(couldSiteFiltersOverlap(allow('https://mail.google.com/*'), block('https://google.com/*'))).toBe(true)
    })

    it('does not treat a blocklist with a narrower path as covering the allowlist', () => {
      expect(couldSiteFiltersOverlap(allow('https://google.com/*'), block('https://google.com/mail/*'))).toBe(true)
    })

    it('treats a bare domain as covered by a wildcard pattern that matches it', () => {
      expect(couldSiteFiltersOverlap(allow('reddit.com'), block('*reddit.com*'))).toBe(false)
    })

    it('treats a blocklisted bare domain as covering the same domain anywhere in the URL', () => {
      expect(couldSiteFiltersOverlap(allow('*reddit.com*'), block('reddit.com'))).toBe(false)
    })

    it('compares coverage case-insensitively and normalizes bare patterns, like isAllowedSite', () => {
      expect(couldSiteFiltersOverlap(allow('https://example.com/Foo/*'), block('https://example.com/foo/*'))).toBe(false)
      expect(couldSiteFiltersOverlap(allow('https://example.com/*'), block('https://example.com/'))).toBe(false)
    })

    it('treats a trailing wildcard right after the hostname as possibly overlapping', () => {
      expect(couldSiteFiltersOverlap(allow('https://mail.google.co*'), allow('*://mail.google.com/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('https://mail.google.co*'), allow('*://docs.google.com/*'))).toBe(false)
    })

    it('treats a wildcarded hostname label as possibly overlapping', () => {
      expect(couldSiteFiltersOverlap(allow('https://mail.google.co*/*'), allow('https://mail.google.com/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('https://*oogle.com/*'), allow('https://google.com/*'))).toBe(true)
    })

    it('treats a "*." subdomain wildcard as an open start', () => {
      expect(couldSiteFiltersOverlap(allow('https://*.google.co*/*'), allow('https://mail.google.com/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('https://mail.google.com/*'), allow('https://*.google.co*/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('https://*.google.co*/*'), allow('https://notgoogle.com/*'))).toBe(false)
    })

    it('treats a prefix-wildcard host and a suffix-wildcard host as possibly overlapping', () => {
      expect(couldSiteFiltersOverlap(allow('https://mail.google.co*/*'), allow('https://*google.com/*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('https://*google.com/*'), allow('https://mail.google.co*/*'))).toBe(true)
    })
  })

  describe('conservative branches', () => {
    const allow = (p: string): KeySetting => ({ key: 'a', action: 'newtab', blacklist: 'whitelist', sitesArray: [p] })
    const block = (p: string): KeySetting => ({ key: 'a', action: 'closetab', blacklist: true, sitesArray: [p] })

    it('returns true when both shortcuts are blocklists, even for disjoint sites', () => {
      expect(couldSiteFiltersOverlap(block('*reddit.com*'), block('*youtube.com*'))).toBe(true)
    })

    it('reports two blocklisted shortcuts with the same key as duplicates', () => {
      const conflicts = detectConflicts([block('*reddit.com*'), block('*youtube.com*')], false)
      expect(conflicts.get(0)?.some((c) => c.type === 'duplicate')).toBe(true)
      expect(conflicts.get(1)?.some((c) => c.type === 'duplicate')).toBe(true)
    })

    it('returns true for two allowlists when one pattern is a bare "*"', () => {
      expect(couldSiteFiltersOverlap(allow('*'), allow('*reddit.com*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('*reddit.com*'), allow('*'))).toBe(true)
    })

    it('returns true for two allowlists when one pattern is only wildcards', () => {
      expect(couldSiteFiltersOverlap(allow('**'), allow('*reddit.com*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('*reddit.com*'), allow('***'))).toBe(true)
    })

    it('returns true for two allowlists with no extractable hostname and no substring relation', () => {
      expect(couldSiteFiltersOverlap(allow('*foo*'), allow('*bar*'))).toBe(true)
    })

    it('treats a non-identical regex pattern on either side of allowlist + blocklist as overlapping', () => {
      expect(couldSiteFiltersOverlap(allow('/reddit\\.com/'), block('*reddit.com*'))).toBe(true)
      expect(couldSiteFiltersOverlap(allow('*reddit.com*'), block('/reddit/'))).toBe(true)
      expect(couldSiteFiltersOverlap(block('/reddit/'), allow('/reddit\\.com/'))).toBe(true)
    })
  })
})

describe('isMacOS', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const stubNavigator = (platform: string, userAgent = '') =>
    vi.stubGlobal('navigator', { platform, userAgent })

  it.each(['MacIntel', 'iPad'])('returns true for platform %s', (platform) => {
    stubNavigator(platform)
    expect(isMacOS()).toBe(true)
  })

  it.each(['Win32', 'Linux x86_64'])('returns false for platform %s', (platform) => {
    stubNavigator(platform)
    expect(isMacOS()).toBe(false)
  })

  it('falls back to userAgent when platform is empty', () => {
    stubNavigator('', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36')
    expect(isMacOS()).toBe(true)
    stubNavigator('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36')
    expect(isMacOS()).toBe(false)
  })

  it('returns false when navigator is undefined', () => {
    vi.stubGlobal('navigator', undefined)
    expect(isMacOS()).toBe(false)
  })

  it('getBrowserConflict uses the detected platform when mac is omitted', () => {
    stubNavigator('MacIntel')
    expect(getBrowserConflict('meta+t')).not.toBeNull()
    expect(getBrowserConflict('ctrl+t')).toBeNull()
    stubNavigator('Win32')
    expect(getBrowserConflict('ctrl+t')).not.toBeNull()
    expect(getBrowserConflict('meta+t')).toBeNull()
  })
})
