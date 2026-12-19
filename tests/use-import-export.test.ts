import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import type { KeySetting } from '../src/utils/url-matching'

const mocks = vi.hoisted(() => ({
  keys: null as any,
  showSnack: null as any,
  hasConsent: null as any,
  persistShortcuts: null as any,
  removeSavedShortcuts: null as any,
  saveKeys: vi.fn(),
}))

vi.mock('../src/composables/useShortcuts', () => ({
  useShortcuts: () => ({
    keys: mocks.keys, ensureIds: vi.fn(), persistShortcuts: mocks.persistShortcuts, removeSavedShortcuts: mocks.removeSavedShortcuts,
  }),
}))
vi.mock('@/utils/storage', () => ({ saveKeys: mocks.saveKeys }))
vi.mock('../src/composables/useToast', () => ({
  useToast: () => ({ showSnack: mocks.showSnack }),
}))
vi.mock('@/utils/firefox-consent', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/utils/firefox-consent')>()
  return { ...actual, hasFirefoxDataConsent: (...args: any[]) => mocks.hasConsent(...args) }
})

const writeText = vi.fn()
const open = vi.fn()

async function load() {
  const mod = await import('../src/composables/useImportExport')
  return mod.useImportExport()
}

function decodeShareUrl(url: string) {
  const prefix = 'https://shortkeys.app/share#'
  expect(url.startsWith(prefix)).toBe(true)
  return JSON.parse(decodeURIComponent(escape(atob(url.slice(prefix.length)))))
}

function packFromIssueUrl(url: string) {
  const parsed = new URL(url)
  expect(`${parsed.origin}${parsed.pathname}`).toBe('https://github.com/crittermike/shortkeys/issues/new')
  const body = parsed.searchParams.get('body')!
  const json = body.match(/```json\n([\s\S]*?)\n```/)![1]
  return JSON.parse(json)
}

