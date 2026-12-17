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

  it('registers macro JavaScript steps under <shortcutId>:<stepIndex>', async () => {
    const api = mockApi([])
    await syncUserScript(api, [{
      id: 'm', action: 'macro',
      macroSteps: [{ action: 'scrolldown' }, { action: 'javascript', code: 'window.__step = 1' }],
    }])
    const code = api.register.mock.calls[0][0][0].js[0].code
    expect(code).toContain('"m:1":function() {window.__step = 1}')
    expect(code).not.toContain('"m:0"')
  })

  it('unregisters the script when the only macro with JavaScript is deleted', async () => {
    const api = mockApi([{ id: USER_SCRIPT_ID }])
    await syncUserScript(api, [{ id: 'm', action: 'macro', macroSteps: [{ action: 'scrolldown' }] }])
    expect(api.unregister).toHaveBeenCalledWith({ ids: [USER_SCRIPT_ID] })
  })

  it('swallows userScripts API errors', async () => {
    const api = mockApi([])
    api.getScripts.mockRejectedValue(new Error('not allowed'))
    await expect(syncUserScript(api, [])).resolves.toBeUndefined()
  })

  describe('generated script', () => {
    async function runGenerated(keys: any[]) {
      const api = mockApi([])
      await syncUserScript(api, keys)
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

    it('runs a macro step by its <shortcutId>:<stepIndex> handler id', async () => {
      ;(window as any).__hits4 = []
      await runGenerated([
        { id: 'js', action: 'javascript', code: 'window.__hits4.push("js")' },
        { id: 'mac', action: 'macro', macroSteps: [{ action: 'javascript', code: 'window.__hits4.push("step0")' }] },
      ])
      fire('mac:0')
      expect((window as any).__hits4).toEqual(['step0'])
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
  })
})
