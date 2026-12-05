import { describe, it, expect } from 'vitest'
import { isFeatureEnabled, FLAG_STORAGE_PREFIX } from '../src/utils/feature-flags'

function storageWith(value: string | null) {
  return { getItem: (key: string) => (key === FLAG_STORAGE_PREFIX + 'popup-footer-buttons' ? value : null) }
}

describe('isFeatureEnabled', () => {
  it('keeps today\'s behavior when no override is set', () => {
    expect(isFeatureEnabled('popup-footer-buttons', storageWith(null))).toBe(false)
  })

  it('honors on and off overrides', () => {
    expect(isFeatureEnabled('popup-footer-buttons', storageWith('on'))).toBe(true)
    expect(isFeatureEnabled('popup-footer-buttons', storageWith('off'))).toBe(false)
  })

  it('ignores unrecognized override values', () => {
    expect(isFeatureEnabled('popup-footer-buttons', storageWith('true'))).toBe(false)
  })

  it('falls back to the default when storage is missing or throws', () => {
    expect(isFeatureEnabled('popup-footer-buttons', undefined)).toBe(false)
    const throwing = { getItem: () => { throw new Error('blocked') } }
    expect(isFeatureEnabled('popup-footer-buttons', throwing)).toBe(false)
  })
})
