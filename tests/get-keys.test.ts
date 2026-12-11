import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/storage', () => ({
  loadKeys: vi.fn(),
  loadGroupSettings: vi.fn().mockResolvedValue({}),
}))

import { getKeysForUrl } from '../src/utils/get-keys'
import { loadKeys, loadGroupSettings } from '../src/utils/storage'

const notificationsCreate = vi.fn()

describe('getKeysForUrl', () => {
  beforeEach(() => {
    vi.mocked(loadKeys).mockReset()
    notificationsCreate.mockReset()
    ;(globalThis as any).chrome = { notifications: { create: notificationsCreate } }
  })

  it('returns [] without a notification when nothing is stored (fresh install)', async () => {
    vi.mocked(loadKeys).mockResolvedValue(undefined)
    await expect(getKeysForUrl('https://example.com/')).resolves.toEqual([])
    expect(notificationsCreate).not.toHaveBeenCalled()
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
