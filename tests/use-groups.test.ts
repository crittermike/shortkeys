import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
  saveGroupSettings: vi.fn().mockResolvedValue(undefined),
  loadGroupSettings: vi.fn().mockResolvedValue({}),
}))

import { useGroups, DEFAULT_GROUP } from '../src/composables/useGroups'
import { useShortcuts } from '../src/composables/useShortcuts'
import { useSearch } from '../src/composables/useSearch'
import { saveGroupSettings, loadGroupSettings } from '@/utils/storage'
import type { KeySetting } from '../src/utils/url-matching'

let nextId = 0
function makeKey(overrides: Partial<KeySetting> = {}): KeySetting {
  return { id: `k${nextId++}`, key: 'ctrl+a', action: 'newtab', enabled: true, ...overrides } as KeySetting
}

describe('useGroups', () => {
  const { keys } = useShortcuts()

  beforeEach(() => {
    vi.mocked(saveGroupSettings).mockClear()
    useSearch().searchQuery.value = ''
    keys.value = []
  })

  describe('groupNames', () => {
    it('puts DEFAULT_GROUP first and maps ungrouped shortcuts to it', () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey(), makeKey({ group: 'Play' }), makeKey({ group: 'Work' })]
      const { groupNames, groupedIndices } = useGroups()
      expect(groupNames.value).toEqual([DEFAULT_GROUP, 'Work', 'Play'])
      expect(groupedIndices.value.get(DEFAULT_GROUP)).toEqual([1])
      expect(groupedIndices.value.get('Work')).toEqual([0, 3])
    })

    it('includes DEFAULT_GROUP even when every shortcut is grouped', () => {
      keys.value = [makeKey({ group: 'Work' })]
      expect(useGroups().groupNames.value).toEqual([DEFAULT_GROUP, 'Work'])
    })
  })

  describe('toggleGroupEnabled / isGroupAllEnabled', () => {
    it('disables every shortcut in a fully enabled group', () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey({ group: 'Work', enabled: undefined }), makeKey()]
      const { toggleGroupEnabled, isGroupAllEnabled } = useGroups()
      expect(isGroupAllEnabled('Work')).toBe(true)
      toggleGroupEnabled('Work')
      expect(keys.value.map((k) => k.enabled)).toEqual([false, false, true])
      expect(isGroupAllEnabled('Work')).toBe(false)
    })

    it('enables every shortcut in a partially enabled group', () => {
      keys.value = [makeKey({ group: 'Work', enabled: false }), makeKey({ group: 'Work' }), makeKey({ enabled: false })]
      const { toggleGroupEnabled, isGroupAllEnabled } = useGroups()
      expect(isGroupAllEnabled('Work')).toBe(false)
      toggleGroupEnabled('Work')
      expect(keys.value.map((k) => k.enabled)).toEqual([true, true, false])
      expect(isGroupAllEnabled('Work')).toBe(true)
    })

    it('reports an empty group as not all enabled', () => {
      expect(useGroups().isGroupAllEnabled('Missing')).toBe(false)
    })
  })

  describe('finishRenameGroup', () => {
    it('trims the new name and renames the group', () => {
      keys.value = [makeKey({ group: 'Old' }), makeKey()]
      const { newGroupName, editingGroupName, finishRenameGroup } = useGroups()
      editingGroupName.value = 'Old'
      newGroupName.value = '  New  '
      finishRenameGroup('Old')
      expect(keys.value.map((k) => k.group)).toEqual(['New', undefined])
      expect(editingGroupName.value).toBeNull()
    })

    it.each(['Old', '   '])('ignores an unchanged or empty name (%j)', (name) => {
      keys.value = [makeKey({ group: 'Old' })]
      const { newGroupName, editingGroupName, groupSettings, finishRenameGroup } = useGroups()
      groupSettings.Old = { activateOn: 'example.com' }
      editingGroupName.value = 'Old'
      newGroupName.value = name
      finishRenameGroup('Old')
      expect(keys.value[0].group).toBe('Old')
      expect(groupSettings.Old).toEqual({ activateOn: 'example.com' })
      expect(saveGroupSettings).not.toHaveBeenCalled()
      expect(editingGroupName.value).toBeNull()
    })

    it('clears group when renaming to DEFAULT_GROUP', () => {
      keys.value = [makeKey({ group: 'Old' })]
      const { newGroupName, finishRenameGroup } = useGroups()
      newGroupName.value = DEFAULT_GROUP
      finishRenameGroup('Old')
      expect(keys.value[0].group).toBeUndefined()
    })

    it('renames ungrouped shortcuts when renaming DEFAULT_GROUP', () => {
      keys.value = [makeKey()]
      const { newGroupName, finishRenameGroup } = useGroups()
      newGroupName.value = 'Mine'
      finishRenameGroup(DEFAULT_GROUP)
      expect(keys.value[0].group).toBe('Mine')
    })

    it('migrates group settings to the new name and persists them', () => {
      keys.value = [makeKey({ group: 'Old' })]
      const { newGroupName, groupSettings, finishRenameGroup } = useGroups()
      groupSettings.Old = { activateOn: 'example.com' }
      newGroupName.value = 'New'
      finishRenameGroup('Old')
      expect(groupSettings.Old).toBeUndefined()
      expect(groupSettings.New).toEqual({ activateOn: 'example.com' })
      expect(saveGroupSettings).toHaveBeenCalledWith({ New: { activateOn: 'example.com' } })
    })
  })

  describe('persistGroupSettings', () => {
    it('saves only groups with non-blank activateOn or deactivateOn', async () => {
      const { groupSettings, persistGroupSettings } = useGroups()
      groupSettings.A = { activateOn: 'a.com' }
      groupSettings.B = { deactivateOn: 'b.com' }
      groupSettings.C = { activateOn: '   ', deactivateOn: '' }
      groupSettings.D = {}
      await persistGroupSettings()
      expect(saveGroupSettings).toHaveBeenCalledWith({
        A: { activateOn: 'a.com' },
        B: { deactivateOn: 'b.com' },
      })
    })
  })

  describe('loadGroupSettingsFromStorage', () => {
    it('replaces existing settings with stored settings', async () => {
      vi.mocked(loadGroupSettings).mockResolvedValueOnce({ Stored: { activateOn: 's.com' } })
      const { groupSettings, loadGroupSettingsFromStorage } = useGroups()
      groupSettings.Stale = { activateOn: 'x.com' }
      await loadGroupSettingsFromStorage()
      expect({ ...groupSettings }).toEqual({ Stored: { activateOn: 's.com' } })
    })
  })

  describe('deleteGroup', () => {
    it("removes only that group's shortcuts and settings", () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey(), makeKey({ group: 'Play' }), makeKey({ group: 'Work' })]
      const { groupSettings, deleteGroup } = useGroups()
      groupSettings.Work = { activateOn: 'w.com' }
      groupSettings.Play = { activateOn: 'p.com' }
      deleteGroup('Work')
      expect(keys.value.map((k) => k.group)).toEqual([undefined, 'Play'])
      expect(groupSettings.Work).toBeUndefined()
      expect(groupSettings.Play).toEqual({ activateOn: 'p.com' })
      expect(saveGroupSettings).toHaveBeenCalledWith({ Play: { activateOn: 'p.com' } })
    })

    it('deletes ungrouped shortcuts and default-group settings when deleting DEFAULT_GROUP', () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey()]
      const { groupSettings, deleteGroup } = useGroups()
      groupSettings[DEFAULT_GROUP] = { activateOn: 'd.com' }
      groupSettings.Work = { activateOn: 'w.com' }
      deleteGroup(DEFAULT_GROUP)
      expect(keys.value.map((k) => k.group)).toEqual(['Work'])
      expect(groupSettings[DEFAULT_GROUP]).toBeUndefined()
      expect(saveGroupSettings).toHaveBeenCalledWith({ Work: { activateOn: 'w.com' } })
    })

    it('does not save settings when the deleted group has none', () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey()]
      useGroups().deleteGroup(DEFAULT_GROUP)
      expect(keys.value.map((k) => k.group)).toEqual(['Work'])
      expect(saveGroupSettings).not.toHaveBeenCalled()
    })
  })
})