beforeEach(() => {
  mocks.keys = ref<KeySetting[]>([])
  mocks.showSnack = vi.fn()
  mocks.hasConsent = vi.fn().mockResolvedValue(true)
  mocks.persistShortcuts = vi.fn().mockResolvedValue({ ok: true, warning: '' })
  mocks.removeSavedShortcuts = vi.fn().mockResolvedValue(undefined)
  mocks.saveKeys.mockReset().mockResolvedValue('sync')
  writeText.mockReset()
  open.mockReset()
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('window', { open })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useImportExport.importKeys', () => {
  it('imports a single shortcut object as one shortcut', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(mocks.keys.value).toHaveLength(2)
    expect(mocks.keys.value[1]).toMatchObject({ key: 'ctrl+b', action: 'newtab' })
    expect(mocks.showSnack).toHaveBeenCalledWith('Imported successfully! Added 1 shortcut.')
    expect(importJson.value).toBe('')
  })

  it('drops null, empty and key-less/action-less entries', async () => {
    const { importKeys, importJson } = await load()
    importJson.value = JSON.stringify([null, {}, { label: 'x' }, { key: 'ctrl+b', action: 'newtab' }])
    await importKeys()
    expect(mocks.keys.value).toEqual([{ id: expect.any(String), key: 'ctrl+b', action: 'newtab' }])
    expect(mocks.showSnack).toHaveBeenCalledWith('Imported successfully! Added 1 shortcut. Skipped 3 entries without a key or action.')
  })

  it('counts several imported shortcuts and a single skipped entry', async () => {
    const { importKeys, importJson } = await load()
    importJson.value = JSON.stringify([{ key: 'ctrl+b', action: 'newtab' }, { key: 'ctrl+c', action: 'closetab' }, {}])
    await importKeys()
    expect(mocks.showSnack).toHaveBeenCalledWith('Imported successfully! Added 2 shortcuts. Skipped 1 entry without a key or action.')
  })

  it.each([
    ['an empty array', '[]'],
    ['only invalid entries', JSON.stringify([null, {}, { label: 'x' }])],
    ['a JSON value that is not a shortcut', '"hello"'],
  ])('reports an error and saves nothing for %s', async (_name, json) => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    const { importKeys, importJson } = await load()
    importJson.value = json
    await importKeys()
    expect(mocks.persistShortcuts).not.toHaveBeenCalled()
    expect(mocks.keys.value).toHaveLength(1)
    expect(importJson.value).toBe(json)
    expect(mocks.showSnack).toHaveBeenCalledWith('No shortcuts to import. Each shortcut needs a "key" or an "action".', 'danger')
  })

  it('keeps the incomplete-shortcuts warning from saving in the import toast', async () => {
    mocks.persistShortcuts.mockResolvedValue({ ok: true, warning: "1 shortcut is missing a key or action and won't run." })
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b"}'
    await importKeys()
    expect(mocks.showSnack).toHaveBeenCalledWith("Imported successfully! Added 1 shortcut. 1 shortcut is missing a key or action and won't run.")
  })

  it('gives re-imported shortcuts fresh ids when their ids are already taken', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    const { importKeys, importJson } = await load()
    importJson.value = JSON.stringify([
      { id: 'a', key: 'ctrl+a', action: 'closetab' },
      { id: 'b', key: 'ctrl+b', action: 'newtab' },
      { id: 'b', key: 'ctrl+c', action: 'newtab' },
    ])
    await importKeys()
    const ids = mocks.keys.value.map((k: any) => k.id)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
    expect(ids[0]).toBe('a')
    expect(ids[2]).toBe('b')
  })

  it('rolls back a failed import so a retry adds the batch once', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockResolvedValueOnce({ ok: false, warning: '' })
    const { importKeys, importJson } = await load()
    const json = '{"key":"ctrl+b","action":"newtab"}'
    importJson.value = json
    await importKeys()
    expect(mocks.keys.value.map((k: any) => k.id)).toEqual(['a'])
    expect(importJson.value).toBe(json)
    expect(mocks.showSnack).not.toHaveBeenCalledWith(expect.stringContaining('Imported successfully'))

    await importKeys()
    expect(mocks.keys.value).toHaveLength(2)
    expect(mocks.keys.value[1]).toMatchObject({ key: 'ctrl+b', action: 'newtab' })
    expect(mocks.showSnack).toHaveBeenCalledWith('Imported successfully! Added 1 shortcut.')
    expect(importJson.value).toBe('')
  })

  it('removes a failed batch from storage, since an overlapping save may have stored it', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockResolvedValueOnce({ ok: false, warning: '' })
    const { importKeys, importJson } = await load()
    importJson.value = '{"id":"b","key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(mocks.removeSavedShortcuts).toHaveBeenCalledWith(new Set(['b']))
    expect(mocks.saveKeys).not.toHaveBeenCalled()
  })

  it('retries the removal once, then says the failed batch may still be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.persistShortcuts.mockResolvedValueOnce({ ok: false, warning: '' })
    mocks.removeSavedShortcuts.mockRejectedValue(new Error('quota'))
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(mocks.removeSavedShortcuts).toHaveBeenCalledTimes(2)
    expect(mocks.showSnack).toHaveBeenLastCalledWith(expect.stringMatching(/may still be saved/), 'danger')
  })

  it('touches no storage when the list fails before saving, and rolls back a non-string id', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockRejectedValueOnce(new TypeError('sites.split is not a function'))
    const { importKeys, importJson } = await load()
    importJson.value = '{"id":{},"key":"j","action":"scrolldown","sites":42}'
    await importKeys()
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
    expect(mocks.removeSavedShortcuts).not.toHaveBeenCalled()
    expect(mocks.saveKeys).not.toHaveBeenCalled()
    expect(mocks.showSnack).toHaveBeenCalledWith('Failed to save shortcuts. Please try again.', 'danger')
  })

  it('runs imports one at a time, so a failed rollback cannot remove a later import of the same id', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    let failFirst!: () => void
    const events: string[] = []
    mocks.persistShortcuts
      .mockImplementationOnce(() => new Promise((resolve) => { failFirst = () => resolve({ ok: false, warning: '' }) }))
      .mockImplementationOnce(async () => { events.push('second save'); return { ok: true, warning: '' } })
    mocks.removeSavedShortcuts.mockImplementation(async () => { events.push('first rollback') })
    const { importKeys, importJson } = await load()
    importJson.value = '{"id":"b","key":"ctrl+b","action":"newtab"}'
    const first = importKeys()
    await undoRedo.undo()
    undoRedo.redoStack.value = []
    const second = importKeys()
    failFirst()
    await Promise.all([first, second])
    expect(events).toEqual(['first rollback', 'second save'])
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a', 'b'])
  })

  it('keeps edits made while a failed import was saving and drops its undo entry', async () => {
    const { useUndoRedo } = await import('../src/composables/useUndoRedo')
    const undoRedo = useUndoRedo()
    undoRedo.init(mocks.keys)
    undoRedo.undoStack.value = []
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockImplementationOnce(async () => {
      mocks.keys.value[0].label = 'edited'
      mocks.keys.value.push({ id: 'c', key: 'ctrl+c', action: 'newtab' })
      return { ok: false, warning: '' }
    })
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(mocks.keys.value).toEqual([
      { id: 'a', key: 'ctrl+a', action: 'closetab', label: 'edited' },
      { id: 'c', key: 'ctrl+c', action: 'newtab' },
    ])
    expect(undoRedo.undoStack.value).toHaveLength(0)
  })

  async function freshUndoRedo() {
    const { useUndoRedo } = await import('../src/composables/useUndoRedo')
    const undoRedo = useUndoRedo()
    undoRedo.init(mocks.keys)
    undoRedo.undoStack.value = []
    undoRedo.redoStack.value = []
    return undoRedo
  }

  it('restores redo history and the evicted oldest undo entry when a failed import had no later history', async () => {
    const undoRedo = await freshUndoRedo()
    const full = Array.from({ length: undoRedo.MAX_UNDO_DEPTH }, (_, i) => [{ id: `u${i}`, key: 'x', action: 'newtab' }])
    undoRedo.undoStack.value = full.map((s) => [...s])
    undoRedo.redoStack.value = [[{ id: 'r', key: 'y', action: 'newtab' }]]
    undoRedo.lastActionLabel.value = 'Group toggled'
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockResolvedValueOnce({ ok: false, warning: '' })
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(undoRedo.undoStack.value).toEqual(full)
    expect(undoRedo.redoStack.value).toEqual([[{ id: 'r', key: 'y', action: 'newtab' }]])
    expect(undoRedo.lastActionLabel.value).toBe('Group toggled')
  })

  it('does not bring a failed import back when undoing an edit made while it was saving', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab', enabled: true }]
    mocks.persistShortcuts.mockImplementationOnce(async () => {
      undoRedo.pushUndo('Group toggled')
      mocks.keys.value = mocks.keys.value.map((k: KeySetting) => ({ ...k, enabled: false }))
      return { ok: false, warning: '' }
    })
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
    await undoRedo.undo()
    expect(mocks.keys.value).toEqual([{ id: 'a', key: 'ctrl+a', action: 'closetab', enabled: true }])
    expect(undoRedo.undoStack.value).toHaveLength(0)
  })

  it('does not bring a failed import back when redoing after an undo made while it was saving', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockImplementationOnce(async () => {
      await undoRedo.undo()
      return { ok: false, warning: '' }
    })
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
    await undoRedo.redo()
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
  })

  it('leaves no failed batch in history when overlapping imports fail in start order', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    const saves: Array<() => void> = []
    mocks.persistShortcuts.mockImplementation(
      () => new Promise((resolve) => saves.push(() => resolve({ ok: false, warning: '' }))),
    )
    const { importKeys, importJson } = await load()
    const runs = ['b', 'c', 'd'].map((k) => {
      importJson.value = `{"id":"${k}","key":"ctrl+${k}","action":"newtab"}`
      return importKeys()
    })
    // Imports are queued, so each save starts only after the previous import finished
    for (let i = 0; i < runs.length; i++) {
      await vi.waitFor(() => expect(saves).toHaveLength(i + 1))
      saves[i]()
      await runs[i]
    }
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
    const ids = [...undoRedo.undoStack.value, ...undoRedo.redoStack.value].flat().map((k) => k.id)
    expect(ids.every((id) => id === 'a')).toBe(true)
    await undoRedo.undo()
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
  })

  it('gives a re-imported shortcut a fresh id when a deleted original is still in undo history', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    undoRedo.pushUndo('Shortcut deleted')
    mocks.keys.value = []
    mocks.persistShortcuts.mockImplementationOnce(async () => {
      undoRedo.pushUndo('Group toggled')
      return { ok: false, warning: '' }
    })
    const { importKeys, importJson } = await load()
    importJson.value = '{"id":"a","key":"ctrl+a","action":"closetab"}'
    await importKeys()
    await undoRedo.undo()
    await undoRedo.undo()
    expect(mocks.keys.value).toEqual([{ id: 'a', key: 'ctrl+a', action: 'closetab' }])
  })

  it('does not clear JSON pasted while the import was saving', async () => {
    const { importKeys, importJson } = await load()
    mocks.persistShortcuts.mockImplementationOnce(async () => {
      importJson.value = '{"key":"ctrl+d","action":"newtab"}'
      return { ok: true, warning: '' }
    })
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(importJson.value).toBe('{"key":"ctrl+d","action":"newtab"}')
    expect(mocks.showSnack).toHaveBeenCalledWith('Imported successfully! Added 1 shortcut.')
  })
})

