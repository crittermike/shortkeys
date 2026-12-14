import { describe, it, expect } from 'vitest'
import { fetchConfig, normalizeShortcutKey, normalizeTriggerKey, shouldStopCallback } from '../src/utils/content-logic'

describe('fetchConfig', () => {
  const keys = [
    { key: 'ctrl+b', action: 'newtab', activeInInputs: false },
    { key: 'ctrl+shift+l', action: 'reload', activeInInputs: true },
    { key: 'g g', action: 'top', activeInInputs: false },
  ]

  it('returns the matching key config for a known combo', () => {
    const result = fetchConfig(keys, 'ctrl+b')
    expect(result).toEqual(keys[0])
  })

  it('returns the matching key config for key sequences', () => {
    const result = fetchConfig(keys, 'g g')
    expect(result).toEqual(keys[2])
  })

  it('returns false for unknown combos', () => {
    expect(fetchConfig(keys, 'ctrl+z')).toBe(false)
  })

  it('returns false for an empty keys array', () => {
    expect(fetchConfig([], 'ctrl+b')).toBe(false)
  })

  it('returns the last match if duplicates exist', () => {
    const dupes = [
      { key: 'ctrl+b', action: 'first' },
      { key: 'ctrl+b', action: 'second' },
    ]
    const result = fetchConfig(dupes, 'ctrl+b')
    expect(result.action).toBe('second')
  })

  it('matches stored keys case-insensitively', () => {
    const mixed = [{ key: 'Ctrl+B', action: 'top', activeInInputs: true }]
    expect(fetchConfig(mixed, 'ctrl+b')).toEqual(mixed[0])
  })

  it('ignores shortcuts with no key', () => {
    expect(fetchConfig([{ action: 'top' }], 'ctrl+b')).toBe(false)
  })
})

