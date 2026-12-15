import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { localDateKey } from '../src/utils/date-key'

const mockLocalGet = vi.fn()
const mockLocalSet = vi.fn()
const mockLocalRemove = vi.fn()

// @ts-ignore
globalThis.chrome = {
  storage: {
    local: { get: mockLocalGet, set: mockLocalSet, remove: mockLocalRemove },
    sync: { get: vi.fn().mockResolvedValue({}), set: vi.fn() },
    onChanged: { addListener: vi.fn() },
  },
}

const {
  trackUsage,
  loadUsageData,
  loadDailyUsage,
  clearUsageData,
  cleanupOrphanedUsage,
  isTrackingEnabled,
  setTrackingEnabled,
} = await import('../src/utils/usage-tracking')

beforeEach(() => {
  vi.clearAllMocks()
  mockLocalGet.mockResolvedValue({})
  mockLocalSet.mockResolvedValue(undefined)
  mockLocalRemove.mockResolvedValue(undefined)
})

describe('isTrackingEnabled', () => {
  it('returns true by default when not set', async () => {
    mockLocalGet.mockResolvedValue({})
    expect(await isTrackingEnabled()).toBe(true)
  })

  it('returns true when explicitly enabled', async () => {
    mockLocalGet.mockResolvedValue({ usageEnabled: true })
    expect(await isTrackingEnabled()).toBe(true)
  })

  it('returns false when disabled', async () => {
    mockLocalGet.mockResolvedValue({ usageEnabled: false })
    expect(await isTrackingEnabled()).toBe(false)
  })
})

describe('setTrackingEnabled', () => {
  it('sets the tracking flag in local storage', async () => {
    await setTrackingEnabled(false)
    expect(mockLocalSet).toHaveBeenCalledWith({ usageEnabled: false })

    await setTrackingEnabled(true)
    expect(mockLocalSet).toHaveBeenCalledWith({ usageEnabled: true })
  })
})

describe('loadUsageData', () => {
  it('returns empty object when no data exists', async () => {
    mockLocalGet.mockResolvedValue({})
    expect(await loadUsageData()).toEqual({})
  })

  it('returns stored usage data', async () => {
    const data = { 'abc-123': { count: 5, firstUsed: 1000, lastUsed: 2000 } }
    mockLocalGet.mockResolvedValue({ usage: data })
    expect(await loadUsageData()).toEqual(data)
  })
})

describe('loadDailyUsage', () => {
  it('returns empty array when no data exists', async () => {
    mockLocalGet.mockResolvedValue({})
    expect(await loadDailyUsage()).toEqual([])
  })

  it('returns stored daily data', async () => {
    const data = [{ date: '2026-01-15', counts: { 'abc': 3 } }]
    mockLocalGet.mockResolvedValue({ usageDaily: data })
    expect(await loadDailyUsage()).toEqual(data)
  })
})

