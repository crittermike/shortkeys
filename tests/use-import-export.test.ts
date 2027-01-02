import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import type { KeySetting } from '../src/utils/url-matching'

const mocks = vi.hoisted(() => ({
  keys: null as any,
  showSnack: null as any,
  hasConsent: null as any,
  persistShortcuts: null as any,
  saveKeys: vi.fn(),
}))

vi.mock('../src/composables/useShortcuts', () => ({
  useShortcuts: () => ({
    keys: mocks.keys, persistShortcuts: (...args: any[]) => mocks.persistShortcuts(...args),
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
  // Like the real one: staged rows join keys only once the save succeeds
  mocks.persistShortcuts = vi.fn(async (stage?: (current: KeySetting[]) => KeySetting[], onSaved?: () => void) => {
    const staged = stage ? stage(mocks.keys.value) : []
    onSaved?.()
    mocks.keys.value = mocks.keys.value.concat(staged)
    return { ok: true, warning: '' }
  })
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
    mocks.persistShortcuts.mockResolvedValueOnce({ ok: true, warning: "1 shortcut is missing a key or action and won't run." })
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

  async function freshUndoRedo() {
    const { useUndoRedo } = await import('../src/composables/useUndoRedo')
    const undoRedo = useUndoRedo()
    undoRedo.init(mocks.keys)
    undoRedo.undoStack.value = []
    undoRedo.redoStack.value = []
    return undoRedo
  }

  it('adds an undo step that restores the shortcuts from before the import', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    await importKeys()
    expect(undoRedo.undoStack.value).toEqual([[{ id: 'a', key: 'ctrl+a', action: 'closetab' }]])
    expect(undoRedo.lastActionLabel.value).toBe('Shortcuts imported')
  })

  it('changes nothing when the save fails, so a retry adds the batch once', async () => {
    const undoRedo = await freshUndoRedo()
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockResolvedValueOnce({ ok: false, warning: '' })
    const { importKeys, importJson } = await load()
    const json = '{"key":"ctrl+b","action":"newtab"}'
    importJson.value = json
    await importKeys()
    expect(mocks.keys.value.map((k: any) => k.id)).toEqual(['a'])
    expect(undoRedo.undoStack.value).toHaveLength(0)
    expect(importJson.value).toBe(json)
    expect(mocks.showSnack).not.toHaveBeenCalledWith(expect.stringContaining('Imported successfully'))

    await importKeys()
    expect(mocks.keys.value).toHaveLength(2)
    expect(mocks.keys.value[1]).toMatchObject({ key: 'ctrl+b', action: 'newtab' })
    expect(mocks.showSnack).toHaveBeenCalledWith('Imported successfully! Added 1 shortcut.')
    expect(importJson.value).toBe('')
  })

  it('shows a failure toast when the list cannot be prepared for saving', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+a', action: 'closetab' }]
    mocks.persistShortcuts.mockRejectedValueOnce(new TypeError('sites.split is not a function'))
    const { importKeys, importJson } = await load()
    importJson.value = '{"key":"j","action":"scrolldown","sites":42}'
    await importKeys()
    expect(mocks.keys.value.map((k: KeySetting) => k.id)).toEqual(['a'])
    expect(mocks.showSnack).toHaveBeenCalledWith('Failed to save shortcuts. Please try again.', 'danger')
  })

  it('ignores clicks while an import is saving, and allows a retry after it fails', async () => {
    let finish!: (result: { ok: boolean; warning: string }) => void
    mocks.persistShortcuts.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const { importKeys, importJson, importing } = await load()
    importJson.value = '{"key":"ctrl+b","action":"newtab"}'
    const first = importKeys()
    expect(importing.value).toBe(true)
    await importKeys()
    expect(mocks.persistShortcuts).toHaveBeenCalledTimes(1)
    finish({ ok: false, warning: '' })
    await first
    expect(importing.value).toBe(false)

    await importKeys()
    expect(mocks.persistShortcuts).toHaveBeenCalledTimes(2)
    expect(mocks.keys.value).toHaveLength(1)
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

describe('useImportExport.loadImportFile', () => {
  it('puts the file contents in the import box without importing them', async () => {
    const { loadImportFile, importJson } = await load()
    const json = '[{"key":"ctrl+b","action":"newtab"}]'
    await loadImportFile(new File([json], 'shortkeys-backup.json', { type: 'application/json' }))
    expect(importJson.value).toBe(json)
    expect(mocks.persistShortcuts).not.toHaveBeenCalled()
    expect(mocks.showSnack).toHaveBeenCalledWith('Loaded shortkeys-backup.json. Check it, then select Import JSON.')
  })

  it('keeps the current text and shows a danger snack when the file cannot be read', async () => {
    const { loadImportFile, importJson } = await load()
    importJson.value = 'pasted'
    const file = new File(['x'], 'broken.json')
    vi.spyOn(file, 'text').mockRejectedValue(new Error('NotReadableError'))
    await loadImportFile(file)
    expect(importJson.value).toBe('pasted')
    expect(mocks.showSnack).toHaveBeenCalledWith(expect.stringContaining('broken.json'), 'danger')
  })

  it('does nothing when no file was chosen', async () => {
    const { loadImportFile, importJson } = await load()
    importJson.value = 'pasted'
    await loadImportFile(undefined)
    expect(importJson.value).toBe('pasted')
    expect(mocks.showSnack).not.toHaveBeenCalled()
  })
})

describe('isFileDrag', () => {
  it('is true only when the drag carries files', async () => {
    const { isFileDrag } = await import('../src/composables/useImportExport')
    expect(isFileDrag({ types: ['Files'] } as unknown as DataTransfer)).toBe(true)
    expect(isFileDrag({ types: ['text/plain'] } as unknown as DataTransfer)).toBe(false)
    expect(isFileDrag(null)).toBe(false)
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

describe('useImportExport.downloadExport', () => {
  it('downloads the shortcuts as a dated JSON file and revokes the blob URL', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 0, 5, 12))
      mocks.keys.value = [{ id: 'a', key: 'ctrl+b', action: 'newtab' }]
      const link: any = { click: vi.fn() }
      vi.stubGlobal('document', { createElement: vi.fn(() => link) })
      const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:backup')
      const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

      const { downloadExport } = await load()
      downloadExport()

      const blob = createObjectURL.mock.calls[0][0] as Blob
      expect(await blob.text()).toBe(JSON.stringify(mocks.keys.value, null, 2))
      expect(blob.type).toBe('application/json')
      expect(link.href).toBe('blob:backup')
      expect(link.download).toBe('shortkeys-backup-2026-01-05.json')
      expect(link.click).toHaveBeenCalledOnce()
      expect(mocks.showSnack).toHaveBeenCalledWith('Backup downloaded.')
      expect(revokeObjectURL).not.toHaveBeenCalled()
      vi.runAllTimers()
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:backup')
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })

  it('shows a danger snack and no success message when the download fails', async () => {
    vi.stubGlobal('document', { createElement: vi.fn(() => { throw new Error('blocked') }) })
    const { downloadExport } = await load()
    downloadExport()
    expect(mocks.showSnack).toHaveBeenCalledWith(expect.any(String), 'danger')
    expect(mocks.showSnack).not.toHaveBeenCalledWith('Backup downloaded.')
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
