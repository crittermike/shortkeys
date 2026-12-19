import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

type Data = Record<string, unknown>
let sync: Data
let local: Data
const mockSyncGet = vi.fn()
const mockSyncSet = vi.fn()
const mockSyncRemove = vi.fn()
const mockLocalGet = vi.fn()
const mockLocalSet = vi.fn()
const mockOnChanged = vi.fn()

// @ts-ignore
globalThis.chrome = {
  storage: {
    sync: { get: mockSyncGet, set: mockSyncSet, remove: mockSyncRemove },
    local: { get: mockLocalGet, set: mockLocalSet },
    onChanged: { addListener: mockOnChanged },
  },
}

const { saveKeys, loadKeys, removeStoredKeys, migrateLocalToSync, onKeysChanged, saveGroupSettings, loadGroupSettings, loadUserScriptApprovals, updateUserScriptApproval } = await import('../src/utils/storage')

function get(data: Data, keys: string | string[] | null) {
  if (keys === null) return { ...data }
  return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, data[key]]))
}

function itemBytes(key: string, value: unknown) {
  return new TextEncoder().encode(key).length + new TextEncoder().encode(JSON.stringify(value)).length
}

function keys(label: string) {
  return [{ key: 'a', action: 'newtab', label }]
}

beforeEach(() => {
  vi.resetAllMocks()
  sync = {}
  local = {}
  mockSyncGet.mockImplementation(async requested => get(sync, requested))
  mockLocalGet.mockImplementation(async requested => get(local, requested))
  mockSyncSet.mockImplementation(async payload => {
    for (const [key, value] of Object.entries(payload)) {
      if (itemBytes(key, value) > 8192) throw new Error('per-item quota exceeded')
    }
    const total = Object.entries({ ...sync, ...payload }).reduce((sum, [key, value]) => sum + itemBytes(key, value), 0)
    if (total > 102400) throw new Error('total quota exceeded')
    Object.assign(sync, payload)
  })
  mockLocalSet.mockImplementation(async payload => { Object.assign(local, payload) })
  mockSyncRemove.mockImplementation(async names => { names.forEach((name: string) => { delete sync[name] }) })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('revisioned snapshots', () => {
  it.each([
    ['equal-count edit', keys('remote')],
    ['deletion', []],
  ])('accepts a remote %s over a stale local backup and preserves it offline', async (_name, remoteKeys) => {
    await saveKeys(keys('old'))
    const staleLocal = { ...local }
    await saveKeys(remoteKeys)
    local = staleLocal

    expect(await loadKeys()).toBe(JSON.stringify(remoteKeys))
    expect(local.keys).toBe(JSON.stringify(remoteKeys))
    mockSyncGet.mockRejectedValue(new Error('offline'))
    expect(await loadKeys()).toBe(JSON.stringify(remoteKeys))
  })

  it('uses logical revisions rather than shortcut counts or wall clocks', async () => {
    await saveKeys([...keys('old'), ...keys('extra')])
    const staleLocal = { ...local }
    vi.spyOn(Date, 'now').mockReturnValue(1)
    await saveKeys(keys('newer but smaller'))
    local = staleLocal
    expect(await loadKeys()).toBe(JSON.stringify(keys('newer but smaller')))
  })

  it('advances beyond both observed revisions when saving', async () => {
    await saveKeys(keys('initial'))
    local.keys_revision = { counter: 50, id: 'local' }
    await saveKeys(keys('edited'))
    expect(local.keys_revision).toMatchObject({ counter: 51 })
    expect(sync.keys_meta).toMatchObject({ revision: local.keys_revision })
  })

  it('resolves concurrent equal-counter snapshots deterministically', async () => {
    await saveKeys(keys('cloud'))
    const meta = sync.keys_meta as { revision: { counter: number; id: string } }
    meta.revision.id = 'b'
    local = { keys: JSON.stringify(keys('local')), keys_revision: { counter: 1, id: 'a' } }
    expect(await loadKeys()).toBe(JSON.stringify(keys('cloud')))

    local = { keys: JSON.stringify(keys('local wins')), keys_revision: { counter: 1, id: 'c' } }
    expect(await loadKeys()).toBe(JSON.stringify(keys('local wins')))
    expect(sync.keys_meta).toMatchObject({ revision: { counter: 1, id: 'c' } })
  })

  it('retains the latest remote deletion when the local legacy copy has more rows', async () => {
    await saveKeys([])
    local = { keys: JSON.stringify(keys('stale legacy')) }
    expect(await loadKeys()).toBe('[]')
  })

  it('does not write again when copies already match', async () => {
    await saveKeys(keys('same'))
    mockSyncSet.mockClear()
    mockLocalSet.mockClear()
    await loadKeys()
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(mockLocalSet).not.toHaveBeenCalled()
  })

  it('serializes overlapping saves and backup reads without losing the last save', async () => {
    await saveKeys(keys('initial'))
    const results = await Promise.all([
      saveKeys(keys('first')),
      loadKeys(),
      saveKeys(keys('last')),
    ])
    expect(results[1]).toBe(JSON.stringify(keys('first')))
    expect(await loadKeys()).toBe(JSON.stringify(keys('last')))
    expect(local.keys_revision).toMatchObject({ counter: 3 })
  })
})

describe('removeStoredKeys', () => {
  it('removes ids from the latest stored list and keeps entries saved since', async () => {
    await saveKeys([{ id: 'a', key: 'a' }, { id: 'b', key: 'b' }, { id: 'c', key: 'c' }])
    await expect(removeStoredKeys(new Set(['b']))).resolves.toEqual([{ id: 'a', key: 'a' }, { id: 'c', key: 'c' }])
    expect(JSON.parse((await loadKeys())!)).toEqual([{ id: 'a', key: 'a' }, { id: 'c', key: 'c' }])
  })

  it('does not write when none of the ids are stored', async () => {
    await saveKeys([{ id: 'a', key: 'a' }])
    mockSyncSet.mockClear()
    mockLocalSet.mockClear()
    await expect(removeStoredKeys(new Set(['x']))).resolves.toEqual([{ id: 'a', key: 'a' }])
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(mockLocalSet).not.toHaveBeenCalled()
  })
})

describe('quota sizing and coherent chunks', () => {
  it.each([
    ['ASCII', 'x'],
    ['Unicode', '\u{1F680}\u4E2D'],
    ['JSON escapes', '"\\\n\t'],
  ])('round trips multi-chunk %s using actual per-item and total serialized bytes', async (_name, text) => {
    const value = [{ key: 'a', code: text.repeat(Math.ceil(10000 / text.length)) }]
    expect(await saveKeys(value)).toBe('sync')
    const meta = sync.keys_meta as { count: number }
    expect(meta.count).toBeGreaterThan(1)
    for (const [key, value] of Object.entries(sync)) expect(itemBytes(key, value)).toBeLessThanOrEqual(8192)
    local = {}
    expect(await loadKeys()).toBe(JSON.stringify(value))
  })

  it('uses local fallback when escaped storage bytes exceed quota, even if raw JSON fits', async () => {
    const value = [{ code: '"'.repeat(30000) }]
    expect(new TextEncoder().encode(JSON.stringify(value)).length).toBeLessThan(100000)
    expect(await saveKeys(value)).toBe('local')
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(await loadKeys()).toBe(JSON.stringify(value))
  })

  // 12 full chunks (98,304 bytes) plus a partial 13th pass the chunk-count check.
  // With ~185 bytes of metadata and key overhead, a 13th chunk of about 1,860 bytes or more
  // breaks the 2 KiB reserve while still fitting the 100 KiB quota.
  it.each([
    ['under', 1800, 'sync'],
    ['over', 1900, 'local'],
  ] as const)('keeps a 2 KiB total sync reserve with a 13th chunk %s the limit', async (_name, lastChunk, area) => {
    const value = [{ code: 'x'.repeat(98193 + lastChunk) }]
    expect(await saveKeys(value)).toBe(area)
    if (area === 'sync') {
      expect(sync.keys_meta).toMatchObject({ count: 13 })
      const total = Object.entries(sync).reduce((sum, [key, item]) => sum + itemBytes(key, item), 0)
      expect(total).toBeLessThanOrEqual(102400 - 2048)
    } else {
      expect(mockSyncSet).not.toHaveBeenCalled()
      expect(local.keys).toBe(JSON.stringify(value))
    }
    expect(await loadKeys()).toBe(JSON.stringify(value))
  })

  it.each(['missing', 'mixed', 'bad hash'])('rejects a %s chunk snapshot and retains the last complete backup', async mode => {
    const value = [{ code: 'x'.repeat(15000) }]
    await saveKeys(value)
    if (mode === 'missing') delete sync.keys_1
    if (mode === 'mixed') sync.keys_1 = (sync.keys_1 as string).replace('x', 'y')
    if (mode === 'bad hash') (sync.keys_meta as { hash: string }).hash = 'invalid'
    mockSyncSet.mockClear()
    expect(await loadKeys()).toBe(JSON.stringify(value))
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Failed to load from sync'), expect.any(Error))
  })

  it.each([0, -1, 1.5, 1000000, {}, { version: 2, count: 1 }])('rejects invalid metadata %j', async meta => {
    sync = { keys_meta: meta }
    local = { keys: '[]' }
    expect(await loadKeys()).toBe('[]')
    expect(console.error).toHaveBeenCalled()
  })

  it.each([
    ['zero counter', { counter: 0, id: 'a' }, undefined],
    ['fractional counter', { counter: 1.5, id: 'a' }, undefined],
    ['empty id', { counter: 1, id: '' }, undefined],
    ['string revision', 'x', undefined],
    ['non-string hash', { counter: 1, id: 'a' }, 123],
  ])('rejects version 1 metadata with %s', async (_name, revision, badHash) => {
    const json = JSON.stringify(keys('cloud'))
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
    const hash = badHash ?? Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
    sync = { keys_meta: { version: 1, count: 1, revision, hash }, keys_0: json }
    local = { keys: '[]' }
    expect(await loadKeys()).toBe('[]')
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to load from sync storage, trying local:',
      expect.objectContaining({ message: 'Invalid shortcut sync metadata' }),
    )
  })

  it('clears old chunk contents atomically when saving a shorter snapshot', async () => {
    await saveKeys([{ code: 'x'.repeat(20000) }])
    await saveKeys([])
    expect(sync.keys_1).toBe('')
    expect(sync.keys_2).toBe('')
    expect(await loadKeys()).toBe('[]')
  })
})

describe('fallback and recovery', () => {
  const malformedRevisions: [string, unknown][] = [
    ['zero counter', { counter: 0, id: 'a' }],
    ['empty id', { counter: 1, id: '' }],
    ['string', 'x'],
  ]

  it.each(malformedRevisions)('returns sync shortcuts when the local revision is malformed (%s)', async (_name, revision) => {
    await saveKeys(keys('cloud'))
    local = { keys: JSON.stringify(keys('local')), keys_revision: revision }
    expect(await loadKeys()).toBe(JSON.stringify(keys('cloud')))
    expect(console.error).toHaveBeenCalledWith('[Shortkeys] Ignoring invalid local shortcut revision:', revision)
    expect(local.keys).toBe(JSON.stringify(keys('cloud')))
    expect(local.keys_revision).toEqual(sync.keys_meta.revision)
  })

  it.each(malformedRevisions)('returns local shortcuts without sync data when the local revision is malformed (%s)', async (_name, revision) => {
    local = { keys: JSON.stringify(keys('local')), keys_revision: revision }
    expect(await loadKeys()).toBe(JSON.stringify(keys('local')))
    expect(console.error).toHaveBeenCalledWith('[Shortkeys] Ignoring invalid local shortcut revision:', revision)
  })

  it('saves over a local copy with a malformed revision using a valid revision', async () => {
    local = { keys: JSON.stringify(keys('local')), keys_revision: 'x' }
    await saveKeys(keys('new'))
    expect(local.keys_revision).toMatchObject({ counter: 1 })
    expect(await loadKeys()).toBe(JSON.stringify(keys('new')))
  })

  it('retains cloud data on failure and retries the local deletion with the same revision', async () => {
    await saveKeys(keys('old cloud copy'))
    const oldCloud = { ...sync }
    mockSyncSet.mockRejectedValueOnce(new Error('offline'))
    expect(await saveKeys([])).toBe('local')
    const revision = local.keys_revision
    expect(sync).toEqual(oldCloud)
    expect(mockSyncRemove).not.toHaveBeenCalled()

    expect(await loadKeys()).toBe('[]')
    expect(sync.keys_meta).toMatchObject({ revision })
    local = {}
    expect(await loadKeys()).toBe('[]')
  })

  it('keeps oversized local edits without deleting the cloud copy, then recovers on a smaller save', async () => {
    await saveKeys(keys('cloud'))
    const cloud = { ...sync }
    const large = [{ code: 'x'.repeat(110000) }]
    expect(await saveKeys(large)).toBe('local')
    expect(sync).toEqual(cloud)
    expect(await loadKeys()).toBe(JSON.stringify(large))
    expect(await saveKeys([])).toBe('sync')
    local = {}
    expect(await loadKeys()).toBe('[]')
  })

  it('never removes cloud data if the local write and sync save both fail', async () => {
    sync = { keys: JSON.stringify(keys('only copy')) }
    mockLocalSet.mockRejectedValue(new Error('disk full'))
    mockSyncSet.mockRejectedValue(new Error('offline'))
    await expect(saveKeys([])).rejects.toThrow('Failed to save shortcuts to any storage area')
    expect(sync.keys).toBe(JSON.stringify(keys('only copy')))
    expect(mockSyncRemove).not.toHaveBeenCalled()
  })

  it('runs the next queued operation after one fails when Web Locks are unavailable', async () => {
    vi.stubGlobal('navigator', {})
    mockLocalSet.mockRejectedValueOnce(new Error('disk full'))
    mockSyncSet.mockRejectedValueOnce(new Error('offline'))
    const failed = saveKeys(keys('lost'))
    const next = saveKeys(keys('kept'))
    await expect(failed).rejects.toThrow('Failed to save shortcuts to any storage area')
    expect(await next).toBe('sync')
    expect(await loadKeys()).toBe(JSON.stringify(keys('kept')))
  })

  it('reports sync success even if the backup fails, without clearing sync', async () => {
    mockLocalSet.mockRejectedValue(new Error('disk full'))
    expect(await saveKeys(keys('cloud only'))).toBe('sync')
    expect(await loadKeys()).toBe(JSON.stringify(keys('cloud only')))
    expect(console.error).toHaveBeenCalled()
  })

  it('reports sync success and logs when removing obsolete sync keys fails', async () => {
    sync = { keys: JSON.stringify(keys('legacy')) }
    mockSyncRemove.mockRejectedValue(new Error('remove failed'))
    expect(await saveKeys(keys('new'))).toBe('sync')
    expect(mockSyncRemove).toHaveBeenCalledWith(['keys'])
    expect(sync.keys_meta).toMatchObject({ count: 1 })
    expect(sync.keys_0).toBe(JSON.stringify(keys('new')))
    expect(console.error).toHaveBeenCalledWith('[Shortkeys] Failed to clean up old sync chunks:', expect.any(Error))
  })

  it('reports sync success when reading sync keys for cleanup fails', async () => {
    mockSyncGet.mockImplementation(async requested => {
      if (requested === null) throw new Error('get failed')
      return get(sync, requested)
    })
    expect(await saveKeys(keys('new'))).toBe('sync')
    expect(mockSyncRemove).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledWith('[Shortkeys] Failed to clean up old sync chunks:', expect.any(Error))
  })

  it('returns the surviving local copy if sync is unavailable', async () => {
    local = { keys: '[]' }
    mockSyncGet.mockRejectedValue(new Error('offline'))
    expect(await loadKeys()).toBe('[]')
  })

  it('keeps the newer local copy and logs when sync recovery fails', async () => {
    mockSyncSet.mockRejectedValueOnce(new Error('offline'))
    expect(await saveKeys(keys('local only'))).toBe('local')
    vi.mocked(console.error).mockClear()
    mockSyncSet.mockRejectedValueOnce(new Error('still offline'))
    expect(await loadKeys()).toBe(JSON.stringify(keys('local only')))
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Sync recovery failed, keeping local shortcuts:', expect.any(Error))
  })

  it('returns undefined when neither area has data', async () => {
    expect(await loadKeys()).toBeUndefined()
  })

  it('logs invalid JSON and uses the other area', async () => {
    local = { keys: 'broken' }
    sync = { keys: '[]' }
    expect(await loadKeys()).toBe('[]')
    expect(console.error).toHaveBeenCalled()
  })

  it.each(['{}', '"x"'])('uses local without overwriting sync when sync keys parse to non-array %s', async stored => {
    sync = { keys: stored }
    local = { keys: JSON.stringify(keys('local')), keys_revision: { counter: 1, id: 'a' } }
    expect(await loadKeys()).toBe(JSON.stringify(keys('local')))
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(sync).toEqual({ keys: stored })
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to load from sync storage, trying local:',
      expect.objectContaining({ message: 'Invalid stored shortcuts' }))
  })

  it('refreshes an unrevisioned local backup from a revisioned sync snapshot', async () => {
    await saveKeys(keys('cloud'))
    local = { keys: JSON.stringify(keys('v4 backup')) }
    mockLocalSet.mockClear()
    mockSyncSet.mockClear()
    expect(await loadKeys()).toBe(JSON.stringify(keys('cloud')))
    expect(mockLocalSet).toHaveBeenCalledWith({
      keys: JSON.stringify(keys('cloud')), keys_revision: (sync.keys_meta as { revision: unknown }).revision,
    })
    expect(mockSyncSet).not.toHaveBeenCalled()
  })

  it('recovers a revisioned local copy to sync over an unrevisioned legacy sync copy', async () => {
    sync = { keys: JSON.stringify(keys('legacy cloud')) }
    const revision = { counter: 1, id: 'a' }
    local = { keys: JSON.stringify(keys('local')), keys_revision: revision }
    expect(await loadKeys()).toBe(JSON.stringify(keys('local')))
    expect(mockLocalSet).not.toHaveBeenCalled()
    expect(mockSyncSet).toHaveBeenCalledWith(expect.objectContaining({
      keys_meta: expect.objectContaining({ revision }), keys_0: JSON.stringify(keys('local')),
    }))
  })

  it.each([null, 'x'])('uses local without overwriting sync when sync metadata is %s', async meta => {
    sync = { keys_meta: meta, keys_0: JSON.stringify(keys('cloud')) }
    local = { keys: JSON.stringify(keys('local')), keys_revision: { counter: 1, id: 'a' } }
    expect(await loadKeys()).toBe(JSON.stringify(keys('local')))
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(mockLocalSet).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to load from sync storage, trying local:',
      expect.objectContaining({ message: 'Invalid shortcut sync metadata' }))
  })

  it.each(['{}', '"x"'])('returns undefined when local keys parse to non-array %s and sync is empty', async stored => {
    local = { keys: stored }
    expect(await loadKeys()).toBeUndefined()
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to load from local storage:',
      expect.objectContaining({ message: 'Invalid stored shortcuts' }))
  })
})

