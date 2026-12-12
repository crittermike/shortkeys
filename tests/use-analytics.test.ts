import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
  saveGroupSettings: vi.fn().mockResolvedValue(undefined),
  loadGroupSettings: vi.fn().mockResolvedValue({}),
}))

vi.mock('@/utils/usage-tracking', () => ({
  loadUsageData: vi.fn().mockResolvedValue({}),
  loadDailyUsage: vi.fn().mockResolvedValue([]),
  clearUsageData: vi.fn().mockResolvedValue(undefined),
  cleanupOrphanedUsage: vi.fn().mockResolvedValue(undefined),
  isTrackingEnabled: vi.fn().mockResolvedValue(true),
  setTrackingEnabled: vi.fn().mockResolvedValue(undefined),
}))

import { useAnalytics } from '../src/composables/useAnalytics'
import { useShortcuts } from '../src/composables/useShortcuts'
import { useToast } from '../src/composables/useToast'
import {
  loadUsageData,
  loadDailyUsage,
  clearUsageData,
  cleanupOrphanedUsage,
  isTrackingEnabled,
  setTrackingEnabled,
} from '@/utils/usage-tracking'
import type { KeySetting } from '../src/utils/url-matching'

function makeKey(overrides: Partial<KeySetting> = {}): KeySetting {
  return { id: 'k', key: 'ctrl+a', action: 'newtab', ...overrides } as KeySetting
}

function entry(count: number, lastUsed = 0) {
  return { count, firstUsed: 1, lastUsed }
}

