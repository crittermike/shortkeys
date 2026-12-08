import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GroupSettings, KeySetting } from '../src/utils/url-matching'
import {
  executeFirefoxUserScript, getFirefoxScriptCode, hasCustomScripts, installFirefoxScript,
  isFirefoxScriptInstalled, removeFirefoxScript, requestFirefoxUserScripts,
} from '../src/utils/firefox-user-scripts'

const storage = vi.hoisted(() => ({
  loadKeys: vi.fn(), loadGroupSettings: vi.fn(),
  loadUserScriptApprovals: vi.fn(), updateUserScriptApproval: vi.fn(),
}))
vi.mock('../src/utils/storage', () => storage)

let approvals: Record<string, string>
let groups: Record<string, GroupSettings>
let saved: KeySetting[]
const contains = vi.fn()
const request = vi.fn()
const execute = vi.fn()
const bookmarks = vi.fn()
const shortcut: KeySetting = { id: 'script-1', key: 'alt+j', action: 'javascript', code: 'document.title = "Done"' }

beforeEach(() => {
  vi.clearAllMocks()
  approvals = {}
  groups = {}
  saved = [structuredClone(shortcut)]
  contains.mockResolvedValue(true)
  request.mockResolvedValue(false)
  execute.mockResolvedValue([{}])
  bookmarks.mockResolvedValue([])
  storage.loadKeys.mockImplementation(async () => JSON.stringify(saved))
  storage.loadGroupSettings.mockImplementation(async () => groups)
  storage.loadUserScriptApprovals.mockImplementation(async () => ({ ...approvals }))
  storage.updateUserScriptApproval.mockImplementation(async (id: string, digest?: string) => {
    if (digest) approvals[id] = digest
    else delete approvals[id]
  })
  vi.stubGlobal('browser', { permissions: { contains, request }, bookmarks: { search: bookmarks } })
  vi.stubGlobal('chrome', { userScripts: { execute } })
})

afterEach(() => vi.unstubAllGlobals())

