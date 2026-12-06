import { describe, it, expect } from 'vitest'
import { isFeatureEnabled, FLAG_STORAGE_PREFIX } from '../src/utils/feature-flags'

function storageWith(value: string | null) {
  return { getItem: (key: string) => (key === FLAG_STORAGE_PREFIX + 'popup-wrap-navigation' ? value : null) }
}

describe('isFeatureEnabled', () => {
  it('keeps today\'s behavior when no override is set', () => {
    expect(isFeatureEnabled('popup-wrap-navigation', storageWith(null))).toBe(false)
  })

  it('honors on and off overrides', () => {
    expect(isFeatureEnabled('popup-wrap-navigation', storageWith('on'))).toBe(true)
    expect(isFeatureEnabled('popup-wrap-navigation', storageWith('off'))).toBe(false)
  })

  it('ignores unrecognized override values', () => {
    expect(isFeatureEnabled('popup-wrap-navigation', storageWith('true'))).toBe(false)
  })

  it('falls back to the default when storage is missing or throws', () => {
    expect(isFeatureEnabled('popup-wrap-navigation', undefined)).toBe(false)
    const throwing = { getItem: () => { throw new Error('blocked') } }
    expect(isFeatureEnabled('popup-wrap-navigation', throwing)).toBe(false)
  })

  it('falls back to the default when reading localStorage itself throws', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => { throw new Error('SecurityError') },
    })
    try {
      expect(isFeatureEnabled('popup-wrap-navigation')).toBe(false)
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original)
      else delete (globalThis as { localStorage?: unknown }).localStorage
    }
  })
})