describe('useAnalytics', () => {
  const { keys } = useShortcuts()
  const analytics = useAnalytics()
  const confirmMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('confirm', confirmMock)
    keys.value = []
    analytics.usage.value = {}
    analytics.daily.value = []
    analytics.chartPeriod.value = 7
    useToast().dismissSnack()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  describe('mostUsed', () => {
    it('keeps only existing shortcuts and sorts by count descending', () => {
      keys.value = [makeKey({ id: 'a', label: 'A' }), makeKey({ id: 'b', label: 'B', key: 'ctrl+b' })]
      analytics.usage.value = { a: entry(2), b: entry(5), gone: entry(9) }
      expect(analytics.mostUsed.value.map((s) => [s.id, s.count, s.key])).toEqual([
        ['b', 5, 'ctrl+b'],
        ['a', 2, 'ctrl+a'],
      ])
    })
  })

  describe('unusedShortcuts', () => {
    it('lists complete shortcuts that have no usage entry', () => {
      keys.value = [
        makeKey({ id: 'used' }),
        makeKey({ id: 'unused', label: 'Never' }),
        makeKey({ id: 'nokey', key: '' }),
        makeKey({ id: 'noaction', action: '' }),
        makeKey({ id: undefined }),
      ]
      analytics.usage.value = { used: entry(1) }
      expect(analytics.unusedShortcuts.value).toEqual([{ id: 'unused', label: 'Never', key: 'ctrl+a' }])
    })

    it('falls back to the registry label, then the raw action, when there is no custom label', () => {
      keys.value = [
        makeKey({ id: 'registry', label: '' }),
        makeKey({ id: 'raw', action: 'not-a-real-action', key: 'ctrl+r' }),
        makeKey({ id: undefined, action: 'closetab' }),
        makeKey({ id: 'nokey', key: '', action: 'closetab' }),
        makeKey({ id: 'noaction', action: '' }),
      ]
      expect(analytics.unusedShortcuts.value).toEqual([
        { id: 'registry', label: 'New tab', key: 'ctrl+a' },
        { id: 'raw', label: 'not-a-real-action', key: 'ctrl+r' },
      ])
    })
  })

  describe('recentlyUsed', () => {
    it('skips entries without lastUsed, sorts newest first and caps at 10', () => {
      keys.value = Array.from({ length: 13 }, (_, i) => makeKey({ id: `k${i}` }))
      const usage: Record<string, ReturnType<typeof entry>> = {}
      for (let i = 0; i < 12; i++) usage[`k${i}`] = entry(1, i * 100)
      usage.k12 = entry(1, 0)
      analytics.usage.value = usage
      const ids = analytics.recentlyUsed.value.map((s) => s.id)
      expect(ids).toEqual(['k11', 'k10', 'k9', 'k8', 'k7', 'k6', 'k5', 'k4', 'k3', 'k2'])
      expect(ids).not.toContain('k0')
      expect(ids).not.toContain('k12')
    })
  })

  describe('totalUsage', () => {
    it('sums every usage entry, including orphaned ones', () => {
      analytics.usage.value = { a: entry(2), b: entry(3), gone: entry(4) }
      expect(analytics.totalUsage.value).toBe(9)
    })
  })

  describe('chartData / chartMax', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-15T12:00:00Z'))
    })

    it('builds a zero-filled 7-day window ending today', () => {
      analytics.daily.value = [
        { date: '2026-03-15', counts: { a: 2, b: 3 } },
        { date: '2026-03-10', counts: { a: 1 } },
        { date: '2026-03-01', counts: { a: 50 } },
      ]
      const data = analytics.chartData.value
      expect(data.map((d) => d.date)).toEqual([
        '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14', '2026-03-15',
      ])
      expect(data.map((d) => d.total)).toEqual([0, 1, 0, 0, 0, 0, 5])
      expect(data.every((d) => d.label.length > 0)).toBe(true)
      expect(analytics.chartMax.value).toBe(5)
    })

    it('covers 30 days when chartPeriod is 30', () => {
      analytics.chartPeriod.value = 30
      analytics.daily.value = [{ date: '2026-02-14', counts: { a: 7 } }]
      const data = analytics.chartData.value
      expect(data).toHaveLength(30)
      expect(data[0]).toMatchObject({ date: '2026-02-14', total: 7 })
      expect(data[29].date).toBe('2026-03-15')
    })

    it('chartMax is at least 1 when there is no usage', () => {
      expect(analytics.chartMax.value).toBe(1)
    })
  })

  describe('getLabel', () => {
    it('falls back from label to registry label to raw action to Unknown, and Deleted shortcut', () => {
      keys.value = [
        makeKey({ id: 'labelled', label: 'Mine' }),
        makeKey({ id: 'registry' }),
        makeKey({ id: 'raw', action: 'not-a-real-action' }),
        makeKey({ id: 'empty', action: '' }),
      ]
      expect(analytics.getLabel('labelled')).toBe('Mine')
      expect(analytics.getLabel('registry')).toBe('New tab')
      expect(analytics.getLabel('raw')).toBe('not-a-real-action')
      expect(analytics.getLabel('empty')).toBe('Unknown')
      expect(analytics.getLabel('missing')).toBe('Deleted shortcut')
    })
  })

  describe('getKeyCombo', () => {
    it('returns the key for a known id and empty string otherwise', () => {
      keys.value = [makeKey({ id: 'a', key: 'ctrl+b' }), makeKey({ id: 'blank', key: '' })]
      expect(analytics.getKeyCombo('a')).toBe('ctrl+b')
      expect(analytics.getKeyCombo('blank')).toBe('')
      expect(analytics.getKeyCombo('missing')).toBe('')
    })
  })

  describe('toggleTracking', () => {
    it('flips tracking, persists it and shows a toast each way', async () => {
      analytics.trackingEnabled.value = true
      await analytics.toggleTracking()
      expect(setTrackingEnabled).toHaveBeenLastCalledWith(false)
      expect(analytics.trackingEnabled.value).toBe(false)
      expect(useToast().snackMessage.value).toBe('Usage tracking disabled')

      await analytics.toggleTracking()
      expect(setTrackingEnabled).toHaveBeenLastCalledWith(true)
      expect(analytics.trackingEnabled.value).toBe(true)
      expect(useToast().snackMessage.value).toBe('Usage tracking enabled')
    })
  })

  describe('loadAnalytics', () => {
    it('cleans up orphans for active IDs and reloads', async () => {
      keys.value = [makeKey({ id: 'a' }), makeKey({ id: undefined })]
      vi.mocked(loadUsageData)
        .mockResolvedValueOnce({ a: entry(1), gone: entry(2) })
        .mockResolvedValueOnce({ a: entry(1) })
      vi.mocked(isTrackingEnabled).mockResolvedValueOnce(false)
      await analytics.loadAnalytics()
      expect(cleanupOrphanedUsage).toHaveBeenCalledWith(['a'])
      expect(loadUsageData).toHaveBeenCalledTimes(2)
      expect(loadDailyUsage).toHaveBeenCalledTimes(2)
      expect(analytics.usage.value).toEqual({ a: entry(1) })
      expect(analytics.trackingEnabled.value).toBe(false)
      expect(analytics.loaded.value).toBe(true)
    })

    it('skips cleanup when there are no active IDs', async () => {
      vi.mocked(loadUsageData).mockResolvedValueOnce({ gone: entry(2) })
      await analytics.loadAnalytics()
      expect(cleanupOrphanedUsage).not.toHaveBeenCalled()
      expect(loadUsageData).toHaveBeenCalledTimes(1)
      expect(analytics.usage.value).toEqual({ gone: entry(2) })
    })
  })

  describe('clearAnalytics', () => {
    it('does nothing when the user cancels', async () => {
      confirmMock.mockReturnValue(false)
      analytics.usage.value = { a: entry(1) }
      await analytics.clearAnalytics()
      expect(clearUsageData).not.toHaveBeenCalled()
      expect(analytics.usage.value).toEqual({ a: entry(1) })
    })

    it('clears storage and state when confirmed', async () => {
      confirmMock.mockReturnValue(true)
      analytics.usage.value = { a: entry(1) }
      analytics.daily.value = [{ date: '2026-03-15', counts: { a: 1 } }]
      await analytics.clearAnalytics()
      expect(clearUsageData).toHaveBeenCalledTimes(1)
      expect(analytics.usage.value).toEqual({})
      expect(analytics.daily.value).toEqual([])
      expect(useToast().snackMessage.value).toBe('Analytics data cleared')
    })
  })
})