describe('useImportExport.copyExport', () => {
  it('copies the shortcuts as formatted JSON', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+b', action: 'newtab' }]
    const { copyExport } = await load()
    await copyExport()
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(mocks.keys.value, null, 2))
    expect(mocks.showSnack).toHaveBeenCalledWith('Copied to clipboard!')
  })

  it('shows a danger snack and no success message when the clipboard write rejects', async () => {
    writeText.mockRejectedValue(new Error('Document is not focused'))
    const { copyExport } = await load()
    await copyExport()
    expect(mocks.showSnack).toHaveBeenCalledWith(expect.any(String), 'danger')
    expect(mocks.showSnack).not.toHaveBeenCalledWith('Copied to clipboard!')
  })
})

describe('useImportExport.generateShareLink', () => {
  it('encodes all shortcuts, round-trips non-ASCII text and fills missing labels', async () => {
    mocks.keys.value = [
      { id: 'a', key: 'ctrl+é', action: 'javascript', label: 'Café ☕ 日本', code: 'alert("ñ 🚀")' },
      { id: 'b', key: 'ctrl+t', action: 'newtab' },
      { id: 'c', key: 'ctrl+u', action: 'not-a-real-action' },
    ]
    const { generateShareLink, shareLink } = await load()
    await generateShareLink()

    const decoded = decodeShareUrl(shareLink.value)
    expect(decoded).toHaveLength(3)
    expect(decoded[0]).toMatchObject({ key: 'ctrl+é', label: 'Café ☕ 日本', code: 'alert("ñ 🚀")' })
    expect(decoded[1].label).toBe('New tab')
    expect(decoded[2].label).toBe('not-a-real-action')
    expect(writeText).toHaveBeenCalledWith(shareLink.value)
    expect(mocks.showSnack).toHaveBeenCalledWith('Share link copied!')
  })

  it('shows a danger snack when the share link cannot be generated', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+b', action: 'newtab' }]
    vi.stubGlobal('btoa', () => { throw new Error('encode failed') })
    const { generateShareLink, shareLink } = await load()
    await generateShareLink()
    expect(shareLink.value).toBe('')
    expect(writeText).not.toHaveBeenCalled()
    expect(mocks.showSnack).toHaveBeenCalledWith('Failed to generate share link', 'danger')
    expect(mocks.showSnack).not.toHaveBeenCalledWith('Share link copied!')
  })

  it('keeps the share link visible but shows a danger snack when the clipboard write rejects', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+b', action: 'newtab' }]
    writeText.mockRejectedValue(new Error('clipboard denied'))
    const { generateShareLink, shareLink } = await load()
    await generateShareLink()
    expect(shareLink.value).toMatch(/^https:\/\/shortkeys\.app\/share#/)
    expect(mocks.showSnack).toHaveBeenCalledWith(expect.any(String), 'danger')
    expect(mocks.showSnack).not.toHaveBeenCalledWith('Share link copied!')
  })
})

