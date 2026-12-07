import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
}))

import { useSearch } from '../src/composables/useSearch'
import { useShortcuts } from '../src/composables/useShortcuts'
import { getAvailableActionCategories } from '../src/utils/actions-registry'
import { detectConflicts } from '../src/utils/shortcut-conflicts'
import type { KeySetting } from '../src/utils/url-matching'
import { DEFAULT_GROUP } from '../src/utils/default-group'

function setKeys(list: Partial<KeySetting>[]) {
  useShortcuts().keys.value = list as KeySetting[]
}

describe('useSearch', () => {
  beforeEach(() => {
    useSearch().searchQuery.value = ''
    setKeys([
      { id: '1', key: 'ctrl+j', action: 'scrolldown', label: 'Down a bit', enabled: true },
      { id: '2', key: 'alt+r', action: 'hardreload', enabled: false },
      { id: '3', key: 'shift+q', action: 'mycustomaction' },
    ])
  })

  describe('filteredIndices', () => {
    it('returns every index for an empty query', () => {
      expect(useSearch().filteredIndices.value).toEqual([0, 1, 2])
    })

    it('returns every index for a whitespace-only query', () => {
      const s = useSearch()
      s.searchQuery.value = '   '
      expect(s.filteredIndices.value).toEqual([0, 1, 2])
    })

    it('matches label case-insensitively', () => {
      const s = useSearch()
      s.searchQuery.value = 'DOWN A'
      expect(s.filteredIndices.value).toEqual([0])
    })

    it('matches key case-insensitively', () => {
      const s = useSearch()
      s.searchQuery.value = 'ALT+R'
      expect(s.filteredIndices.value).toEqual([1])
    })

    it('matches the action display label, not only the raw value', () => {
      const s = useSearch()
      s.searchQuery.value = 'bypass cache'
      expect(s.filteredIndices.value).toEqual([1])
    })

    it('falls back to the raw action value when it has no display label', () => {
      const s = useSearch()
      s.searchQuery.value = 'MyCustom'
      expect(s.filteredIndices.value).toEqual([2])
    })

    it('trims surrounding whitespace from the query', () => {
      const s = useSearch()
      s.searchQuery.value = '  shift+q  '
      expect(s.filteredIndices.value).toEqual([2])
    })

    it('returns no indices when nothing matches', () => {
      const s = useSearch()
      s.searchQuery.value = 'zzz-no-match'
      expect(s.filteredIndices.value).toEqual([])
    })

    describe('group names (options-search-groups flag)', () => {
      const groupedKeys = [
        { id: '1', key: 'j', action: 'scrolldown', group: 'Vim navigation' },
        { id: '2', key: 'k', action: 'scrollup' },
      ]

      afterEach(() => {
        vi.unstubAllGlobals()
      })

      it('ignores group names while the flag is off', () => {
        setKeys(groupedKeys)
        const s = useSearch()
        s.searchQuery.value = 'vim'
        expect(s.filteredIndices.value).toEqual([])
      })

      it('matches group names case-insensitively when the flag is on', () => {
        vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'shortkeys-flag-options-search-groups' ? 'on' : null) })
        setKeys(groupedKeys)
        const s = useSearch()
        s.searchQuery.value = 'VIM NAV'
        expect(s.filteredIndices.value).toEqual([0])
      })

      it('matches ungrouped shortcuts by the default group header when the flag is on', () => {
        vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'shortkeys-flag-options-search-groups' ? 'on' : null) })
        setKeys(groupedKeys)
        const s = useSearch()
        s.searchQuery.value = DEFAULT_GROUP.toLowerCase()
        expect(s.filteredIndices.value).toEqual([1])
      })
    })
  })

  describe('matchingActions', () => {
    it('is empty for an empty or whitespace query', () => {
      const s = useSearch()
      expect(s.matchingActions.value).toEqual([])
      s.searchQuery.value = '  '
      expect(s.matchingActions.value).toEqual([])
    })

    it('matches action labels case-insensitively', () => {
      const s = useSearch()
      s.searchQuery.value = 'HARD RELOAD'
      expect(s.matchingActions.value.map((a) => a.value)).toContain('hardreload')
    })

    it('matches action descriptions', () => {
      const s = useSearch()
      s.searchQuery.value = 're-download all resources'
      expect(s.matchingActions.value.map((a) => a.value)).toEqual(['hardreload'])
    })

    it('caps results at 5', () => {
      const all = Object.values(getAvailableActionCategories()).flat()
      expect(all.filter((a) => a.label.toLowerCase().includes('scroll')).length).toBeGreaterThan(5)
      const s = useSearch()
      s.searchQuery.value = 'scroll'
      expect(s.matchingActions.value).toHaveLength(5)
    })
  })

  describe('stats', () => {
    it('counts total, enabled (missing enabled counts as enabled) and disabled', () => {
      const { total, enabled, disabled } = useSearch().stats.value
      expect(total).toBe(3)
      expect(enabled).toBe(2)
      expect(disabled).toBe(1)
    })

    it('reports zero conflicts when there are none', () => {
      setKeys([
        { id: 'a', key: 'alt+shift+8', action: 'scrolldown' },
        { id: 'b', key: 'alt+shift+9', action: 'scrollup' },
      ])
      expect(useSearch().stats.value.withConflicts).toBe(0)
    })

    it('counts shortcuts with conflicts', () => {
      const list = [
        { id: 'a', key: 'ctrl+j', action: 'scrolldown' },
        { id: 'b', key: 'ctrl+j', action: 'scrollup' },
        { id: 'c', key: 'alt+z', action: 'newtab' },
      ]
      setKeys(list)
      const expected = detectConflicts(list as KeySetting[]).size
      expect(expected).toBeGreaterThan(0)
      expect(useSearch().stats.value.withConflicts).toBe(expected)
    })
  })

  describe('macroActionOptions', () => {
    it('leaves out the macro action to prevent recursive macros', () => {
      const values = Object.values(useSearch().macroActionOptions.value).flat().map((a) => a.value)
      expect(values).not.toContain('macro')
      expect(values).toContain('newtab')
    })

    it('uses action descriptions as sublabels', () => {
      const options = Object.values(useSearch().macroActionOptions.value).flat()
      expect(options.find((a) => a.value === 'newtab')?.sublabel).toBe('Open a new blank tab')
    })
  })
})