describe('Firefox native user scripts', () => {
  it('requests permission in the click call stack and refuses installation if denied', async () => {
    const result = requestFirefoxUserScripts()
    expect(request).toHaveBeenCalledWith({ permissions: ['userScripts'] })
    expect(await result).toBe(false)
    contains.mockResolvedValue(false)
    await expect(installFirefoxScript(shortcut)).rejects.toThrow('Enable custom JavaScript')
    expect(approvals).toEqual({})
  })

  it('requires installation, executes through the native MAIN world, and honors removal', async () => {
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow('Install this user script')
    await installFirefoxScript(shortcut)
    expect(await isFirefoxScriptInstalled(shortcut)).toBe(true)
    await executeFirefoxUserScript(7, shortcut)
    expect(execute).toHaveBeenCalledWith({
      target: { tabId: 7 }, world: 'MAIN',
      js: [{ code: `(async function() {\n${shortcut.code}\n})();` }],
    })
    await removeFirefoxScript(shortcut)
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow('Install this user script')
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('checks native permission on every execution after revocation', async () => {
    await installFirefoxScript(shortcut)
    await executeFirefoxUserScript(7, shortcut)
    contains.mockResolvedValue(false)
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow('Enable custom JavaScript')
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('invalidates approval after edits and rejects a script that differs from saved code', async () => {
    await installFirefoxScript(shortcut)
    const edited = { ...shortcut, code: 'document.title = "Edited"' }
    expect(await isFirefoxScriptInstalled(edited)).toBe(false)
    await expect(installFirefoxScript(edited)).rejects.toThrow('Save the current user script')
    saved = [edited]
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow('Save and install')
    await installFirefoxScript(edited)
    await executeFirefoxUserScript(7, edited)
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('invalidates approval when shortcut or group website scope changes', async () => {
    await installFirefoxScript(shortcut)
    expect(await isFirefoxScriptInstalled({ ...shortcut, sites: 'example.com', blacklist: true })).toBe(false)
    groups = { 'My Shortcuts': { deactivateOn: 'example.com' } }
    expect(await isFirefoxScriptInstalled(shortcut)).toBe(false)
    expect(execute).not.toHaveBeenCalled()
  })

  it('preserves JavaScript macro steps and rejects edits to a different step', async () => {
    const macro: KeySetting = {
      ...shortcut, action: 'macro', code: undefined,
      macroSteps: [{ action: 'javascript', code: 'window.first = true' }, { action: 'javascript', code: 'window.second = true' }],
    }
    saved = [macro]
    await installFirefoxScript(macro)
    await executeFirefoxUserScript(7, macro, 1)
    expect(execute.mock.calls[0][0].js[0].code).toContain('window.second = true')
    const edited = structuredClone(macro)
    edited.macroSteps![0].code = 'window.first = false'
    await expect(executeFirefoxUserScript(7, edited, 1)).rejects.toThrow('Install this user script')
  })

  it('preserves bookmarklets, handles bare percent signs, and invalidates changed bookmark code', async () => {
    const bookmarklet = { ...shortcut, action: 'openbookmark', code: undefined, bookmark: 'My bookmarklet' }
    saved = [bookmarklet]
    bookmarks.mockResolvedValue([{ title: 'My bookmarklet', url: 'javascript:document.title = "100%"' }])
    expect(await hasCustomScripts(bookmarklet)).toBe(true)
    await installFirefoxScript(bookmarklet)
    await executeFirefoxUserScript(7, bookmarklet)
    expect(execute.mock.calls[0][0].js[0].code).toContain('document.title = "100%"')
    bookmarks.mockResolvedValue([{ title: 'My bookmarklet', url: 'javascript:document.title = "Changed"' }])
    expect(await isFirefoxScriptInstalled(bookmarklet)).toBe(false)
    await expect(executeFirefoxUserScript(7, bookmarklet)).rejects.toThrow('Install this user script')
  })

  it('only treats JavaScript bookmark URLs as executable user scripts', async () => {
    const bookmarklet = { ...shortcut, action: 'openbookmark', code: undefined, bookmark: 'Page action' }
    for (const url of [
      'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)',
      'da\nta:text/html,test', 'Vb\tScript:msgbox(1)', 'https://example.com',
    ]) {
      bookmarks.mockResolvedValue([{ title: 'Page action', url }])
      expect(await hasCustomScripts(bookmarklet)).toBe(false)
    }
    for (const url of [
      'JAVASCRIPT:document.title = "Allowed"',
      ' \tJaVaScRiPt:document.title = "Allowed"',
      'java\nscript:document.title = "Allowed"',
    ]) {
      bookmarks.mockResolvedValue([{ title: 'Page action', url }])
      expect(await hasCustomScripts(bookmarklet)).toBe(true)
    }
  })

  it('does not offer user-script installation for ordinary bookmark shortcuts', async () => {
    bookmarks.mockResolvedValue([{ title: 'Docs', url: 'https://example.com' }])
    expect(await hasCustomScripts({ ...shortcut, action: 'openbookmark', bookmark: 'Docs' })).toBe(false)
  })

  it('surfaces unavailable APIs and execution errors instead of reporting success', async () => {
    await installFirefoxScript(shortcut)
    execute.mockResolvedValue([{ error: 'Script failed' }])
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow('Script failed')
    vi.stubGlobal('chrome', {})
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow('Firefox 153')
  })
})

describe('getFirefoxScriptCode', () => {
  it('returns JavaScript action code, or an empty string when code is missing', async () => {
    expect(await getFirefoxScriptCode('javascript', { code: 'run()' })).toBe('run()')
    expect(await getFirefoxScriptCode('javascript', {})).toBe('')
  })

  it('returns an empty string without searching bookmarks for other actions or a missing bookmark', async () => {
    expect(await getFirefoxScriptCode('newtab', { bookmark: 'A' })).toBe('')
    expect(await getFirefoxScriptCode('openbookmark', {})).toBe('')
    expect(bookmarks).not.toHaveBeenCalled()
  })

  it('percent-decodes URL-encoded bookmarklets', async () => {
    bookmarks.mockResolvedValue([{ title: 'A', url: 'javascript:alert(%22hi%22)' }])
    expect(await getFirefoxScriptCode('openbookmark', { bookmark: 'A' })).toBe('alert("hi")')
    expect(bookmarks).toHaveBeenCalledWith({ title: 'A' })
  })

  it('uses the last exact-title match with a URL and ignores other results', async () => {
    bookmarks.mockResolvedValue([
      { title: 'A', url: 'javascript:first()' },
      { title: 'A', url: 'javascript:second()' },
    ])
    expect(await getFirefoxScriptCode('openbookmark', { bookmark: 'A' })).toBe('second()')
    bookmarks.mockResolvedValue([
      { title: 'A', url: 'javascript:chosen()' },
      { title: 'A' },
      { title: 'A (copy)', url: 'javascript:other()' },
      { title: 'a', url: 'javascript:lower()' },
    ])
    expect(await getFirefoxScriptCode('openbookmark', { bookmark: 'A' })).toBe('chosen()')
    bookmarks.mockResolvedValue([{ title: 'A' }, { title: 'B', url: 'javascript:other()' }])
    expect(await getFirefoxScriptCode('openbookmark', { bookmark: 'A' })).toBe('')
  })
})

describe('Firefox user-script refusal guards', () => {
  const noScriptMacro: KeySetting = { ...shortcut, action: 'macro', code: undefined, macroSteps: undefined }

  it('treats a macro with no steps as having no script and refuses to install or run it', async () => {
    expect(await hasCustomScripts(noScriptMacro)).toBe(false)
    expect(await isFirefoxScriptInstalled(noScriptMacro)).toBe(false)
    await expect(installFirefoxScript(noScriptMacro)).rejects.toThrow(new Error('No user script to install.'))
    await expect(executeFirefoxUserScript(7, noScriptMacro)).rejects.toThrow(new Error('Install this user script in Shortkeys settings before running it. Edited scripts must be reinstalled.'))
    expect(storage.updateUserScriptApproval).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })

  it('reports a shortcut without an id or without a script as not installed', async () => {
    expect(await isFirefoxScriptInstalled({ ...shortcut, id: undefined as unknown as string })).toBe(false)
    expect(await isFirefoxScriptInstalled({ ...shortcut, code: '' })).toBe(false)
    expect(storage.loadUserScriptApprovals).not.toHaveBeenCalled()
  })

  it('refuses to install a shortcut without an id or without a script', async () => {
    await expect(installFirefoxScript({ ...shortcut, id: undefined as unknown as string }))
      .rejects.toThrow(new Error('No user script to install.'))
    await expect(installFirefoxScript({ ...shortcut, code: '' })).rejects.toThrow(new Error('No user script to install.'))
    expect(contains).not.toHaveBeenCalled()
    expect(storage.updateUserScriptApproval).not.toHaveBeenCalled()
  })

  it('refuses to install or run when there are no saved shortcuts', async () => {
    storage.loadKeys.mockResolvedValue(null)
    await expect(installFirefoxScript(shortcut)).rejects.toThrow(new Error('Save the current user script before installing it.'))
    expect(storage.updateUserScriptApproval).not.toHaveBeenCalled()
    storage.loadKeys.mockImplementation(async () => JSON.stringify(saved))
    await installFirefoxScript(shortcut)
    storage.updateUserScriptApproval.mockClear()
    storage.loadKeys.mockResolvedValue('')
    await expect(executeFirefoxUserScript(7, shortcut)).rejects.toThrow(new Error('Save and install the current user script before running it.'))
    expect(execute).not.toHaveBeenCalled()
  })

  it('refuses to remove a shortcut without an id', async () => {
    await expect(removeFirefoxScript({ ...shortcut, id: undefined as unknown as string }))
      .rejects.toThrow(new Error('This shortcut has no user-script identity.'))
    expect(storage.updateUserScriptApproval).not.toHaveBeenCalled()
  })

  it('refuses to run a macro step that has no user script', async () => {
    const macro: KeySetting = {
      ...shortcut, action: 'macro', code: undefined,
      macroSteps: [{ action: 'javascript', code: 'window.first = true' }, { action: 'newtab' }],
    }
    saved = [macro]
    await installFirefoxScript(macro)
    storage.updateUserScriptApproval.mockClear()
    await expect(executeFirefoxUserScript(7, macro, 1)).rejects.toThrow(new Error('This action has no user script to run.'))
    await expect(executeFirefoxUserScript(7, macro, 5)).rejects.toThrow(new Error('This action has no user script to run.'))
    expect(storage.updateUserScriptApproval).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })
})
