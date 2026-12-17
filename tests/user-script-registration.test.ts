// @vitest-environment jsdom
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

  it('registers bookmarklet code for Open bookmark shortcuts and macro steps', async () => {
    const api = mockApi([])
    const resolve = vi.fn(async (title?: string) => (title === 'bm' ? 'window.__bm = 1' : ''))
    await syncUserScript(api, [
      { id: 'open', action: 'openbookmark', bookmark: 'bm' },
      { id: 'site', action: 'openbookmark', bookmark: 'regular' },
      { id: 'mac', action: 'macro', macroSteps: [{ action: 'newtab' }, { action: 'openbookmark', bookmark: 'bm' }] },
    ], resolve)
    const code = api.register.mock.calls[0][0][0].js[0].code
    expect(code).toContain('"open":function() {window.__bm = 1\n}')
    expect(code).toContain('"mac#1":function() {window.__bm = 1\n}')
    expect(code).not.toContain('"site"')
  })

  it('unregisters when no shortcut points to a bookmarklet', async () => {
    const api = mockApi([{ id: USER_SCRIPT_ID }])
    await syncUserScript(api, [{ id: 'site', action: 'openbookmark', bookmark: 'regular' }], async () => '')
    expect(api.unregister).toHaveBeenCalledWith({ ids: [USER_SCRIPT_ID] })
  })

  it('keeps other handlers when a bookmark lookup fails', async () => {
    const api = mockApi([])
    await syncUserScript(api, [jsKey, { id: 'open', action: 'openbookmark', bookmark: 'bm' }], async () => {
      throw new Error('bookmarks unavailable')
    })
    expect(api.register.mock.calls[0][0][0].js[0].code).toContain('window.__ran = true')
  })

  describe('generated script', () => {
    async function runGenerated(keys: any[], resolve?: (title?: string) => Promise<string>) {
      const api = mockApi([])
      await syncUserScript(api, keys, resolve)
      const [scripts] = api.register.mock.calls[0]
      // Indirect eval runs the code in global scope, like a MAIN-world user script.
      ;(0, eval)(scripts[0].js[0].code)
    }

    function fire(id: string) {
      document.dispatchEvent(new CustomEvent('shortkeys_js_run', { detail: id }))
    }

    it('runs the matching shortcut code on shortkeys_js_run', async () => {
      ;(window as any).__hits1 = []
      await runGenerated([{ id: 'run-1', action: 'javascript', code: 'window.__hits1.push("run-1")' }])
      fire('run-1')
      expect((window as any).__hits1).toEqual(['run-1'])
    })

    it('ignores unknown ids without throwing', async () => {
      ;(window as any).__hits2 = []
      await runGenerated([{ id: 'known', action: 'javascript', code: 'window.__hits2.push("known")' }])
      expect(() => fire('unknown')).not.toThrow()
      expect((window as any).__hits2).toEqual([])
    })

    it('runs only the shortcut whose id matches', async () => {
      ;(window as any).__hits3 = []
      await runGenerated([
        { id: 'first', action: 'javascript', code: 'window.__hits3.push("first")' },
        { id: 'second', action: 'javascript', code: 'window.__hits3.push("second")' },
      ])
      fire('second')
      expect((window as any).__hits3).toEqual(['second'])
    })

    it('runs a bookmarklet when its Open bookmark shortcut id is fired', async () => {
      ;(window as any).__hits4 = []
      await runGenerated(
        [{ id: 'bm-1', action: 'openbookmark', bookmark: 'bm' }],
        async () => 'window.__hits4.push("bm") // trailing comment',
      )
      fire('bm-1')
      expect((window as any).__hits4).toEqual(['bm'])
    })
  })
})