describe('useImportExport.shareGroup', () => {
  beforeEach(() => {
    mocks.keys.value = [
      { id: 'a', key: 'a', action: 'newtab' },
      { id: 'b', key: 'b', action: 'closetab', group: 'Work' },
      { id: 'c', key: 'c', action: 'reload', group: 'My Shortcuts' },
    ]
  })

  it('shares only the shortcuts in the named group', async () => {
    const { shareGroup } = await load()
    await shareGroup('Work')
    const decoded = decodeShareUrl(writeText.mock.calls[0][0])
    expect(decoded.map((k: KeySetting) => k.id)).toEqual(['b'])
    expect(mocks.showSnack).toHaveBeenCalledWith('Share link for "Work" copied!')
  })

  it('treats ungrouped shortcuts as the default group', async () => {
    const { shareGroup } = await load()
    await shareGroup('My Shortcuts')
    const decoded = decodeShareUrl(writeText.mock.calls[0][0])
    expect(decoded.map((k: KeySetting) => k.id)).toEqual(['a', 'c'])
  })

  it('fills in each shared label from the custom label, the registry label, then the raw action', async () => {
    mocks.keys.value = [
      { id: 'a', key: 'a', action: 'newtab', group: 'Work', label: 'Fresh tab' },
      { id: 'b', key: 'b', action: 'closetab', group: 'Work' },
      { id: 'c', key: 'c', action: 'no-such-action', group: 'Work' },
    ]
    const { shareGroup } = await load()
    await shareGroup('Work')
    const decoded = decodeShareUrl(writeText.mock.calls[0][0])
    expect(decoded.map((k: KeySetting) => k.label)).toEqual(['Fresh tab', 'Close tab', 'no-such-action'])
  })

  it('shows a danger snack when copying the group link fails', async () => {
    writeText.mockRejectedValue(new Error('clipboard denied'))
    const { shareGroup } = await load()
    await shareGroup('Work')
    expect(mocks.showSnack).toHaveBeenCalledWith(expect.any(String), 'danger')
    expect(mocks.showSnack).not.toHaveBeenCalledWith('Share link for "Work" copied!')
  })

  it('shows a danger snack and copies nothing when the group link cannot be generated', async () => {
    vi.stubGlobal('btoa', () => { throw new Error('encode failed') })
    const { shareGroup } = await load()
    await shareGroup('Work')
    expect(mocks.showSnack).toHaveBeenCalledWith('Failed to generate share link', 'danger')
    expect(writeText).not.toHaveBeenCalled()
    expect(mocks.showSnack).not.toHaveBeenCalledWith('Share link for "Work" copied!')
  })
})