describe('without a sync storage area', () => {
  // @ts-ignore
  const storage = globalThis.chrome.storage
  const syncArea = storage.sync

  beforeEach(() => { storage.sync = undefined })
  afterEach(() => { storage.sync = syncArea })

  it('saves shortcuts to local storage only', async () => {
    expect(await saveKeys(keys('local only'))).toBe('local')
    expect(local.keys).toBe(JSON.stringify(keys('local only')))
    expect(mockSyncGet).not.toHaveBeenCalled()
    expect(mockSyncSet).not.toHaveBeenCalled()
  })

  it('loads the local JSON without throwing', async () => {
    local = { keys: JSON.stringify(keys('stored')) }
    expect(await loadKeys()).toBe(JSON.stringify(keys('stored')))
    expect(console.error).not.toHaveBeenCalled()
  })

  it('skips migration without writing anything', async () => {
    local = { keys: JSON.stringify(keys('stored')) }
    await migrateLocalToSync()
    expect(mockLocalGet).not.toHaveBeenCalled()
    expect(mockLocalSet).not.toHaveBeenCalled()
    expect(mockSyncSet).not.toHaveBeenCalled()
  })

  it('round-trips group settings through local storage', async () => {
    const settings = { Work: { activateOn: '*.example.com' } }
    await saveGroupSettings(settings)
    expect(local.groupSettings).toBe(JSON.stringify(settings))
    expect(await loadGroupSettings()).toEqual(settings)
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(mockSyncGet).not.toHaveBeenCalled()
  })
})

