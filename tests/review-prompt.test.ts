import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const REVIEW_KEY = '__shortkeys_review_prompt'
const stored: Record<string, unknown> = {}
const { mockLocalGet, mockLocalSet } = vi.hoisted(() => ({
  mockLocalGet: vi.fn(),
  mockLocalSet: vi.fn(),
}))

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: mockLocalGet,
        set: mockLocalSet,
      },
    },
  },
}))

const {
  daysSinceInstall,
  initReviewPromptState,
  loadReviewPromptState,
  saveReviewPromptState,
} = await import('../src/utils/review-prompt')

beforeEach(() => {
  vi.clearAllMocks()
  for (const key of Object.keys(stored)) delete stored[key]
  mockLocalGet.mockImplementation(async key => ({ [key]: stored[key] }))
  mockLocalSet.mockImplementation(async values => Object.assign(stored, values))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('review prompt state', () => {
  it.each([
    ['empty storage', undefined],
    ['invalid JSON', '{invalid'],
  ])('returns default state for %s', async (_name, value) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-08T12:00:00'))
    if (value !== undefined) stored[REVIEW_KEY] = value

    await expect(loadReviewPromptState()).resolves.toEqual({
      dismissed: false,
      notificationShown: false,
      installDate: '2026-01-08',
    })
  })

  it('does not overwrite previously initialized state', async () => {
    const state = {
      dismissed: true,
      notificationShown: true,
      installDate: '2025-12-01',
    }
    stored[REVIEW_KEY] = JSON.stringify(state)

    await initReviewPromptState()

    expect(mockLocalSet).not.toHaveBeenCalled()
    expect(stored[REVIEW_KEY]).toBe(JSON.stringify(state))
  })

  it('initializes and saves default state when storage is empty', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-08T12:00:00'))

    await initReviewPromptState()

    const state = {
      dismissed: false,
      notificationShown: false,
      installDate: '2026-01-08',
    }
    expect(mockLocalSet).toHaveBeenCalledWith({ [REVIEW_KEY]: JSON.stringify(state) })
    expect(stored[REVIEW_KEY]).toBe(JSON.stringify(state))
  })

  it('round-trips saved state through local storage', async () => {
    const state = {
      dismissed: true,
      notificationShown: false,
      installDate: '2025-12-01',
    }

    await saveReviewPromptState(state)

    expect(mockLocalSet).toHaveBeenCalledWith({ [REVIEW_KEY]: JSON.stringify(state) })
    await expect(loadReviewPromptState()).resolves.toEqual(state)
  })

  it('counts full days from the install date at the day boundary', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 8, 0, 1))

    expect(daysSinceInstall({
      dismissed: false,
      notificationShown: false,
      installDate: '2026-01-01',
    })).toBe(7)
  })

  describe('outside UTC', () => {
    const originalTZ = process.env.TZ

    afterEach(() => {
      if (originalTZ === undefined) delete process.env.TZ
      else process.env.TZ = originalTZ
    })

    it.each([
      ['west of UTC in the evening', 'America/Los_Angeles', '2026-12-14T02:00:00Z', '2026-12-13'],
      ['east of UTC in the morning', 'Australia/Sydney', '2026-12-13T21:00:00Z', '2026-12-14'],
    ])('stores the local install date and counts 0 days right after install %s', async (_name, tz, now, localDate) => {
      process.env.TZ = tz
      vi.useFakeTimers()
      vi.setSystemTime(new Date(now))

      await initReviewPromptState()
      const state = await loadReviewPromptState()

      expect(state.installDate).toBe(localDate)
      expect(daysSinceInstall(state)).toBe(0)
    })

    it('counts calendar days across a daylight-saving change', () => {
      process.env.TZ = 'America/New_York'
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-09T00:30:00'))

      expect(daysSinceInstall({
        dismissed: false,
        notificationShown: false,
        installDate: '2026-03-02',
      })).toBe(7)
    })
  })
})

describe('review URL', () => {
  afterEach(() => {
    vi.doUnmock('../src/utils/firefox-consent')
    vi.resetModules()
  })

  it.each([
    [true, 'https://addons.mozilla.org/firefox/addon/shortkeys/reviews/'],
    [false, 'https://chrome.google.com/webstore/detail/shortkeys-custom-keyboard/logpjaacgmcbpdkdchjiaagddngobkck/reviews'],
  ])('uses the store for the current browser when IS_FIREFOX is %s', async (isFirefox, expected) => {
    vi.resetModules()
    vi.doMock('../src/utils/firefox-consent', () => ({ IS_FIREFOX: isFirefox }))
    const { REVIEW_URL, getReviewUrl } = await import('../src/utils/review-prompt')
    expect(REVIEW_URL).toBe(expected)
    expect(getReviewUrl(isFirefox)).toBe(expected)
  })
})
