import { describe, it, expect, vi } from 'vitest'
import { syncUserScript, USER_SCRIPT_ID } from '../src/utils/user-script-registration'

function mockApi(existing: { id: string }[]) {
  return {
    getScripts: vi.fn().mockResolvedValue(existing),
    register: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue(undefined),
    unregister: vi.fn().mockResolvedValue(undefined),
  } as any
}

const jsKey = { id: 'a', action: 'javascript', code: 'window.__ran = true' }

describe('syncUserScript', () => {
  it('unregisters the existing script when no JavaScript shortcuts remain', async () => {
    const api = mockApi([{ id: USER_SCRIPT_ID }])
    await syncUserScript(api, [{ id: 'b', action: 'newtab' }])
    expect(api.unregister).toHaveBeenCalledWith({ ids: [USER_SCRIPT_ID] })
    expect(api.register).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('does not unregister when no script is registered', async () => {
    const api = mockApi([])
    await syncUserScript(api, [])
    expect(api.unregister).not.toHaveBeenCalled()
    expect(api.register).not.toHaveBeenCalled()
  })

  it('registers a new script containing the shortcut code', async () => {
    const api = mockApi([])
    await syncUserScript(api, [jsKey])
    expect(api.register).toHaveBeenCalledTimes(1)
    const [scripts] = api.register.mock.calls[0]
    expect(scripts[0].id).toBe(USER_SCRIPT_ID)
    expect(scripts[0].js[0].code).toContain('window.__ran = true')
    expect(api.unregister).not.toHaveBeenCalled()
  })

  it('updates an existing script', async () => {
    const api = mockApi([{ id: USER_SCRIPT_ID }])
    await syncUserScript(api, [jsKey])
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(api.register).not.toHaveBeenCalled()
  })

  it('swallows userScripts API errors', async () => {
    const api = mockApi([])
    api.getScripts.mockRejectedValue(new Error('not allowed'))
    await expect(syncUserScript(api, [])).resolves.toBeUndefined()
  })
})