describe('shouldStopCallback', () => {
  const keys = [
    { key: 'ctrl+b', action: 'newtab', activeInInputs: false },
    { key: 'ctrl+shift+l', action: 'reload', activeInInputs: true },
  ]

  function makeElement(tagName, { classList = [], isContentEditable = false, role = null } = {}) {
    return {
      tagName,
      classList: {
        contains: (cls) => classList.includes(cls),
      },
      isContentEditable,
      getAttribute: (name) => name === 'role' ? role : null,
    }
  }

  describe('elements with mousetrap class', () => {
    it('always stops the callback (prevents conflicts with site shortcuts)', () => {
      const el = makeElement('DIV', { classList: ['mousetrap'] })
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops even if activeInInputs is true', () => {
      const el = makeElement('INPUT', { classList: ['mousetrap'] })
      expect(shouldStopCallback(el, 'ctrl+shift+l', keys)).toBe(true)
    })
  })

  describe('shortcuts NOT active in inputs', () => {
    it('stops in INPUT elements', () => {
      const el = makeElement('INPUT')
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops in TEXTAREA elements', () => {
      const el = makeElement('TEXTAREA')
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops in SELECT elements', () => {
      const el = makeElement('SELECT')
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops in contentEditable elements', () => {
      const el = makeElement('DIV', { isContentEditable: true })
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops in elements with role="textbox" (e.g. Reddit)', () => {
      const el = makeElement('DIV', { role: 'textbox' })
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops in elements with role="combobox"', () => {
      const el = makeElement('DIV', { role: 'combobox' })
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('stops in elements with role="searchbox"', () => {
      const el = makeElement('DIV', { role: 'searchbox' })
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(true)
    })

    it('does not stop in regular DIV elements', () => {
      const el = makeElement('DIV')
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(false)
    })

    it('does not stop in BODY elements', () => {
      const el = makeElement('BODY')
      expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(false)
    })
  })

  describe('shortcuts active in inputs', () => {
    it('does not stop in INPUT elements', () => {
      const el = makeElement('INPUT')
      expect(shouldStopCallback(el, 'ctrl+shift+l', keys)).toBe(false)
    })

    it('does not stop in TEXTAREA elements', () => {
      const el = makeElement('TEXTAREA')
      expect(shouldStopCallback(el, 'ctrl+shift+l', keys)).toBe(false)
    })

    it('does not stop in contentEditable elements', () => {
      const el = makeElement('DIV', { isContentEditable: true })
      expect(shouldStopCallback(el, 'ctrl+shift+l', keys)).toBe(false)
    })
  })

  describe('multi-key sequences', () => {
    const seqKeys = [
      { key: 'g i', action: 'top', activeInInputs: true },
      { key: 'g o', action: 'bottom', activeInInputs: false },
      { key: 'i', action: 'reload', activeInInputs: false },
    ]

    it('does not stop a sequence active in inputs at any step', () => {
      const el = makeElement('TEXTAREA')
      expect(shouldStopCallback(el, 'g', seqKeys, 'g i')).toBe(false)
      expect(shouldStopCallback(el, 'i', seqKeys, 'g i')).toBe(false)
    })

    it('stops a sequence not active in inputs', () => {
      const el = makeElement('INPUT')
      expect(shouldStopCallback(el, 'o', seqKeys, 'g o')).toBe(true)
    })

    it('uses the single key config when no sequence is given', () => {
      const el = makeElement('INPUT')
      expect(shouldStopCallback(el, 'i', seqKeys)).toBe(true)
    })
  })

  describe('unknown combos', () => {
    it('stops in form inputs (treats as not active in inputs)', () => {
      const el = makeElement('INPUT')
      expect(shouldStopCallback(el, 'unknown+combo', keys)).toBe(true)
    })

    it('does not stop in non-form elements', () => {
      const el = makeElement('DIV')
      expect(shouldStopCallback(el, 'unknown+combo', keys)).toBe(false)
    })
  })
})

describe('issue #688 regression: activeInInputs with browser shortcut combos', () => {
  function makeElement(tagName, { classList = [], isContentEditable = false, role = null } = {}) {
    return {
      tagName,
      classList: {
        contains: (cls) => classList.includes(cls),
      },
      isContentEditable,
      getAttribute: (name) => name === 'role' ? role : null,
    }
  }

  it('activeInInputs works for meta+number combos (cmd+1, cmd+2, etc.)', () => {
    const keys = [
      { key: 'meta+1', action: 'gototabbyindex', matchindex: '1', activeInInputs: true },
      { key: 'meta+2', action: 'gototabbyindex', matchindex: '2', activeInInputs: true },
      { key: 'meta+e', action: 'openbookmark', bookmark: 'test', activeInInputs: true },
    ]
    const el = makeElement('INPUT')

    // All should NOT stop because activeInInputs is true
    expect(shouldStopCallback(el, 'meta+1', keys)).toBe(false)
    expect(shouldStopCallback(el, 'meta+2', keys)).toBe(false)
    expect(shouldStopCallback(el, 'meta+e', keys)).toBe(false)
  })

  it('activeInInputs false blocks meta+number combos in inputs', () => {
    const keys = [
      { key: 'meta+1', action: 'gototabbyindex', matchindex: '1', activeInInputs: false },
    ]
    const el = makeElement('INPUT')
    expect(shouldStopCallback(el, 'meta+1', keys)).toBe(true)
  })

  it('fetchConfig finds the correct shortcut for meta+number combos', () => {
    const keys = [
      { key: 'meta+1', action: 'gototabbyindex', matchindex: '1', activeInInputs: true },
      { key: 'ctrl+b', action: 'newtab', activeInInputs: false },
    ]
    const config = fetchConfig(keys, 'meta+1')
    expect(config).toBeTruthy()
    expect(config.action).toBe('gototabbyindex')
    expect(config.activeInInputs).toBe(true)
  })

  it('activeInInputs works in contentEditable elements', () => {
    const keys = [
      { key: 'meta+e', action: 'openbookmark', bookmark: 'test', activeInInputs: true },
    ]
    const el = makeElement('DIV', { isContentEditable: true })
    expect(shouldStopCallback(el, 'meta+e', keys)).toBe(false)
  })

  it('activeInInputs works in elements with role="textbox"', () => {
    const keys = [
      { key: 'meta+1', action: 'gototabbyindex', matchindex: '1', activeInInputs: true },
    ]
    const el = makeElement('DIV', { role: 'textbox' })
    expect(shouldStopCallback(el, 'meta+1', keys)).toBe(false)
  })
})

describe('issue #663 regression: ctrl+shift+c should not match shift+c', () => {
  it('fetchConfig does not match ctrl+shift+c when combo is shift+c', () => {
    const keys = [
      { key: 'ctrl+shift+c', action: 'copyurl' },
    ]
    // Mousetrap sends 'shift+c' when user presses Shift+C (capital C)
    // fetchConfig should NOT match this against 'ctrl+shift+c'
    expect(fetchConfig(keys, 'shift+c')).toBe(false)
  })

  it('fetchConfig correctly matches ctrl+shift+c when all modifiers present', () => {
    const keys = [
      { key: 'ctrl+shift+c', action: 'copyurl' },
    ]
    expect(fetchConfig(keys, 'ctrl+shift+c')).toBeTruthy()
    expect(fetchConfig(keys, 'ctrl+shift+c').action).toBe('copyurl')
  })

  it('modifier key combinations are exact matches', () => {
    const keys = [
      { key: 'ctrl+shift+c', action: 'copyurl' },
      { key: 'shift+c', action: 'newtab' },
      { key: 'ctrl+c', action: 'closetab' },
      { key: 'c', action: 'scrolldown' },
    ]

    expect(fetchConfig(keys, 'ctrl+shift+c').action).toBe('copyurl')
    expect(fetchConfig(keys, 'shift+c').action).toBe('newtab')
    expect(fetchConfig(keys, 'ctrl+c').action).toBe('closetab')
    expect(fetchConfig(keys, 'c').action).toBe('scrolldown')
  })

  it('partial modifier combos do not cross-match', () => {
    const keys = [
      { key: 'ctrl+shift+k', action: 'newtab' },
    ]
    expect(fetchConfig(keys, 'ctrl+k')).toBe(false)
    expect(fetchConfig(keys, 'shift+k')).toBe(false)
    expect(fetchConfig(keys, 'k')).toBe(false)
    expect(fetchConfig(keys, 'ctrl+shift+k')).toBeTruthy()
  })
})

describe('issue #1350: active in inputs with uppercase stored keys', () => {
  it('does not stop a mixed-case shortcut that is active in inputs', () => {
    const el = { tagName: 'INPUT', classList: { contains: () => false }, getAttribute: () => null }
    const keys = [{ key: 'Ctrl+B', action: 'top', activeInInputs: true }]
    expect(shouldStopCallback(el, 'ctrl+b', keys)).toBe(false)
  })
})

describe('normalizeTriggerKey', () => {
  it('lowercases mixed-case targets', () => {
    expect(normalizeTriggerKey('Ctrl+B')).toBe('ctrl+b')
  })

  it('trims surrounding whitespace', () => {
    expect(normalizeTriggerKey(' ctrl+b ')).toBe('ctrl+b')
  })

  it('leaves already-normalized targets unchanged', () => {
    expect(normalizeTriggerKey('ctrl+b')).toBe('ctrl+b')
  })

  it('lowercases multi-key sequences', () => {
    expect(normalizeTriggerKey('G G')).toBe('g g')
  })
})

describe('issue #1386: stored keys with surrounding whitespace', () => {
  const padded = [{ key: ' Ctrl+K ', action: 'top', activeInInputs: true }]

  it('fetchConfig matches a padded stored key', () => {
    expect(fetchConfig(padded, 'ctrl+k')).toEqual(padded[0])
  })

  it('shouldStopCallback honours activeInInputs for a padded key', () => {
    const input = { tagName: 'INPUT', classList: { contains: () => false } }
    expect(shouldStopCallback(input, 'ctrl+k', padded)).toBe(false)
  })

  it('normalizeShortcutKey trims and lowercases, keeping inner sequence spaces', () => {
    expect(normalizeShortcutKey('  G I ')).toBe('g i')
    expect(normalizeShortcutKey('   ')).toBe('')
  })
})

describe('issue #1390: extra spaces between sequence steps', () => {
  it('normalizeShortcutKey collapses inner whitespace runs', () => {
    expect(normalizeShortcutKey('G  I')).toBe('g i')
    expect(normalizeShortcutKey('g \t i   j')).toBe('g i j')
  })

  it('fetchConfig finds a stored "g  i" for sequence "g i"', () => {
    const keys = [{ key: 'g  i', action: 'top', activeInInputs: true }]
    expect(fetchConfig(keys, 'g i')).toEqual(keys[0])
  })

  it('shouldStopCallback honours activeInInputs for "g  i" given sequence "g i"', () => {
    const keys = [{ key: 'g  i', action: 'top', activeInInputs: true }]
    const input = { tagName: 'INPUT', classList: { contains: () => false } }
    expect(shouldStopCallback(input, 'i', keys, 'g i')).toBe(false)
  })

  it('normalizeTriggerKey collapses inner whitespace runs', () => {
    expect(normalizeTriggerKey('G   G')).toBe('g g')
  })
})