describe('legacy data and migration', () => {
  it('loads and migrates Firefox v4.0.2 localStorage without losing scripts or site rules', async () => {
    const shortcuts = [{
      key: 'j', action: 'javascript', code: "document.title = 'legacy'",
      blacklist: 'whitelist', sites: '*example.com*', sitesArray: ['*example.com*'],
    }]
    const legacy = JSON.stringify({ keys: shortcuts })
    const getItem = vi.fn().mockReturnValue(legacy)
    vi.stubGlobal('localStorage', { getItem })

    expect(await loadKeys()).toBe(JSON.stringify(shortcuts))
    expect(getItem).toHaveBeenCalledWith('shortkeys')
    await migrateLocalToSync()
    expect(local.keys).toBe(JSON.stringify(shortcuts))
    expect(sync.keys_meta).toMatchObject({ version: 1 })
    expect(await loadKeys()).toBe(JSON.stringify(shortcuts))
    expect(local.userScriptApprovals).toBeUndefined()
  })

  it.each(['local', 'sync'])('does not resurrect legacy localStorage after a %s deletion', async area => {
    vi.stubGlobal('localStorage', { getItem: vi.fn().mockReturnValue(JSON.stringify({ keys: keys('old') })) })
    if (area === 'local') local.keys = '[]'
    else sync.keys = '[]'

    await migrateLocalToSync()
    expect(await loadKeys()).toBe('[]')
  })

  it('logs malformed legacy localStorage instead of treating it as shortcuts', async () => {
    vi.stubGlobal('localStorage', { getItem: vi.fn().mockReturnValue('{"keys":{}}') })
    expect(await loadKeys()).toBeUndefined()
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to load from local storage:', expect.any(Error),
    )
  })

  it('loads v4 local data without changing its format', async () => {
    local = { keys: JSON.stringify([{ key: 'ctrl+b', action: 'newtab' }]) }
    expect(await loadKeys()).toBe(local.keys)
  })

  it.each(['single key', 'chunks'])('treats legacy sync (%s) as authoritative over unversioned local backups', async mode => {
    sync = mode === 'chunks' ? { keys_meta: 2, keys_0: '[', keys_1: ']' } : { keys: '[]' }
    local = { keys: JSON.stringify(keys('stale')) }
    expect(await loadKeys()).toBe('[]')
  })

  it.each([[[]], [keys('v4')]])('migrates legacy local data including an empty array: %j', async value => {
    local = { keys: JSON.stringify(value) }
    await migrateLocalToSync()
    expect(sync.keys_meta).toMatchObject({ version: 1, revision: local.keys_revision })
    expect(await loadKeys()).toBe(JSON.stringify(value))
    expect(local.__shortkeys_migrated_to_sync).toBe(true)
  })

  it('does not replace an existing cloud deletion during migration', async () => {
    sync = { keys: '[]' }
    local = { keys: JSON.stringify(keys('old local')) }
    await migrateLocalToSync()
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(await loadKeys()).toBe('[]')
  })

  it('retries migration after sync recovers instead of marking a failed attempt complete', async () => {
    local = { keys: JSON.stringify(keys('legacy')) }
    mockSyncSet.mockRejectedValueOnce(new Error('offline'))
    await migrateLocalToSync()
    expect(local.__shortkeys_migrated_to_sync).toBeUndefined()
    await migrateLocalToSync()
    expect(local.__shortkeys_migrated_to_sync).toBe(true)
    expect(await loadKeys()).toBe(JSON.stringify(keys('legacy')))
  })

  it('does not overwrite an unreadable cloud snapshot during migration', async () => {
    sync = { keys_meta: 2, keys_0: '[' }
    local = { keys: '[]' }
    await migrateLocalToSync()
    expect(mockSyncSet).not.toHaveBeenCalled()
    expect(local.__shortkeys_migrated_to_sync).toBeUndefined()
  })

  it('skips completed migration', async () => {
    local = { keys: '[]', __shortkeys_migrated_to_sync: true }
    await migrateLocalToSync()
    expect(mockSyncGet).not.toHaveBeenCalled()
  })
})

