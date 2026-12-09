import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import type { KeySetting } from '../src/utils/url-matching'
import type { CommunityPack } from '../src/composables/useCommunityPacks'

const mocks = vi.hoisted(() => ({
  isFirefox: false,
  keys: null as any,
  saveShortcuts: null as any,
  showSnack: null as any,
}))

vi.mock('../src/composables/useShortcuts', () => ({
  useShortcuts: () => ({ keys: mocks.keys, saveShortcuts: mocks.saveShortcuts }),
}))
vi.mock('../src/composables/useToast', () => ({
  useToast: () => ({ showSnack: mocks.showSnack }),
}))
vi.mock('@/utils/firefox-consent', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/utils/firefox-consent')>()
  return { ...actual, get IS_FIREFOX() { return mocks.isFirefox } }
})

async function load() {
  const mod = await import('../src/composables/useCommunityPacks')
  return mod.useCommunityPacks()
}

function makeKey(overrides: Partial<KeySetting> = {}): KeySetting {
  return { id: `k-${Math.random()}`, key: 'ctrl+a', action: 'newtab', enabled: true, ...overrides } as KeySetting
}

function makePack(overrides: Partial<CommunityPack> = {}): CommunityPack {
  const fullShortcuts = overrides.fullShortcuts ?? [makeKey({ key: 'ctrl+b', action: 'closetab' })]
  return {
    id: 'pack',
    name: 'Pack',
    icon: '📦',
    description: 'A pack',
    color: '#000',
    author: 'someone',
    shortcutCount: fullShortcuts.length,
    hasJavaScript: false,
    shortcuts: fullShortcuts.map((s) => ({ key: s.key, action: s.action, label: s.label || '' })),
    ...overrides,
    fullShortcuts,
  }
}

function stubFetch(impl: () => Promise<unknown>) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

function okCatalog(packs: CommunityPack[]) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: 1, updated: '', packs }) })
}

