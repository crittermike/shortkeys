import { describe, it, expect, vi } from 'vitest'
import { filterValidShortcuts, importSharedShortcuts } from '../src/utils/import-shortcuts'

describe('filterValidShortcuts', () => {
  it('drops null, empty, non-object and key/action-less entries', () => {
    const valid = { key: 'a', action: 'newtab' }
    expect(filterValidShortcuts([null, undefined, {}, 'x', 3, { label: 'no key' }, valid, { action: 'top' }])).toEqual([
      valid,
      { action: 'top' },
    ])
  })
})

describe('importSharedShortcuts', () => {
  it('imports only valid entries, assigns ids and appends to existing shortcuts', async () => {
    const saveKeys = vi.fn().mockResolvedValue('sync')
    const existing = [{ id: 'old', key: 'b', action: 'top' }]
    const result = await importSharedShortcuts([null, {}, 'x', { key: 'a', action: 'newtab' }], {
      loadKeys: async () => JSON.stringify(existing),
      saveKeys,
    })

    expect(result).toEqual({ success: true, count: 1 })
    const saved = saveKeys.mock.calls[0][0]
    expect(saved).toHaveLength(2)
    expect(saved[0]).toEqual(existing[0])
    expect(saved[1]).toMatchObject({ key: 'a', action: 'newtab' })
    expect(saved[1].id).toEqual(expect.any(String))
  })

  it('keeps existing ids on imported shortcuts', async () => {
    const saveKeys = vi.fn().mockResolvedValue('sync')
    await importSharedShortcuts([{ id: 'keep', key: 'a', action: 'newtab' }], { loadKeys: async () => undefined, saveKeys })
    expect(saveKeys.mock.calls[0][0][0].id).toBe('keep')
  })

  it('responds with an error when saving fails', async () => {
    const result = await importSharedShortcuts([{ key: 'a', action: 'newtab' }], {
      loadKeys: async () => '[]',
      saveKeys: vi.fn().mockRejectedValue(new Error('QUOTA_BYTES quota exceeded')),
    })
    expect(result).toEqual({ error: 'QUOTA_BYTES quota exceeded' })
  })

  it('responds with an error when stored data is corrupt or loading fails', async () => {
    const saveKeys = vi.fn()
    expect(await importSharedShortcuts([], { loadKeys: async () => '{bad', saveKeys })).toHaveProperty('error')
    expect(
      await importSharedShortcuts([], { loadKeys: () => Promise.reject('boom'), saveKeys }),
    ).toEqual({ error: 'boom' })
    expect(saveKeys).not.toHaveBeenCalled()
  })
})