describe('storage change consumers', () => {
  it.each(['keys', 'keys_0', 'keys_meta', 'keys_revision', 'groupSettings'])('refreshes bindings when %s changes', key => {
    const callback = vi.fn()
    onKeysChanged(callback)
    const listener = mockOnChanged.mock.calls[0][0]
    listener({ [key]: { newValue: 'changed' } }, 'sync')
    listener({ [key]: { newValue: 'changed' } }, 'local')
    expect(callback).toHaveBeenCalledTimes(2)
  })

  it('does not refresh bindings for usage counters, migration flags, or other areas', () => {
    const callback = vi.fn()
    onKeysChanged(callback)
    const listener = mockOnChanged.mock.calls[0][0]
    listener({ usage: { newValue: 1 } }, 'local')
    listener({ __shortkeys_migrated_to_sync: { newValue: true } }, 'local')
    listener({ keys: { newValue: '[]' } }, 'managed')
    expect(callback).not.toHaveBeenCalled()
  })
})

describe('group settings', () => {
  const settings = { Work: { activateOn: '*.example.com', deactivateOn: '' } }
  const json = JSON.stringify(settings)

  it('saves the same JSON to sync and local when sync succeeds', async () => {
    await saveGroupSettings(settings)
    expect(sync.groupSettings).toBe(json)
    expect(local.groupSettings).toBe(json)
  })

  it('falls back to local when sync.set rejects', async () => {
    mockSyncSet.mockRejectedValue(new Error('quota exceeded'))
    await saveGroupSettings(settings)
    expect(sync.groupSettings).toBeUndefined()
    expect(local.groupSettings).toBe(json)
  })

  it('loads the newest settings after a save falls back to local', async () => {
    await saveGroupSettings({ Old: { activateOn: 'old.com', deactivateOn: '' } })
    mockSyncSet.mockRejectedValue(new Error('per-item quota exceeded'))
    await saveGroupSettings(settings)
    expect(sync.groupSettings).toBeUndefined()
    expect(await loadGroupSettings()).toEqual(settings)
  })

  it('still saves locally when removing the stale sync copy fails', async () => {
    sync.groupSettings = JSON.stringify({ Old: { activateOn: 'old.com' } })
    mockSyncSet.mockRejectedValue(new Error('per-item quota exceeded'))
    mockSyncRemove.mockRejectedValue(new Error('offline'))
    await saveGroupSettings(settings)
    expect(local.groupSettings).toBe(json)
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to remove stale group settings from sync:', expect.any(Error))
  })

  it('does not let an older fallback cleanup remove a newer save from sync', async () => {
    const newer = { Newer: { activateOn: 'newer.com', deactivateOn: '' } }
    let releaseLocal!: () => void
    const localGate = new Promise<void>(resolve => { releaseLocal = resolve })
    mockSyncSet.mockRejectedValueOnce(new Error('per-item quota exceeded'))
    mockLocalSet.mockImplementationOnce(async payload => {
      await localGate
      Object.assign(local, payload)
    })
    const older = saveGroupSettings(settings)
    const later = saveGroupSettings(newer)
    await new Promise(resolve => setTimeout(resolve, 0))
    releaseLocal()
    await Promise.all([older, later])
    expect(sync.groupSettings).toBe(JSON.stringify(newer))
    expect(await loadGroupSettings()).toEqual(newer)
  })

  it('keeps the sync copy when the local fallback write also fails', async () => {
    const saved = JSON.stringify({ Old: { activateOn: 'old.com', deactivateOn: '' } })
    sync.groupSettings = saved
    mockSyncSet.mockRejectedValue(new Error('per-item quota exceeded'))
    mockLocalSet.mockRejectedValue(new Error('disk full'))
    await saveGroupSettings(settings)
    expect(sync.groupSettings).toBe(saved)
    expect(mockSyncRemove).not.toHaveBeenCalled()
  })

  it('logs and resolves when sync.set and local.set both reject', async () => {
    mockSyncSet.mockRejectedValue(new Error('quota exceeded'))
    mockLocalSet.mockRejectedValue(new Error('disk full'))
    await expect(saveGroupSettings(settings)).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Local save failed for group settings:', expect.any(Error))
  })

  it('loads sync data when present', async () => {
    sync.groupSettings = json
    local.groupSettings = JSON.stringify({ Old: { activateOn: 'old.com' } })
    expect(await loadGroupSettings()).toEqual(settings)
  })

  it('loads local data when sync is empty', async () => {
    local.groupSettings = json
    expect(await loadGroupSettings()).toEqual(settings)
  })

  it('loads local data when sync.get rejects', async () => {
    mockSyncGet.mockRejectedValue(new Error('offline'))
    local.groupSettings = json
    expect(await loadGroupSettings()).toEqual(settings)
  })

  it('logs and returns an empty object when sync is empty and local.get rejects', async () => {
    mockLocalGet.mockRejectedValue(new Error('disk error'))
    expect(await loadGroupSettings()).toEqual({})
    expect(console.error).toHaveBeenCalledWith(
      '[Shortkeys] Failed to load group settings from local:', expect.any(Error))
  })

  it('returns an empty object when both areas are empty', async () => {
    expect(await loadGroupSettings()).toEqual({})
  })
})