describe('useImportExport.publishToCommunity', () => {
  beforeEach(() => {
    mocks.keys.value = [
      { id: 'a', key: 'a', action: 'newtab', enabled: true, group: 'Work', label: 'Neue Registerkarte' },
      { id: 'b', key: 'b', action: 'closetab', enabled: false, group: 'Work' },
      { id: 'c', key: 'c', action: 'reload' },
    ]
  })

  it('refuses an empty group without opening a window', async () => {
    const { publishToCommunity } = await load()
    await publishToCommunity('Empty')
    expect(open).not.toHaveBeenCalled()
    expect(mocks.hasConsent).not.toHaveBeenCalled()
    expect(mocks.showSnack).toHaveBeenCalledWith('No shortcuts in this group to publish.', 'danger')
  })

  it('refuses when data consent is missing', async () => {
    mocks.hasConsent.mockResolvedValue(false)
    const { publishToCommunity } = await load()
    await publishToCommunity('Work')
    expect(open).not.toHaveBeenCalled()
    expect(mocks.showSnack).toHaveBeenCalledWith(expect.stringContaining('Allow data transmission'), 'danger')
  })

  it('refuses when the consent check throws', async () => {
    mocks.hasConsent.mockRejectedValue(new Error('boom'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { publishToCommunity } = await load()
    await publishToCommunity('Work')
    expect(open).not.toHaveBeenCalled()
    expect(mocks.showSnack).toHaveBeenCalledWith('Could not check data consent. The community pack was not sent.', 'danger')
    errorSpy.mockRestore()
  })

  it('opens a GitHub issue with pack JSON that omits id, group and enabled', async () => {
    const { publishToCommunity } = await load()
    await publishToCommunity('Work')

    expect(open).toHaveBeenCalledTimes(1)
    const [url, target] = open.mock.calls[0]
    expect(target).toBe('_blank')
    const pack = packFromIssueUrl(url)
    expect(pack.name).toBe('Work')
    expect(pack.shortcuts).toEqual([
      { key: 'a', action: 'newtab', label: 'Neue Registerkarte' },
      { key: 'b', action: 'closetab', label: 'closetab' },
    ])
    for (const s of pack.shortcuts) {
      expect(s).not.toHaveProperty('id')
      expect(s).not.toHaveProperty('group')
      expect(s).not.toHaveProperty('enabled')
    }
  })
})
