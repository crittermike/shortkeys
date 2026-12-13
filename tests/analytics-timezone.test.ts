import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
  saveGroupSettings: vi.fn().mockResolvedValue(undefined),
  loadGroupSettings: vi.fn().mockResolvedValue({}),
}))

const store: Record<string, any> = {}
// @ts-ignore
globalThis.chrome = {
  storage: {
    local: {
      get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
      set: vi.fn(async (items: Record<string, any>) => Object.assign(store, items)),
      remove: vi.fn(),
    },
    sync: { get: vi.fn().mockResolvedValue({}), set: vi.fn() },
    onChanged: { addListener: vi.fn() },
  },
}

const { trackUsage, loadDailyUsage } = await import('../src/utils/usage-tracking')
const { useAnalytics } = await import('../src/composables/useAnalytics')

const originalTZ = process.env.TZ

describe('analytics chart buckets uses by local day', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k]
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    process.env.TZ = originalTZ
  })

  it.each([
    // [TZ, use at 10:00 local Dec 13, viewed at 19:00 local Dec 13]
    ['America/Los_Angeles', '2026-12-13T18:00:00Z', '2026-12-14T03:00:00Z'],
    ['Australia/Sydney', '2026-12-12T23:00:00Z', '2026-12-13T08:00:00Z'],
  ])('%s: a 10:00 local use lands in that local day\'s bar', async (tz, useAt, viewAt) => {
    process.env.TZ = tz
    vi.setSystemTime(new Date(useAt))
    await trackUsage('abc')

    vi.setSystemTime(new Date(viewAt))
    const analytics = useAnalytics()
    analytics.chartPeriod.value = 7
    analytics.daily.value = await loadDailyUsage()

    const expectedLabel = new Date(2026, 11, 13).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    const bar = analytics.chartData.value.find((d) => d.total > 0)
    expect(bar).toMatchObject({ date: '2026-12-13', label: expectedLabel, total: 1 })
    expect(analytics.chartData.value.at(-1)!.label).toBe(expectedLabel)
  })
})