describe('user-script approvals', () => {
  it('returns an empty object when no approvals are stored', async () => {
    expect(await loadUserScriptApprovals()).toEqual({})
    expect(mockLocalGet).toHaveBeenCalledWith('userScriptApprovals')
  })

  it('returns the stored map of string digests', async () => {
    local.userScriptApprovals = { a: 'sha-a', b: 'sha-b' }
    expect(await loadUserScriptApprovals()).toEqual({ a: 'sha-a', b: 'sha-b' })
  })

  it.each([
    ['null', null],
    ['an array', ['sha-a']],
    ['a non-object', 'sha-a'],
    ['a non-string digest', { a: 'sha-a', b: 42 }],
  ])('throws for %s', async (_label, value) => {
    local.userScriptApprovals = value
    await expect(loadUserScriptApprovals()).rejects.toThrow('Invalid installed user-script approvals')
  })

  it('adds an approval and keeps the others', async () => {
    local.userScriptApprovals = { a: 'sha-a' }
    await updateUserScriptApproval('b', 'sha-b')
    expect(mockLocalSet).toHaveBeenCalledWith({ userScriptApprovals: { a: 'sha-a', b: 'sha-b' } })
    expect(local.userScriptApprovals).toEqual({ a: 'sha-a', b: 'sha-b' })
  })

  it('replaces an existing approval', async () => {
    local.userScriptApprovals = { a: 'sha-a', b: 'sha-b' }
    await updateUserScriptApproval('a', 'sha-new')
    expect(local.userScriptApprovals).toEqual({ a: 'sha-new', b: 'sha-b' })
  })

  it('removes an approval when no digest is given', async () => {
    local.userScriptApprovals = { a: 'sha-a', b: 'sha-b' }
    await updateUserScriptApproval('a')
    expect(mockLocalSet).toHaveBeenCalledWith({ userScriptApprovals: { b: 'sha-b' } })
    expect(local.userScriptApprovals).toEqual({ b: 'sha-b' })
  })

  it('rejects and writes nothing when stored approvals are invalid', async () => {
    local.userScriptApprovals = ['sha-a']
    await expect(updateUserScriptApproval('a', 'sha-new')).rejects.toThrow('Invalid installed user-script approvals')
    expect(mockLocalSet).not.toHaveBeenCalled()
    expect(local.userScriptApprovals).toEqual(['sha-a'])
  })
})
