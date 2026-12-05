import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
}))

import { useConflicts } from '../src/composables/useConflicts'
import { useShortcuts } from '../src/composables/useShortcuts'
import type { KeySetting } from '../src/utils/url-matching'

let nextId = 0
function makeKey(overrides: Partial<KeySetting> = {}): KeySetting {
  return { id: `k${nextId++}`, key: 'alt+shift+q', action: 'newtab', enabled: true, ...overrides } as KeySetting
}

describe('useConflicts', () => {
  const { keys } = useShortcuts()

  beforeEach(() => {
    keys.value = []
  })

  it('returns an empty array for a shortcut with no conflicts', () => {
    keys.value = [makeKey({ key: 'alt+shift+q' }), makeKey({ key: 'alt+shift+w' })]
    const { getConflicts } = useConflicts()
    expect(getConflicts(0)).toEqual([])
    expect(getConflicts(1)).toEqual([])
  })

  it('returns an empty array for an out-of-range index', () => {
    keys.value = [makeKey()]
    const { getConflicts } = useConflicts()
    expect(getConflicts(5)).toEqual([])
    expect(getConflicts(-1)).toEqual([])
  })

  it('reports a duplicate conflict at both indices when two shortcuts share a key', () => {
    keys.value = [makeKey({ key: 'alt+shift+q' }), makeKey({ key: 'alt+shift+q', action: 'closetab' })]
    const { getConflicts } = useConflicts()

    const first = getConflicts(0)
    const second = getConflicts(1)
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ type: 'duplicate', duplicateIndices: [1] })
    expect(second).toHaveLength(1)
    expect(second[0]).toMatchObject({ type: 'duplicate', duplicateIndices: [0] })
  })

  it('recomputes conflicts when keys change', () => {
    keys.value = [makeKey({ key: 'alt+shift+q' }), makeKey({ key: 'alt+shift+q' })]
    const { conflicts, getConflicts } = useConflicts()
    expect(conflicts.value.size).toBe(2)

    keys.value[1].key = 'alt+shift+w'
    expect(conflicts.value.size).toBe(0)
    expect(getConflicts(0)).toEqual([])
    expect(getConflicts(1)).toEqual([])

    keys.value = [...keys.value, makeKey({ key: 'alt+shift+w' })]
    expect(getConflicts(1)).toHaveLength(1)
    expect(getConflicts(2)[0]).toMatchObject({ type: 'duplicate', duplicateIndices: [1] })
  })
})
