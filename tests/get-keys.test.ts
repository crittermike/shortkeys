import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('@/utils/storage', () => ({
  loadKeys: vi.fn(),
  loadGroupSettings: vi.fn().mockResolvedValue({}),
}))

import { getKeysForUrl } from '../src/utils/get-keys'
import { loadKeys, loadGroupSettings } from '../src/utils/storage'

describe('getKeysForUrl', () => {
  beforeEach(() => {
    vi.mocked(loadKeys).mockReset()
  })

  it('returns [] when nothing is stored (fresh install)', async () => {
    vi.mocked(loadKeys).mockResolvedValue(undefined)
    await expect(getKeysForUrl('https://example.com/')).resolves.toEqual([])
  })

  it('returns only shortcuts available on the URL', async () => {
    vi.mocked(loadKeys).mockResolvedValue(JSON.stringify([
      { id: 'a', key: 'j', action: 'scrolldown' },
      { id: 'b', key: 'k', action: 'scrollup', blacklist: 'whitelist', sitesArray: ['*other.com*'] },
    ]))
    const keys = await getKeysForUrl('https://example.com/')
    expect(keys.map((k) => k.id)).toEqual(['a'])
    expect(loadGroupSettings).toHaveBeenCalled()
  })
})

describe('background getKeys handler', () => {
  const background = readFileSync('src/entrypoints/background.ts', 'utf-8')
  const handler = background.slice(
    background.indexOf("action === 'getKeys'"),
    background.indexOf('return true', background.indexOf("action === 'getKeys'")),
  )

  it('delegates to getKeysForUrl', () => {
    expect(handler).toContain('getKeysForUrl(request.url)')
  })

  it('never creates a notification (no "Shortkeys upgraded" prompt on empty storage)', () => {
    expect(handler).not.toContain('notifications')
    expect(background).not.toContain('settingsNotification')
    expect(background).not.toContain('Shortkeys upgraded')
  })
})