describe('trackUsage', () => {
  it('does nothing if shortcutId is empty', async () => {
    await trackUsage('')
    expect(mockLocalSet).not.toHaveBeenCalled()
  })

  it('does nothing if tracking is disabled', async () => {
    // First call: isTrackingEnabled checks usageEnabled
    mockLocalGet.mockResolvedValueOnce({ usageEnabled: false })
    await trackUsage('abc-123')
    expect(mockLocalSet).not.toHaveBeenCalled()
  })

  it('creates a new entry for first-time usage', async () => {
    const now = Date.now()
    vi.setSystemTime(now)

    // Call 1: isTrackingEnabled
    mockLocalGet.mockResolvedValueOnce({})
    // Call 2: loadUsageData
    mockLocalGet.mockResolvedValueOnce({})
    // Call 3: loadDailyUsage
    mockLocalGet.mockResolvedValueOnce({})

    await trackUsage('abc-123')

    expect(mockLocalSet).toHaveBeenCalledTimes(1)
    const setCall = mockLocalSet.mock.calls[0][0]
    expect(setCall.usage['abc-123']).toEqual({
      count: 1,
      firstUsed: now,
      lastUsed: now,
    })
    expect(setCall.usageDaily).toHaveLength(1)
    expect(setCall.usageDaily[0].counts['abc-123']).toBe(1)

    vi.useRealTimers()
  })

  it('increments count for existing entry', async () => {
    const firstUsed = 1000
    const existingUsage = {
      'abc-123': { count: 5, firstUsed, lastUsed: 2000 },
    }
    const now = Date.now()
    vi.setSystemTime(now)

    mockLocalGet.mockResolvedValueOnce({}) // isTrackingEnabled
    mockLocalGet.mockResolvedValueOnce({ usage: existingUsage }) // loadUsageData
    mockLocalGet.mockResolvedValueOnce({}) // loadDailyUsage

    await trackUsage('abc-123')

    const setCall = mockLocalSet.mock.calls[0][0]
    expect(setCall.usage['abc-123'].count).toBe(6)
    expect(setCall.usage['abc-123'].firstUsed).toBe(firstUsed)
    expect(setCall.usage['abc-123'].lastUsed).toBe(now)

    vi.useRealTimers()
  })

  it.each([
    ['missing', { count: 3, lastUsed: 2000 }],
    ['zero', { count: 3, firstUsed: 0, lastUsed: 2000 }],
  ])('backfills firstUsed when it is %s on an existing entry', async (_, entry) => {
    const now = 1_700_000_000_000
    vi.setSystemTime(now)

    mockLocalGet.mockResolvedValueOnce({}) // isTrackingEnabled
    mockLocalGet.mockResolvedValueOnce({ usage: { 'abc-123': { ...entry } } }) // loadUsageData
    mockLocalGet.mockResolvedValueOnce({}) // loadDailyUsage

    await trackUsage('abc-123')

    const setCall = mockLocalSet.mock.calls[0][0]
    expect(setCall.usage['abc-123']).toEqual({ count: 4, firstUsed: now, lastUsed: now })

    vi.useRealTimers()
  })

  it('increments daily count for same day', async () => {
    // Early morning UTC: still the previous calendar day west of UTC
    vi.setSystemTime(new Date('2026-03-10T02:00:00Z'))
    const today = localDateKey()
    const existingDaily = [
      { date: today, counts: { 'abc-123': 2 } },
    ]

    mockLocalGet.mockResolvedValueOnce({}) // isTrackingEnabled
    mockLocalGet.mockResolvedValueOnce({}) // loadUsageData
    mockLocalGet.mockResolvedValueOnce({ usageDaily: existingDaily }) // loadDailyUsage

    await trackUsage('abc-123')

    const setCall = mockLocalSet.mock.calls[0][0]
    const todayEntry = setCall.usageDaily.find((d: any) => d.date === today)
    expect(todayEntry.counts['abc-123']).toBe(3)
    expect(setCall.usageDaily).toHaveLength(1)

    vi.useRealTimers()
  })

  it('prunes daily entries beyond 90 days', async () => {
    // Create 95 daily entries
    const entries = Array.from({ length: 95 }, (_, i) => {
      const d = new Date()
      d.setDate(d.getDate() - (94 - i))
      return { date: localDateKey(d), counts: { 'abc': 1 } }
    })

    mockLocalGet.mockResolvedValueOnce({}) // isTrackingEnabled
    mockLocalGet.mockResolvedValueOnce({}) // loadUsageData
    mockLocalGet.mockResolvedValueOnce({ usageDaily: entries }) // loadDailyUsage

    await trackUsage('abc-123')

    const setCall = mockLocalSet.mock.calls[0][0]
    // 95 existing + 1 today = 96, pruned to 90
    expect(setCall.usageDaily.length).toBeLessThanOrEqual(90)
  })
})

