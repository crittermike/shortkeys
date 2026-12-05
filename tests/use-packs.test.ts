import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ShortcutPack } from '../src/packs'
import type { KeySetting } from '../src/utils/url-matching'

vi.mock('../src/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue(undefined),
  loadKeys: vi.fn().mockResolvedValue(undefined),
}))

import { usePacks } from '../src/composables/usePacks'
import { useShortcuts } from '../src/composables/useShortcuts'

function pack(shortcuts: ShortcutPack['shortcuts']): ShortcutPack {
  return { id: 'test', name: 'Test', icon: '', description: '', color: '', shortcuts } as ShortcutPack
}

function countByType(conflicts: Map<number, { type: string }>, type: string) {
  return [...conflicts.values()].filter((c) => c.type === type).length
}

describe('usePacks.getPackConflicts (#737, #739)', () => {
  const { keys } = useShortcuts()
  const { getPackConflicts, exactDuplicateCount, previewPack } = usePacks()

  beforeEach(() => {
    keys.value = []
    previewPack.value = null
  })

  it('classifies exact duplicates and key conflicts with existing indices', () => {
    keys.value = [
      { key: 'alt+shift+d', action: 'toggledarkmode' },
      { key: 'alt+shift+c', action: 'copycurrenturl' },
      { key: 'alt+shift+/', action: 'showcheatsheet' },
      { key: 'alt+shift+j', action: 'newtab' },
    ] as KeySetting[]

    const conflicts = getPackConflicts(pack([
      { key: 'alt+shift+d', action: 'toggledarkmode', label: 'Toggle dark mode' },
      { key: 'alt+shift+i', action: 'openincognito', label: 'Open in incognito' },
      { key: 'alt+shift+c', action: 'differentaction', label: 'Copy current URL' },
      { key: 'alt+shift+j', action: 'logdomcount', label: 'Log DOM element count' },
      { key: 'alt+shift+/', action: 'showcheatsheet', label: 'Show cheat sheet' },
    ]))

    expect(conflicts.size).toBe(4)
    expect(conflicts.has(1)).toBe(false)
    expect(conflicts.get(0)).toEqual({ key: 'alt+shift+d', type: 'exact', existingIndices: [0] })
    expect(conflicts.get(2)).toEqual({ key: 'alt+shift+c', type: 'key', existingIndices: [1] })
    expect(conflicts.get(3)).toEqual({ key: 'alt+shift+j', type: 'key', existingIndices: [3] })
    expect(conflicts.get(4)).toEqual({ key: 'alt+shift+/', type: 'exact', existingIndices: [2] })
    expect(countByType(conflicts, 'exact')).toBe(2)
    expect(countByType(conflicts, 'key')).toBe(2)
  })

  it('is exact when any matching existing shortcut has the same action', () => {
    keys.value = [
      { key: 'j', action: 'newtab' },
      { key: 'j', action: 'scrolldown' },
    ] as KeySetting[]

    const conflicts = getPackConflicts(pack([{ key: 'j', action: 'scrolldown' }]))

    expect(conflicts.get(0)).toEqual({ key: 'j', type: 'exact', existingIndices: [0, 1] })
  })

  it('matches keys after normalization and ignores blank pack keys', () => {
    keys.value = [
      { key: 'ctrl+shift+k', action: 'scrollup' },
      { key: '', action: 'newtab' },
    ] as KeySetting[]

    const conflicts = getPackConflicts(pack([
      { key: 'Ctrl+Shift+K', action: 'scrollup' },
      { key: 'shift+ctrl+k', action: 'closetab' },
      { key: '', action: 'newtab' },
    ]))

    expect(conflicts.size).toBe(2)
    expect(conflicts.get(0)).toEqual({ key: 'Ctrl+Shift+K', type: 'exact', existingIndices: [0] })
    expect(conflicts.get(1)).toEqual({ key: 'shift+ctrl+k', type: 'key', existingIndices: [0] })
    expect(conflicts.has(2)).toBe(false)
  })

  it('does not report conflicts for non-overlapping site filters', () => {
    keys.value = [
      { key: 'j', action: 'newtab', blacklist: 'whitelist', sites: '*reddit.com*' },
    ] as KeySetting[]

    const disjoint = getPackConflicts(pack([
      { key: 'j', action: 'scrolldown', blacklist: 'whitelist', sites: '*youtube.com*' } as any,
    ]))
    expect(disjoint.size).toBe(0)

    const overlapping = getPackConflicts(pack([
      { key: 'j', action: 'scrolldown', blacklist: 'whitelist', sites: '*reddit.com*' } as any,
    ]))
    expect(overlapping.get(0)?.type).toBe('key')
  })

  it('exactDuplicateCount is 0 without a preview pack and counts exact matches with one', () => {
    keys.value = [
      { key: 'j', action: 'scrolldown' },
      { key: 'k', action: 'scrollup' },
      { key: 'h', action: 'newtab' },
    ] as KeySetting[]

    expect(exactDuplicateCount.value).toBe(0)

    previewPack.value = pack([
      { key: 'j', action: 'scrolldown' },
      { key: 'k', action: 'scrollup' },
      { key: 'h', action: 'prevtab' },
      { key: 'l', action: 'nexttab' },
    ])
    expect(exactDuplicateCount.value).toBe(2)
  })
})
