import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import type { KeySetting } from '../src/utils/url-matching'

const mocks = vi.hoisted(() => ({
  keys: null as any,
  showSnack: null as any,
  hasConsent: null as any,
}))

vi.mock('../src/composables/useShortcuts', () => ({
  useShortcuts: () => ({ keys: mocks.keys, ensureIds: vi.fn(), saveShortcuts: vi.fn() }),
}))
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
  writeText.mockReset()
  open.mockReset()
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('window', { open })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useImportExport.copyExport', () => {
  it('copies the shortcuts as formatted JSON', async () => {
    mocks.keys.value = [{ id: 'a', key: 'ctrl+b', action: 'newtab' }]
    const { copyExport } = await load()
    copyExport()
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(mocks.keys.value, null, 2))
    expect(mocks.showSnack).toHaveBeenCalledWith('Copied to clipboard!')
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
    generateShareLink()

    const decoded = decodeShareUrl(shareLink.value)
    expect(decoded).toHaveLength(3)
    expect(decoded[0]).toMatchObject({ key: 'ctrl+é', label: 'Café ☕ 日本', code: 'alert("ñ 🚀")' })
    expect(decoded[1].label).toBe('New tab')
    expect(decoded[2].label).toBe('not-a-real-action')
    expect(writeText).toHaveBeenCalledWith(shareLink.value)
    expect(mocks.showSnack).toHaveBeenCalledWith('Share link copied!')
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
    shareGroup('Work')
    const decoded = decodeShareUrl(writeText.mock.calls[0][0])
    expect(decoded.map((k: KeySetting) => k.id)).toEqual(['b'])
    expect(mocks.showSnack).toHaveBeenCalledWith('Share link for "Work" copied!')
  })

  it('treats ungrouped shortcuts as the default group', async () => {
    const { shareGroup } = await load()
    shareGroup('My Shortcuts')
    const decoded = decodeShareUrl(writeText.mock.calls[0][0])
    expect(decoded.map((k: KeySetting) => k.id)).toEqual(['a', 'c'])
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