describe('concurrent updates', () => {
  function useAsyncStore(initial: Record<string, any> = {}) {
    const store: Record<string, any> = structuredClone(initial)
    const tick = () => new Promise((r) => setTimeout(r, 1))
    mockLocalGet.mockImplementation(async (key: string) => {
      await tick()
      return key in store ? { [key]: structuredClone(store[key]) } : {}
    })
    mockLocalSet.mockImplementation(async (items: Record<string, any>) => {
      await tick()
      Object.assign(store, structuredClone(items))
    })
    return store
  }

  it('counts every overlapping trackUsage call', async () => {
    const store = useAsyncStore()
    await Promise.all(Array.from({ length: 5 }, () => trackUsage('a')))
    expect(store.usage.a.count).toBe(5)
    expect(store.usageDaily.find((d: any) => d.date === localDateKey()).counts.a).toBe(5)
  })

  it('keeps processing calls after one fails', async () => {
    const store = useAsyncStore()
    const set = mockLocalSet.getMockImplementation()!
    mockLocalSet.mockImplementationOnce(async () => { throw new Error('quota') })
    mockLocalSet.mockImplementation(set)
    const results = await Promise.allSettled([trackUsage('a'), trackUsage('a'), trackUsage('a')])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
    expect(store.usage.a.count).toBe(2)
  })

  it('does not let cleanup drop a concurrent increment', async () => {
    const store = useAsyncStore({
      usage: {
        a: { count: 1, firstUsed: 1, lastUsed: 1 },
        gone: { count: 4, firstUsed: 1, lastUsed: 1 },
      },
      usageDaily: [{ date: localDateKey(), counts: { a: 1, gone: 4 } }],
    })
    await Promise.all([trackUsage('a'), cleanupOrphanedUsage(['a']), trackUsage('a')])
    expect(store.usage).toEqual({ a: expect.objectContaining({ count: 3 }) })
    expect(store.usageDaily[0].counts).toEqual({ a: 3 })
  })

  it('records the time a shortcut fired, not when its queued update runs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 0, 1, 23, 59, 59))
    const store = useAsyncStore()
    const first = trackUsage('a')
    vi.setSystemTime(new Date(2026, 0, 2, 0, 0, 1))
    await first
    expect(store.usageDaily).toEqual([{ date: '2026-01-01', counts: { a: 1 } }])
    vi.useRealTimers()
  })

  it('skips uses fired while tracking was disabled even if re-enabled before they run', async () => {
    const store = useAsyncStore({ usageEnabled: false })
    const get = mockLocalGet.getMockImplementation()!
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    mockLocalGet.mockImplementation(async (key: string) => {
      if (key === 'usage') await gate
      return get(key)
    })
    const backlog = cleanupOrphanedUsage([])
    const disabledUse = trackUsage('a')
    await new Promise((r) => setTimeout(r, 5))
    store.usageEnabled = true
    release()
    await Promise.all([backlog, disabledUse, trackUsage('a')])
    expect(store.usage.a.count).toBe(1)
  })

  it('rejects without an unhandled rejection when reading the tracking flag fails', async () => {
    const store = useAsyncStore()
    const get = mockLocalGet.getMockImplementation()!
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const error = new Error('storage unavailable')
    mockLocalGet.mockImplementation(async (key: string) => {
      if (key === 'usageEnabled') throw error
      if (key === 'usage') await gate
      return get(key)
    })
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      const backlog = cleanupOrphanedUsage([])
      const failedUse = trackUsage('a')
      failedUse.catch(() => {})
      // Let the flag read reject while the update is still queued behind the backlog.
      await new Promise((r) => setTimeout(r, 5))
      mockLocalGet.mockImplementation(get)
      release()
      await backlog
      await expect(failedUse).rejects.toBe(error)
      expect(mockLocalSet).not.toHaveBeenCalled()
      await new Promise((r) => setTimeout(r, 0))
      expect(unhandled).not.toHaveBeenCalled()

      await trackUsage('a')
      expect(store.usage.a.count).toBe(1)
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('uses the shared Web Lock when available', async () => {
    useAsyncStore()
    const request = vi.fn((_name: string, op: () => Promise<unknown>) => op())
    vi.stubGlobal('navigator', { locks: { request } })
    try {
      await Promise.all([trackUsage('a'), cleanupOrphanedUsage(['a']), clearUsageData()])
      expect(request.mock.calls.map((c) => c[0])).toEqual(['shortkeys-usage', 'shortkeys-usage', 'shortkeys-usage'])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  describe('without Web Locks', () => {
    beforeEach(() => { vi.stubGlobal('navigator', {}) })
    afterEach(() => { vi.unstubAllGlobals() })

    it('counts every overlapping trackUsage call', async () => {
      const store = useAsyncStore()
      await Promise.all(Array.from({ length: 5 }, () => trackUsage('a')))
      expect(store.usage.a.count).toBe(5)
      expect(store.usageDaily.find((d: any) => d.date === localDateKey()).counts.a).toBe(5)
    })

    it('applies the next update after one rejects', async () => {
      const store = useAsyncStore()
      const set = mockLocalSet.getMockImplementation()!
      mockLocalSet.mockImplementationOnce(async () => { throw new Error('quota') })
      mockLocalSet.mockImplementation(set)
      const results = await Promise.allSettled([trackUsage('a'), trackUsage('a')])
      expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled'])
      expect(store.usage.a.count).toBe(1)
    })
  })
})

describe('cleanupOrphanedUsage', () => {
  it('removes usage entries for deleted shortcuts', async () => {
    const usage = {
      'active-1': { count: 5, firstUsed: 1000, lastUsed: 2000 },
      'deleted-1': { count: 3, firstUsed: 1000, lastUsed: 1500 },
    }
    const daily = [
      { date: '2026-01-15', counts: { 'active-1': 2, 'deleted-1': 1 } },
    ]

    mockLocalGet
      .mockResolvedValueOnce({ usage }) // loadUsageData
      .mockResolvedValueOnce({ usageDaily: daily }) // loadDailyUsage

    await cleanupOrphanedUsage(['active-1'])

    const setCall = mockLocalSet.mock.calls[0][0]
    expect(setCall.usage).toHaveProperty('active-1')
    expect(setCall.usage).not.toHaveProperty('deleted-1')
    expect(setCall.usageDaily[0].counts).not.toHaveProperty('deleted-1')
    expect(setCall.usageDaily[0].counts).toHaveProperty('active-1')
  })

  it('does nothing if all entries are active', async () => {
    const usage = {
      'active-1': { count: 5, firstUsed: 1000, lastUsed: 2000 },
    }
    const daily = [
      { date: '2026-01-15', counts: { 'active-1': 2 } },
    ]

    mockLocalGet
      .mockResolvedValueOnce({ usage })
      .mockResolvedValueOnce({ usageDaily: daily })

    await cleanupOrphanedUsage(['active-1'])

    expect(mockLocalSet).not.toHaveBeenCalled()
  })
})

describe('clearUsageData', () => {
  it('removes usage and usageDaily from storage', async () => {
    await clearUsageData()
    expect(mockLocalRemove).toHaveBeenCalledWith(['usage', 'usageDaily'])
  })
})
