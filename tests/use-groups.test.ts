import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  saveKeys: vi.fn().mockResolvedValue('sync'),
  loadKeys: vi.fn().mockResolvedValue(null),
  saveGroupSettings: vi.fn().mockResolvedValue(undefined),
  loadGroupSettings: vi.fn().mockResolvedValue({}),
}))

import { useGroups } from '../src/composables/useGroups'
import { DEFAULT_GROUP } from '../src/utils/default-group'
import { useShortcuts } from '../src/composables/useShortcuts'
import { useSearch } from '../src/composables/useSearch'
import { useUndoRedo } from '../src/composables/useUndoRedo'
import { useToast } from '../src/composables/useToast'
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

    it('leaves shortcuts unchanged but still pushes undo for a group with no shortcuts', () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey({ enabled: false })]
      const { undoStack, lastActionLabel, init } = useUndoRedo()
      init(keys)
      undoStack.value = []
      useGroups().toggleGroupEnabled('Missing')
      expect(keys.value.map((k) => k.enabled)).toEqual([true, false])
      expect(undoStack.value).toHaveLength(1)
      expect(lastActionLabel.value).toBe('Group toggled')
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

    it('reports zero deletions for a group with no shortcuts', () => {
      keys.value = [makeKey({ group: 'Work' }), makeKey()]
      const before = keys.value.map((k) => k.id)
      useUndoRedo().init(keys)
      const { snackMessage, snackAction, dismissSnack } = useToast()
      useGroups().deleteGroup('Missing')
      expect(keys.value.map((k) => k.id)).toEqual(before)
      expect(saveGroupSettings).not.toHaveBeenCalled()
      expect(snackMessage.value).toBe('Deleted 0 shortcuts in "Missing"')
      expect(snackAction.value?.label).toBe('Undo')
      dismissSnack()
    })
  })

  describe('hasGroupSiteRules', () => {
    it('is false without settings or with only blank rules', () => {
      const { groupSettings, hasGroupSiteRules } = useGroups()
      groupSettings.Blank = { activateOn: '  ', deactivateOn: '\n' }
      expect(hasGroupSiteRules('Missing')).toBe(false)
      expect(hasGroupSiteRules('Blank')).toBe(false)
    })

    it('is true when activateOn or deactivateOn is set', () => {
      const { groupSettings, hasGroupSiteRules } = useGroups()
      groupSettings.A = { activateOn: 'a.com' }
      groupSettings.D = { deactivateOn: 'd.com' }
      expect(hasGroupSiteRules('A')).toBe(true)
      expect(hasGroupSiteRules('D')).toBe(true)
    })
  })

  describe('toggleGroupCollapse', () => {
    it('adds and then removes a group from collapsedGroups', () => {
      const { collapsedGroups, toggleGroupCollapse } = useGroups()
      toggleGroupCollapse('Work')
      expect(collapsedGroups.value.has('Work')).toBe(true)
      toggleGroupCollapse('Work')
      expect(collapsedGroups.value.has('Work')).toBe(false)
    })

    it('keeps collapsed groups hidden while filtering when the flag is off', () => {
      const { visibleCollapsedGroups, toggleGroupCollapse } = useGroups()
      toggleGroupCollapse('Work')
      useSearch().searchQuery.value = 'tab'
      expect(visibleCollapsedGroups.value.has('Work')).toBe(true)
    })

    describe('options-search-expand-groups flag', () => {
      beforeEach(() => {
        vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'shortkeys-flag-options-search-expand-groups' ? 'on' : null) })
      })
      afterEach(() => {
        vi.unstubAllGlobals()
      })

      it('expands collapsed groups while the filter is active and restores them after', () => {
        const { collapsedGroups, visibleCollapsedGroups, toggleGroupCollapse } = useGroups()
        toggleGroupCollapse('Work')
        useSearch().searchQuery.value = 'tab'
        expect(visibleCollapsedGroups.value.has('Work')).toBe(false)
        useSearch().searchQuery.value = '  '
        expect(visibleCollapsedGroups.value.has('Work')).toBe(true)
        expect(collapsedGroups.value.has('Work')).toBe(true)
      })

      it('scopes collapses made while filtering to that filter', () => {
        const { collapsedGroups, visibleCollapsedGroups, toggleGroupCollapse } = useGroups()
        useSearch().searchQuery.value = 'tab'
        toggleGroupCollapse('Play')
        expect(visibleCollapsedGroups.value.has('Play')).toBe(true)
        expect(collapsedGroups.value.has('Play')).toBe(false)
        useSearch().searchQuery.value = ''
        useSearch().searchQuery.value = 'tab'
        expect(visibleCollapsedGroups.value.has('Play')).toBe(false)
      })

      it('resets filter-scoped collapses when one filter replaces another', () => {
        const { visibleCollapsedGroups, toggleGroupCollapse } = useGroups()
        useSearch().searchQuery.value = 'alpha'
        toggleGroupCollapse('Play')
        expect(visibleCollapsedGroups.value.has('Play')).toBe(true)
        useSearch().searchQuery.value = 'beta'
        expect(visibleCollapsedGroups.value.has('Play')).toBe(false)
      })
    })
  })

  describe('startRenameGroup', () => {
    it('sets the editing group and prefills the new name', () => {
      const { editingGroupName, newGroupName, startRenameGroup } = useGroups()
      startRenameGroup('Work')
      expect(editingGroupName.value).toBe('Work')
      expect(newGroupName.value).toBe('Work')
    })
  })

  describe('addShortcutToGroup', () => {
    it('adds an enabled shortcut in the named group', () => {
      useGroups().addShortcutToGroup('Work')
      expect(keys.value).toHaveLength(1)
      expect(keys.value[0]).toMatchObject({ enabled: true, group: 'Work' })
      expect(keys.value[0].id).toEqual(expect.any(String))
    })

    it('leaves group undefined for DEFAULT_GROUP', () => {
      useGroups().addShortcutToGroup(DEFAULT_GROUP)
      expect(keys.value[0].enabled).toBe(true)
      expect(keys.value[0].group).toBeUndefined()
    })
  })

  describe('createNewGroup', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it.each([null, '', '   '])('ignores a cancelled or blank name (%j)', (answer) => {
      vi.stubGlobal('prompt', vi.fn().mockReturnValue(answer))
      useGroups().createNewGroup()
      expect(keys.value).toEqual([])
    })

    it('adds an enabled shortcut in the trimmed group', () => {
      const prompt = vi.fn().mockReturnValue('  Work  ')
      vi.stubGlobal('prompt', prompt)
      useGroups().createNewGroup()
      expect(prompt).toHaveBeenCalledWith('New group name:')
      expect(keys.value).toHaveLength(1)
      expect(keys.value[0]).toMatchObject({ enabled: true, group: 'Work' })
    })
  })

  describe('toggleGroupMenu / closeGroupMenus', () => {
    it('opens, switches, closes and clears the group menu', () => {
      const { groupMenuOpen, toggleGroupMenu, closeGroupMenus } = useGroups()
      toggleGroupMenu('Work')
      expect(groupMenuOpen.value).toBe('Work')
      toggleGroupMenu('Play')
      expect(groupMenuOpen.value).toBe('Play')
      toggleGroupMenu('Play')
      expect(groupMenuOpen.value).toBeNull()
      toggleGroupMenu('Work')
      closeGroupMenus()
      expect(groupMenuOpen.value).toBeNull()
    })
  })

  describe('toggleGroupSiteFilter', () => {
    it('expands a group and initialises missing settings, then collapses it', () => {
      const { expandedGroupSiteFilter, groupSettings, toggleGroupSiteFilter } = useGroups()
      toggleGroupSiteFilter('Work')
      expect(expandedGroupSiteFilter.value).toBe('Work')
      expect(groupSettings.Work).toEqual({})
      toggleGroupSiteFilter('Work')
      expect(expandedGroupSiteFilter.value).toBeNull()
      expect(groupSettings.Work).toEqual({})
    })

    it('keeps existing settings when expanding', () => {
      const { expandedGroupSiteFilter, groupSettings, toggleGroupSiteFilter } = useGroups()
      groupSettings.Work = { activateOn: 'w.com' }
      toggleGroupSiteFilter('Play')
      toggleGroupSiteFilter('Work')
      expect(expandedGroupSiteFilter.value).toBe('Work')
      expect(groupSettings.Work).toEqual({ activateOn: 'w.com' })
    })
  })
})