describe('useCommunityPacks', () => {
  beforeEach(() => {
    vi.resetModules()
    mocks.isFirefox = false
    mocks.keys = ref<KeySetting[]>([])
    mocks.saveShortcuts = vi.fn().mockResolvedValue(undefined)
    mocks.showSnack = vi.fn()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('filteredCommunityPacks', () => {
    it('returns all packs for an empty or whitespace query', async () => {
      const c = await load()
      c.communityPacks.value = [makePack({ id: 'a' }), makePack({ id: 'b' })]
      expect(c.filteredCommunityPacks.value).toHaveLength(2)
      c.communitySearchQuery.value = '   '
      expect(c.filteredCommunityPacks.value).toHaveLength(2)
    })

    it('matches name, description or author case-insensitively', async () => {
      const c = await load()
      c.communityPacks.value = [
        makePack({ id: 'name', name: 'Vim Motions' }),
        makePack({ id: 'desc', description: 'Great for READING' }),
        makePack({ id: 'author', author: 'Alice' }),
      ]
      c.communitySearchQuery.value = 'VIM'
      expect(c.filteredCommunityPacks.value.map((p) => p.id)).toEqual(['name'])
      c.communitySearchQuery.value = 'reading'
      expect(c.filteredCommunityPacks.value.map((p) => p.id)).toEqual(['desc'])
      c.communitySearchQuery.value = ' alice '
      expect(c.filteredCommunityPacks.value.map((p) => p.id)).toEqual(['author'])
      c.communitySearchQuery.value = 'nothing'
      expect(c.filteredCommunityPacks.value).toEqual([])
    })
  })

  describe('fetchCommunityPacks', () => {
    it('loads packs and clears loading', async () => {
      const fetchFn = stubFetch(okCatalog([makePack({ id: 'a' })]))
      const c = await load()
      const pending = c.fetchCommunityPacks()
      expect(c.communityLoading.value).toBe(true)
      await pending
      expect(fetchFn).toHaveBeenCalledWith('https://shortkeys.app/community.json')
      expect(c.communityPacks.value.map((p) => p.id)).toEqual(['a'])
      expect(c.communityLoading.value).toBe(false)
      expect(c.communityError.value).toBeNull()
    })

    it('skips refetching once loaded', async () => {
      const fetchFn = stubFetch(okCatalog([makePack()]))
      const c = await load()
      await c.fetchCommunityPacks()
      await c.fetchCommunityPacks()
      expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    it('sets an error on a non-OK response', async () => {
      stubFetch(() => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }))
      const c = await load()
      await c.fetchCommunityPacks()
      expect(c.communityError.value).toMatch(/Failed to load community packs/)
      expect(c.communityLoading.value).toBe(false)
      expect(c.communityPacks.value).toEqual([])
    })

    it('sets an error on a network failure and retries on the next call', async () => {
      const fetchFn = stubFetch(() => Promise.reject(new Error('offline')))
      const c = await load()
      await c.fetchCommunityPacks()
      expect(c.communityError.value).toMatch(/Failed to load community packs/)
      expect(c.communityLoading.value).toBe(false)

      fetchFn.mockImplementation(okCatalog([makePack({ id: 'a' })]))
      await c.fetchCommunityPacks()
      expect(fetchFn).toHaveBeenCalledTimes(2)
      expect(c.communityError.value).toBeNull()
      expect(c.communityPacks.value).toHaveLength(1)
    })

    it('drops packs with remote code on Firefox', async () => {
      mocks.isFirefox = true
      stubFetch(okCatalog([
        makePack({ id: 'safe' }),
        makePack({ id: 'js', fullShortcuts: [makeKey({ action: 'javascript', code: 'alert(1)' })] }),
      ]))
      const c = await load()
      await c.fetchCommunityPacks()
      expect(c.communityPacks.value.map((p) => p.id)).toEqual(['safe'])
    })

    it('keeps packs with remote code outside Firefox', async () => {
      stubFetch(okCatalog([
        makePack({ id: 'safe' }),
        makePack({ id: 'js', fullShortcuts: [makeKey({ action: 'javascript', code: 'alert(1)' })] }),
      ]))
      const c = await load()
      await c.fetchCommunityPacks()
      expect(c.communityPacks.value.map((p) => p.id)).toEqual(['safe', 'js'])
    })
  })

  describe('getCommunityPackConflicts / communityExactDuplicateCount', () => {
    it('reports exact and key-only conflicts', async () => {
      mocks.keys.value = [
        makeKey({ key: 'ctrl+a', action: 'newtab' }),
        makeKey({ key: 'ctrl+b', action: 'closetab' }),
      ]
      const c = await load()
      const pack = makePack({
        fullShortcuts: [
          makeKey({ key: 'Ctrl+A', action: 'newtab' }),
          makeKey({ key: 'ctrl+b', action: 'reload' }),
          makeKey({ key: 'ctrl+z', action: 'reload' }),
          makeKey({ key: '', action: 'reload' }),
        ],
      })
      const conflicts = c.getCommunityPackConflicts(pack)
      expect([...conflicts.keys()]).toEqual([0, 1])
      expect(conflicts.get(0)).toEqual({ key: 'Ctrl+A', type: 'exact', existingIndices: [0] })
      expect(conflicts.get(1)).toEqual({ key: 'ctrl+b', type: 'key', existingIndices: [1] })

      expect(c.communityExactDuplicateCount.value).toBe(0)
      c.previewCommunityPack.value = pack
      expect(c.communityExactDuplicateCount.value).toBe(1)
    })

    it('ignores existing shortcuts whose site filters cannot overlap', async () => {
      mocks.keys.value = [makeKey({ key: 'ctrl+a', blacklist: 'whitelist', sitesArray: ['*example.com*'] })]
      const c = await load()
      const pack = makePack({
        fullShortcuts: [makeKey({ key: 'ctrl+a', blacklist: 'whitelist', sitesArray: ['*other.org*'] })],
      })
      expect(c.getCommunityPackConflicts(pack).size).toBe(0)
    })
  })

  describe('installCommunityPack', () => {
    function setup() {
      mocks.keys.value = [
        makeKey({ id: 'dup', key: 'ctrl+a', action: 'newtab' }),
        makeKey({ id: 'clash', key: 'ctrl+b', action: 'closetab' }),
        makeKey({ id: 'other', key: 'ctrl+c', action: 'reload' }),
      ]
      return makePack({
        name: 'My Pack',
        fullShortcuts: [
          makeKey({ key: 'ctrl+a', action: 'newtab' }),
          makeKey({ key: 'ctrl+b', action: 'gototab' }),
          makeKey({ key: 'ctrl+d', action: 'scrolldown' }),
        ],
      })
    }

    it('skip mode keeps existing shortcuts and adds only new keys', async () => {
      const pack = setup()
      const c = await load()
      c.communityConflictMode.value = 'skip'
      await c.installCommunityPack(pack)
      expect(mocks.keys.value.map((k: KeySetting) => [k.key, k.action])).toEqual([
        ['ctrl+a', 'newtab'], ['ctrl+b', 'closetab'], ['ctrl+c', 'reload'], ['ctrl+d', 'scrolldown'],
      ])
      const added = mocks.keys.value[3]
      expect(added.group).toBe('My Pack')
      expect(added.enabled).toBe(true)
      expect(added.id).not.toBe(pack.fullShortcuts[2].id)
      expect(mocks.saveShortcuts).toHaveBeenCalledTimes(1)
      expect(mocks.showSnack).toHaveBeenCalledTimes(1)
    })

    it('replace mode removes existing shortcuts with the same key', async () => {
      const pack = setup()
      const c = await load()
      c.communityConflictMode.value = 'replace'
      await c.installCommunityPack(pack)
      expect(mocks.keys.value.map((k: KeySetting) => [k.key, k.action])).toEqual([
        ['ctrl+a', 'newtab'], ['ctrl+c', 'reload'], ['ctrl+b', 'gototab'], ['ctrl+d', 'scrolldown'],
      ])
      expect(mocks.keys.value[0].id).toBe('dup')
    })

    it('keep mode adds non-duplicate shortcuts alongside existing ones', async () => {
      const pack = setup()
      const c = await load()
      c.communityConflictMode.value = 'keep'
      await c.installCommunityPack(pack)
      expect(mocks.keys.value.map((k: KeySetting) => [k.key, k.action])).toEqual([
        ['ctrl+a', 'newtab'], ['ctrl+b', 'closetab'], ['ctrl+c', 'reload'], ['ctrl+b', 'gototab'], ['ctrl+d', 'scrolldown'],
      ])
    })

    it('clears preview and warning state and reports a count without duplicates', async () => {
      const pack = makePack({ name: 'Fresh', fullShortcuts: [makeKey({ key: 'ctrl+x' }), makeKey({ key: 'ctrl+y' })] })
      const c = await load()
      c.previewCommunityPack.value = pack
      c.jsWarningPack.value = pack
      await c.installCommunityPack(pack)
      expect(c.previewCommunityPack.value).toBeNull()
      expect(c.jsWarningPack.value).toBeNull()
      expect(mocks.showSnack).toHaveBeenCalledWith('Added "Fresh" (2 shortcuts)')
    })

    it('pluralizes the skipped duplicate count', async () => {
      mocks.keys.value = [
        makeKey({ key: 'ctrl+a', action: 'newtab' }),
        makeKey({ key: 'ctrl+b', action: 'closetab' }),
      ]
      const pack = makePack({
        name: 'Dupes',
        fullShortcuts: [
          makeKey({ key: 'ctrl+a', action: 'newtab' }),
          makeKey({ key: 'ctrl+b', action: 'closetab' }),
          makeKey({ key: 'ctrl+d', action: 'scrolldown' }),
        ],
      })
      const c = await load()
      await c.installCommunityPack(pack)
      expect(mocks.showSnack).toHaveBeenCalledWith('Added "Dupes" (1 shortcuts, 2 duplicates skipped)')
    })

    it('shows an error toast when saving fails', async () => {
      mocks.saveShortcuts.mockRejectedValue(new Error('quota'))
      const c = await load()
      await c.installCommunityPack(makePack())
      expect(mocks.showSnack).toHaveBeenCalledWith('Failed to save shortcuts. Please try again.', 'danger')
    })

    it('refuses remote-code packs on Firefox', async () => {
      mocks.isFirefox = true
      const c = await load()
      await c.installCommunityPack(makePack({ fullShortcuts: [makeKey({ action: 'javascript', code: 'x()' })] }))
      expect(mocks.keys.value).toEqual([])
      expect(mocks.saveShortcuts).not.toHaveBeenCalled()
      expect(mocks.showSnack).toHaveBeenCalledWith('Remote JavaScript packs are unavailable in Firefox.', 'danger')
    })
  })

  describe('JS warning flow', () => {
    it('installs packs without JavaScript immediately', async () => {
      const c = await load()
      c.requestInstallCommunityPack(makePack({ hasJavaScript: false }))
      await vi.waitFor(() => expect(mocks.saveShortcuts).toHaveBeenCalled())
      expect(c.jsWarningPack.value).toBeNull()
      expect(mocks.keys.value).toHaveLength(1)
    })

    it('shows the warning for JavaScript packs and installs on confirm', async () => {
      const pack = makePack({ hasJavaScript: true, fullShortcuts: [makeKey({ action: 'javascript', code: 'x()' })] })
      const c = await load()
      c.requestInstallCommunityPack(pack)
      expect(c.jsWarningPack.value).toStrictEqual(pack)
      expect(mocks.keys.value).toHaveLength(0)

      c.confirmJsInstall()
      await vi.waitFor(() => expect(mocks.saveShortcuts).toHaveBeenCalled())
      expect(mocks.keys.value).toHaveLength(1)
      expect(c.jsWarningPack.value).toBeNull()
    })

    it('dismissing the warning installs nothing', async () => {
      const c = await load()
      c.requestInstallCommunityPack(makePack({ hasJavaScript: true }))
      c.dismissJsWarning()
      expect(c.jsWarningPack.value).toBeNull()
      c.confirmJsInstall()
      expect(mocks.keys.value).toHaveLength(0)
      expect(mocks.saveShortcuts).not.toHaveBeenCalled()
    })
  })
})
