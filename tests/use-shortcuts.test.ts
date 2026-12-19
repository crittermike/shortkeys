import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
}))

import { useShortcuts } from '../src/composables/useShortcuts'
import { useToast } from '../src/composables/useToast'
import { useImportExport } from '../src/composables/useImportExport'
import { useUndoRedo } from '../src/composables/useUndoRedo'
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

  describe('saveShortcuts', () => {
    it('strips rows with no key and no action and defaults sites before saving', async () => {
      mockSaveKeys.mockClear()
      const { keys, saveShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [
        { id: 'blank' } as KeySetting,
        { id: 'keyOnly', key: 'ctrl+a' } as KeySetting,
        { id: 'actionOnly', action: 'newtab' } as KeySetting,
      ]

      await saveShortcuts()

      expect(keys.value.map((k) => k.id)).toEqual(['keyOnly', 'actionOnly'])
      for (const k of keys.value) {
        expect(k.sites).toBe('')
        expect(k.sitesArray).toEqual([''])
      }
      expect(mockSaveKeys).toHaveBeenCalledTimes(1)
      expect(mockSaveKeys.mock.calls[0][0].map((k: KeySetting) => k.id)).toEqual(['keyOnly', 'actionOnly'])
      dismissSnack()
    })

    it('warns in the save toast about shortcuts missing a key or action', async () => {
      const { keys, saveShortcuts } = useShortcuts()
      const { snackMessage, dismissSnack } = useToast()
      keys.value = [
        { id: 'complete', key: 'ctrl+b', action: 'newtab' } as KeySetting,
        { id: 'keyOnly', key: 'ctrl+a' } as KeySetting,
        { id: 'actionOnly', action: 'newtab' } as KeySetting,
      ]

      await saveShortcuts()
      expect(snackMessage.value).toBe("Shortcuts saved & synced! 2 shortcuts are missing a key or action and won't run.")

      keys.value = [{ id: 'keyOnly', key: 'ctrl+a' } as KeySetting]
      await saveShortcuts()
      expect(snackMessage.value).toBe("Shortcuts saved & synced! 1 shortcut is missing a key or action and won't run.")
      dismissSnack()
    })

    it('counts whitespace-only keys and actions as missing and returns the warning', async () => {
      const { keys, saveShortcuts } = useShortcuts()
      const { snackMessage, dismissSnack } = useToast()
      keys.value = [
        { id: 'blankKey', key: '   ', action: 'newtab' } as KeySetting,
        { id: 'blankAction', key: 'ctrl+a', action: ' ' } as KeySetting,
      ]

      const warning = await saveShortcuts()
      expect(warning).toBe("2 shortcuts are missing a key or action and won't run.")
      expect(snackMessage.value).toBe(`Shortcuts saved & synced! ${warning}`)
      dismissSnack()
    })

    it('skips disabled rows and treats non-string keys or actions as missing', async () => {
      const { keys, saveShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [
        { id: 'disabledDraft', key: 'ctrl+a', enabled: false } as KeySetting,
        { id: 'numericKey', key: 123, action: 'newtab' } as unknown as KeySetting,
      ]

      expect(await saveShortcuts()).toBe("1 shortcut is missing a key or action and won't run.")
      dismissSnack()
    })

    it('shows the plain save toast when every shortcut is complete', async () => {
      const { keys, saveShortcuts } = useShortcuts()
      const { snackMessage, dismissSnack } = useToast()
      keys.value = [{ id: 'complete', key: 'ctrl+b', action: 'newtab' } as KeySetting]

      await saveShortcuts()
      expect(snackMessage.value).toBe('Shortcuts saved & synced!')
      dismissSnack()
    })

    it('keeps existing id and enabled values and fills in missing ones', async () => {
      const { keys, saveShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [
        { id: 'off', key: 'ctrl+a', action: 'newtab', enabled: false } as KeySetting,
        { key: 'ctrl+b', action: 'newtab' } as KeySetting,
      ]

      await saveShortcuts()

      expect(keys.value[0].id).toBe('off')
      expect(keys.value[1].id).toMatch(/^[0-9a-f-]{36}$/)
      expect(keys.value.map((k) => k.enabled)).toEqual([false, true])
      dismissSnack()
    })
  })

  describe('deleteShortcut', () => {
    it('collapses the details panel when the expanded row is deleted', async () => {
      const { keys, expandedRow, deleteShortcut } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [
        { id: 'a', key: 'a', action: 'newtab' } as KeySetting,
        { id: 'b', key: 'b', action: 'newtab' } as KeySetting,
      ]
      expandedRow.value = 1

      await deleteShortcut(1)

      expect(keys.value.map((k) => k.id)).toEqual(['a'])
      expect(expandedRow.value).toBeNull()
      dismissSnack()
    })

    it('leaves the expanded row alone when a different row is deleted', async () => {
      const { keys, expandedRow, deleteShortcut } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [
        { id: 'a', key: 'a', action: 'newtab' } as KeySetting,
        { id: 'b', key: 'b', action: 'newtab' } as KeySetting,
      ]
      expandedRow.value = 0

      await deleteShortcut(1)

      expect(expandedRow.value).toBe(0)
      dismissSnack()
    })
  })

  describe('toggleEnabled', () => {
    it('re-enables a disabled row', () => {
      const { toggleEnabled } = useShortcuts()
      const row = { id: 'a', enabled: false } as KeySetting
      toggleEnabled(row)
      expect(row.enabled).toBe(true)
    })

    it('disables a legacy row with enabled undefined', () => {
      const { toggleEnabled } = useShortcuts()
      const row = { id: 'a' } as KeySetting
      toggleEnabled(row)
      expect(row.enabled).toBe(false)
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

    it('leaves keys and blank drafts untouched when a staged save fails', async () => {
      mockSaveKeys.mockRejectedValueOnce(new Error('quota'))
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { keys, persistShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [{ id: 'a', key: 'a', action: 'newtab' }, { id: 'd', label: 'draft' } as KeySetting]
      const onSaved = vi.fn()

      const result = await persistShortcuts(() => [{ id: 'b', key: 'b', action: 'closetab' } as KeySetting], onSaved)

      expect(result.ok).toBe(false)
      expect(onSaved).not.toHaveBeenCalled()
      expect(keys.value.map((k) => k.id)).toEqual(['a', 'd'])
      expect(keys.value[1]).toMatchObject({ id: 'd', label: 'draft' })
      consoleError.mockRestore()
      dismissSnack()
    })

    it('adds staged rows after a successful save, calling onSaved first and keeping edits made meanwhile', async () => {
      const { keys, dirty, persistShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [{ id: 'a', key: 'a', action: 'newtab' }, { id: 'd', label: 'draft' } as KeySetting]
      let idsWhenSaved: string[] = []
      mockSaveKeys.mockImplementationOnce(async () => {
        keys.value = keys.value.concat({ id: 'c', key: 'c', action: 'newtab' } as KeySetting)
        return 'sync'
      })

      const result = await persistShortcuts(() => [{ id: 'b', key: 'b', action: 'closetab' } as KeySetting], () => {
        idsWhenSaved = keys.value.map((k) => k.id!)
      })

      expect(result.ok).toBe(true)
      expect(mockSaveKeys.mock.calls.at(-1)![0].map((k: KeySetting) => k.id)).toEqual(['a', 'b'])
      expect(idsWhenSaved).toEqual(['a', 'd', 'c'])
      expect(keys.value.map((k) => k.id)).toEqual(['a', 'c', 'b'])
      expect(keys.value[2]).toMatchObject({ enabled: true, sites: '' })
      // The row added while saving was not saved
      expect(dirty.value).toBe(true)
      dismissSnack()
    })

    it('keeps a blank draft that got a key while saving, and saves a detached copy', async () => {
      const { keys, dirty, persistShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      const draft = { id: 'd' } as KeySetting
      keys.value = [{ id: 'a', key: 'a', action: 'newtab' }, draft]
      mockSaveKeys.mockImplementationOnce(async (saved: KeySetting[]) => {
        draft.key = 'ctrl+d'
        keys.value[0].action = 'closetab'
        expect(saved[0].action).toBe('newtab')
        return 'sync'
      })

      await persistShortcuts()

      expect(keys.value.map((k) => k.id)).toEqual(['a', 'd'])
      expect(dirty.value).toBe(true)
      dismissSnack()
    })

    it('does not normalize live rows when the save fails', async () => {
      mockSaveKeys.mockRejectedValueOnce(new Error('quota'))
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { keys, persistShortcuts } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [{ id: 'a', key: 'a', action: 'newtab' }]

      await persistShortcuts()

      expect(keys.value[0]).not.toHaveProperty('sitesArray')
      consoleError.mockRestore()
      dismissSnack()
    })

    it('runs a delete queued during a pending import after it commits, so the import is kept', async () => {
      const { keys, persistShortcuts, deleteShortcut } = useShortcuts()
      const { dismissSnack } = useToast()
      keys.value = [{ id: 'a', key: 'a', action: 'newtab' }, { id: 'x', key: 'x', action: 'newtab' }]
      const calls = mockSaveKeys.mock.calls.length
      let finish!: (area: string) => void
      mockSaveKeys.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))

      const importing = persistShortcuts(() => [{ id: 'b', key: 'b', action: 'closetab' } as KeySetting])
      await vi.waitFor(() => expect(mockSaveKeys.mock.calls.length).toBe(calls + 1))
      const deleting = deleteShortcut(1)
      finish('sync')
      await Promise.all([importing, deleting])

      expect(mockSaveKeys.mock.calls.at(-1)![0].map((k: KeySetting) => k.id)).toEqual(['a', 'b'])
      expect(keys.value.map((k) => k.id)).toEqual(['a', 'b'])
      dismissSnack()
    })

    it('runs Undo pressed during a pending import after it commits, so ids never collide', async () => {
      const { keys, persistShortcuts } = useShortcuts()
      const { init, undoStack, redoStack, pushUndo, undo } = useUndoRedo()
      const { dismissSnack } = useToast()
      init(keys)
      // x was deleted earlier and can be restored by Undo
      undoStack.value = [[{ id: 'a', key: 'a', action: 'newtab' }, { id: 'x', key: 'x', action: 'newtab' }]]
      redoStack.value = []
      keys.value = [{ id: 'a', key: 'a', action: 'newtab' }]
      const calls = mockSaveKeys.mock.calls.length
      let finish!: (area: string) => void
      mockSaveKeys.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))

      const importing = persistShortcuts(
        () => [{ id: 'x', key: 'b', action: 'closetab' } as KeySetting],
        () => pushUndo('Shortcuts imported'),
      )
      await vi.waitFor(() => expect(mockSaveKeys.mock.calls.length).toBe(calls + 1))
      const undoing = undo()
      finish('sync')
      await Promise.all([importing, undoing])

      // Undo undid the import instead of restoring the deleted x alongside the imported x
      expect(keys.value.map((k) => k.id)).toEqual(['a'])
      dismissSnack()
    })

    it('keeps the pasted JSON and the failure toast when an import cannot be saved', async () => {
      mockSaveKeys.mockRejectedValueOnce(new Error('quota'))
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { keys } = useShortcuts()
      const { snackMessage, snackType, dismissSnack } = useToast()
      const { importJson, importKeys } = useImportExport()
      keys.value = []
      const json = JSON.stringify([{ key: 'ctrl+b', action: 'newtab' }])
      importJson.value = json

      await importKeys()

      expect(mockSaveKeys).toHaveBeenCalled()
      expect(importJson.value).toBe(json)
      expect(snackType.value).toBe('danger')
      expect(snackMessage.value).toMatch(/^Failed to save shortcuts/)
      consoleError.mockRestore()
      dismissSnack()
    })
  })
})
