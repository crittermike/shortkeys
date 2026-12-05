import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
}))

import { useShortcuts } from '../src/composables/useShortcuts'
import { useToast } from '../src/composables/useToast'
import { saveKeys } from '../src/utils/storage'
import type { KeySetting } from '../src/utils/url-matching'

const mockSaveKeys = vi.mocked(saveKeys)

describe('useShortcuts row helpers', () => {
  beforeEach(() => {
    const { keys, expandedRow } = useShortcuts()
    keys.value = []
    expandedRow.value = null
  })

  describe('toggleDetails', () => {
    it('expands a collapsed row', () => {
      const { expandedRow, toggleDetails } = useShortcuts()
      toggleDetails(2)
      expect(expandedRow.value).toBe(2)
    })

    it('collapses the row when it is already expanded', () => {
      const { expandedRow, toggleDetails } = useShortcuts()
      expandedRow.value = 2
      toggleDetails(2)
      expect(expandedRow.value).toBeNull()
    })
  })

  describe('onActionChange', () => {
    it('initialises macroSteps and expands the row for macro', () => {
      const { expandedRow, onActionChange } = useShortcuts()
      const row = { id: 'a' } as KeySetting
      onActionChange(row, 3, 'macro')
      expect(row.action).toBe('macro')
      expect(row.macroSteps).toEqual([])
      expect(expandedRow.value).toBe(3)
    })

    it('keeps existing macroSteps', () => {
      const { onActionChange } = useShortcuts()
      const steps = [{ action: 'newtab' }]
      const row = { id: 'a', macroSteps: steps } as unknown as KeySetting
      onActionChange(row, 0, 'macro')
      expect(row.macroSteps).toBe(steps)
    })

    it('does not expand the row for an action without settings', () => {
      const { expandedRow, onActionChange } = useShortcuts()
      const row = { id: 'a' } as KeySetting
      onActionChange(row, 1, 'newtab')
      expect(row.action).toBe('newtab')
      expect(row.macroSteps).toBeUndefined()
      expect(expandedRow.value).toBeNull()
    })
  })

  describe('needsUserScripts', () => {
    const originalChrome = (globalThis as any).chrome

    afterEach(() => {
      vi.unstubAllEnvs()
      ;(globalThis as any).chrome = originalChrome
    })

    it('returns false on Firefox', () => {
      vi.stubEnv('BROWSER', 'firefox')
      const { keys, needsUserScripts } = useShortcuts()
      keys.value = [{ id: 'a', action: 'javascript' } as KeySetting]
      expect(needsUserScripts()).toBe(false)
    })

    it('returns false when no shortcut uses javascript', () => {
      vi.stubEnv('BROWSER', 'chrome')
      ;(globalThis as any).chrome = {}
      const { keys, needsUserScripts } = useShortcuts()
      keys.value = [{ id: 'a', action: 'newtab' } as KeySetting]
      expect(needsUserScripts()).toBe(false)
    })

    it('returns false when the userScripts API is accessible', () => {
      vi.stubEnv('BROWSER', 'chrome')
      ;(globalThis as any).chrome = { userScripts: { register: vi.fn() } }
      const { keys, needsUserScripts } = useShortcuts()
      keys.value = [{ id: 'a', action: 'javascript' } as KeySetting]
      expect(needsUserScripts()).toBe(false)
    })

    it('returns true when accessing userScripts.register throws', () => {
      vi.stubEnv('BROWSER', 'chrome')
      ;(globalThis as any).chrome = {
        get userScripts(): unknown {
          throw new Error('userScripts unavailable')
        },
      }
      const { keys, needsUserScripts } = useShortcuts()
      keys.value = [{ id: 'a', action: 'javascript' } as KeySetting]
      expect(needsUserScripts()).toBe(true)
    })
  })

  describe('saveShortcuts failure', () => {
    it('logs, shows a danger toast and leaves dirty unchanged when saveKeys rejects', async () => {
      const error = new Error('quota')
      mockSaveKeys.mockRejectedValueOnce(error)
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { keys, dirty, saveShortcuts } = useShortcuts()
      const { snackMessage, snackType, dismissSnack } = useToast()
      keys.value = [{ id: 'a', key: 'ctrl+a', action: 'newtab', enabled: true } as KeySetting]
      dirty.value = true

      await saveShortcuts()

      expect(consoleError).toHaveBeenCalledWith('[Shortkeys] Failed to save shortcuts:', error)
      expect(snackType.value).toBe('danger')
      expect(snackMessage.value).toMatch(/^Failed to save shortcuts/)
      expect(dirty.value).toBe(true)
      consoleError.mockRestore()
      dismissSnack()
    })
  })
})
