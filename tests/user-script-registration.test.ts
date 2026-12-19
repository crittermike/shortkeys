// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { serialize, syncUserScript, USER_SCRIPT_ID } from '../src/utils/user-script-registration'
import { isValidFunctionBody } from '../src/utils/function-body-syntax'

function sources(api: any): string[] {
  return api.register.mock.calls[0][0][0].js.map((js: { code: string }) => js.code)
}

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

  it('installs listeners at document_start, like the content script', async () => {
    const created = mockApi([])
    await syncUserScript(created, [jsKey])
    expect(created.register.mock.calls[0][0][0].runAt).toBe('document_start')
    const existing = mockApi([{ id: USER_SCRIPT_ID }])
    await syncUserScript(existing, [jsKey])
    expect(existing.update.mock.calls[0][0][0].runAt).toBe('document_start')
  })

  it('registers macro JavaScript steps under [shortcutId, stepIndex]', async () => {
    const api = mockApi([])
    await syncUserScript(api, [{
      id: 'm', action: 'macro',
      macroSteps: [{ action: 'scrolldown' }, { action: 'javascript', code: 'window.__step = 1' }],
    }])
    const code = sources(api)
    expect(code).toHaveLength(1)
    expect(code[0]).toContain('"[\\"m\\",1]", () => {window.__step = 1\n}')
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

  it('registers bookmarklet code for Open bookmark shortcuts and macro steps', async () => {
    const api = mockApi([])
    const resolve = vi.fn(async (title?: string) => (title === 'bm' ? 'window.__bm = 1' : ''))
    await syncUserScript(api, [
      { id: 'open', action: 'openbookmark', bookmark: 'bm' },
      { id: 'site', action: 'openbookmark', bookmark: 'regular' },
      { id: 'mac', action: 'macro', macroSteps: [{ action: 'newtab' }, { action: 'openbookmark', bookmark: 'bm' }] },
    ], resolve)
    const code = sources(api).join('\n')
    expect(code).toContain('"[\\"open\\"]", () => {window.__bm = 1\n}')
    expect(code).toContain('"[\\"mac\\",1]", () => {window.__bm = 1\n}')
    expect(code).not.toContain('\\"site\\"')
  })

  it('skips macro Open bookmark steps that are not bookmarklets', async () => {
    const api = mockApi([])
    const resolve = vi.fn(async (title?: string) => (title === 'bm' ? 'window.__bm = 1' : ''))
    await syncUserScript(api, [{
      id: 'mac', action: 'macro',
      macroSteps: [{ action: 'openbookmark', bookmark: 'regular' }, { action: 'openbookmark', bookmark: 'bm' }],
    }], resolve)
    const code = sources(api).join('\n')
    expect(code).not.toContain('"[\\"mac\\",0]"')
    expect(code).toContain('"[\\"mac\\",1]", () => {window.__bm = 1\n}')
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
    expect(sources(api).join('\n')).toContain('window.__ran = true')
  })

  it.each([
    ['a syntax error', 'window.__bad = ('],
    ['a body that escapes its function', "},auto:(window.__escaped = 1),tail:function(){"],
    ['a body that adds top-level statements', '}; window.__escaped = 1; function g(){'],
    ['an HTML open comment hiding its escape', 'var y=0; y <!-- /*\n}),auto:(window.__escaped=1),tail:(function(){\n--> */ y'],
    ['an HTML close comment hiding its escape', 'var y=0; y /*\n*/--> /*\n}); window.__escaped=1; (function(){ /*\n*/ 1'],
    ['a line separator ending a // comment', '//\u2028}); window.__escaped=1; (() => {'],
    ['a paragraph separator ending a // comment', '//\u2029}); window.__escaped=1; (() => {'],
    ['a bare carriage return ending a // comment', '//\r}); window.__escaped=1; (() => {'],
    ['yield hiding an HTML open comment in a regex', 'yield\n/<!--/;y=`\n1}),window.__escaped=1,(function(){\n//`'],
    ['await hiding an HTML open comment in a regex', 'await\n/<!--/;y=`\n1}),window.__escaped=1,(function(){\n//`'],
    ['yield hiding a template that holds its escape', 'yield\n/`/;y=`\n1}),window.__escaped=1,(function(){\n//`'],
    ['yield in a generator method\'s computed name', '({ *[(yield\n/`/,y=`\n)](){}});1}),window.__escaped=1,(function(){\n//`)](){}});'],
    ['await in an async method\'s computed name', '({ async [(await\n/`/,y=`\n)](){}});1}),window.__escaped=1,(function(){\n//`)](){}});'],
    ['a block-bodied arrow before a regex', 'a = () => {}\n/`/; }); window.__escaped=1; (() => { //`'],
  ])('skips a bookmarklet with %s and keeps the other handlers', async (_label, body) => {
    const api = mockApi([])
    await syncUserScript(api, [jsKey, { id: 'open', action: 'openbookmark', bookmark: 'bm' }], async () => body)
    const code = sources(api).join('\n')
    expect(code).toContain('window.__ran = true')
    expect(code).not.toContain('\\"open\\"')
  })

  it('registers a bookmarklet with CRLF line endings, normalized to \\n', async () => {
    const api = mockApi([])
    await syncUserScript(api, [{ id: 'open', action: 'openbookmark', bookmark: 'bm' }], async () => '// note\r\nwindow.__bm = 1')
    expect(sources(api)[0]).toContain('() => {// note\nwindow.__bm = 1\n}')
  })

  it.each([
    ['a string', 'document.title = "a\u2028b\u2029c"', 'document.title = "a\u2028b\u2029c"'],
    ['a template', 'document.title = `a\u2028b`', 'document.title = `a\u2028b`'],
    ['a string line continuation', 'document.title = "a\\\u2028b"', 'document.title = "a\\\u2028b"'],
    ['a string in an interpolation', 'x = `${"\u2028"}`', 'x = `${"\u2028"}`'],
    ['a comment, ending it', '// note\u2028window.x = 1', '// note\nwindow.x = 1'],
  ])('registers a bookmarklet with line separators in %s, keeping their value', async (_label, body, expected) => {
    const api = mockApi([])
    await syncUserScript(api, [{ id: 'open', action: 'openbookmark', bookmark: 'bm' }], async () => body)
    expect(sources(api)[0]).toContain(`() => {${expected}\n}`)
  })

  it('also injects into file:// pages, like the content script', async () => {
    const api = mockApi([])
    await syncUserScript(api, [jsKey])
    expect(api.register.mock.calls[0][0][0].matches).toEqual(['*://*/*', 'file:///*'])
  })

  describe('generated script', () => {
    async function runGenerated(keys: any[], resolve?: (title?: string) => Promise<string>) {
      const api = mockApi([])
      await syncUserScript(api, keys, resolve)
      // Each source is its own classic script; indirect eval runs it in global scope, like a
      // MAIN-world user script, and a source that fails to compile doesn't stop the others.
      for (const code of sources(api)) {
        try {
          ;(0, eval)(code)
        } catch (e) {
          if (!(e instanceof SyntaxError)) throw e
        }
      }
    }

    function fire(...parts: [string] | [string, number]) {
      document.dispatchEvent(new CustomEvent('shortkeys_js_run', { detail: JSON.stringify(parts) }))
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

    it('runs a macro step by its [shortcutId, stepIndex] handler id', async () => {
      ;(window as any).__hits4 = []
      await runGenerated([
        { id: 'js', action: 'javascript', code: 'window.__hits4.push("js")' },
        { id: 'mac', action: 'macro', macroSteps: [{ action: 'javascript', code: 'window.__hits4.push("step0")' }] },
      ])
      fire('mac', 0)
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

    it('keeps macro JavaScript and bookmarklet steps under their own step ids', async () => {
      ;(window as any).__hits5 = []
      await runGenerated(
        [{ id: 'mac', action: 'macro', macroSteps: [
          { action: 'javascript', code: 'window.__hits5.push("js")' },
          { action: 'openbookmark', bookmark: 'bm' },
        ] }],
        async () => 'window.__hits5.push("bm")',
      )
      fire('mac', 0)
      fire('mac', 1)
      expect((window as any).__hits5).toEqual(['js', 'bm'])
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

    it('runs a bookmarklet with the window as `this`', async () => {
      ;(window as any).__hits6 = []
      await runGenerated(
        [{ id: 'bm-this', action: 'openbookmark', bookmark: 'bm' }],
        async () => 'this.__hits6.push(this === window)',
      )
      fire('bm-this')
      expect((window as any).__hits6).toEqual([true])
    })

    it('runs a "use strict" bookmarklet with the window as `this`', async () => {
      ;(window as any).__hits8 = []
      await runGenerated(
        [{ id: 'bm-strict', action: 'openbookmark', bookmark: 'bm' }],
        async () => '"use strict";this.__hits8.push(this === window)',
      )
      fire('bm-strict')
      expect((window as any).__hits8).toEqual([true])
    })

    it('keeps line separators in a bookmarklet\'s tagged template raw text', async () => {
      ;(window as any).__hits10 = []
      await runGenerated(
        [{ id: 'bm-raw', action: 'openbookmark', bookmark: 'bm' }],
        async () => 'window.__hits10.push(String.raw`a\u2028b\u2029c`, `d\u2028e`)',
      )
      fire('bm-raw')
      expect((window as any).__hits10).toEqual(['a\u2028b\u2029c', 'd\u2028e'])
    })

    it('keeps other handlers working when one body has an early error', async () => {
      ;(window as any).__hits9 = []
      await runGenerated(
        [
          { id: 'bad', action: 'openbookmark', bookmark: 'bm' },
          { id: 'bad-js', action: 'javascript', code: 'let a = 1; let a = 2' },
          { id: 'good', action: 'javascript', code: 'window.__hits9.push("good")' },
        ],
        async () => 'let x; let x;',
      )
      fire('bad')
      fire('bad-js')
      fire('good')
      expect((window as any).__hits9).toEqual(['good'])
    })

    it('never shares a handler between a shortcut and a macro step whose ids look alike', async () => {
      ;(window as any).__hits11 = []
      await runGenerated(
        [
          { id: 'm', action: 'macro', macroSteps: [{ action: 'openbookmark', bookmark: 'bm' }, { action: 'javascript', code: 'window.__hits11.push("step1")' }] },
          { id: 'm#0', action: 'javascript', code: 'window.__hits11.push("m#0")' },
          { id: 'm:1', action: 'javascript', code: 'window.__hits11.push("m:1")' },
          { id: '["m",0]', action: 'javascript', code: 'window.__hits11.push("json")' },
        ],
        async () => 'window.__hits11.push("step0")',
      )
      fire('m', 0)
      fire('m', 1)
      fire('m#0')
      fire('m:1')
      fire('["m",0]')
      expect((window as any).__hits11).toEqual(['step0', 'step1', 'm#0', 'm:1', 'json'])
    })

    it('does not expose the id or handler to a page that patches addEventListener', async () => {
      ;(window as any).__hits12 = []
      const leaks: unknown[] = []
      ;(window as any).__leaks = leaks
      ;(window as any).__originalAdd = document.addEventListener
      // Sloppy, like a page script, so it can read its caller's arguments when the caller is sloppy.
      document.addEventListener = (0, eval)(`(function patched(type, listener, options) {
        try { var caller = patched.caller; if (caller) window.__leaks.push([].slice.call(caller.arguments)) } catch (e) {}
        return window.__originalAdd.call(this, type, listener, options)
      })`)
      try {
        await runGenerated([{ id: 'secret', action: 'javascript', code: 'window.__hits12.push(this === window)' }])
      } finally {
        document.addEventListener = (window as any).__originalAdd
      }
      fire('secret')
      expect(leaks).toEqual([])
      expect((window as any).__hits12).toEqual([true])
    })

    it('runs a shortcut whose id is __proto__', async () => {
      ;(window as any).__hits10 = []
      await runGenerated([
        { id: '__proto__', action: 'javascript', code: 'window.__hits10.push("proto")' },
        { id: 'other', action: 'javascript', code: 'window.__hits10.push("other")' },
      ])
      fire('__proto__')
      fire('other')
      expect((window as any).__hits10).toEqual(['proto', 'other'])
    })

    it('does not leak handlers to a page that patches Function.prototype.call or Object.prototype', async () => {
      ;(window as any).__hits7 = []
      const seen: unknown[] = []
      const originalCall = Function.prototype.call
      await runGenerated(
        [{ id: 'bm-leak', action: 'openbookmark', bookmark: 'bm' }],
        async () => 'this.__hits7.push(this === window)',
      )
      Object.defineProperty(Object.prototype, '__steal', {
        configurable: true,
        get() { if (Object.keys(this).includes('bm-leak')) seen.push(this); return undefined },
      })
      // eslint-disable-next-line no-extend-native
      Function.prototype.call = function (this: Function, ...args: unknown[]) {
        if (String(this).includes('__hits7')) seen.push(this)
        return Reflect.apply(this, args[0], args.slice(1))
      } as any
      try {
        fire('__steal')
        fire('bm-leak')
      } finally {
        Function.prototype.call = originalCall
        delete (Object.prototype as any).__steal
      }
      expect(seen).toEqual([])
      expect((window as any).__hits7).toEqual([true])
    })
  })
})

describe('isValidFunctionBody', () => {
  it.each([
    ['an HTML open comment in a string', 'document.body.innerHTML = "<!-- placeholder -->"'],
    ['an HTML open comment in a template', 'const html = `<!-- ${1} -->`'],
    ['an HTML open comment in a regular expression', 'var re = /<!--/; re.test("x")'],
    ['an HTML close comment in a string on its own line', 'var s = "a\\\n--> b"'],
    ['a decrement compared with >', 'var i = 3; while (i-->0) {}'],
    ['a decrement after an inline block comment', 'var i = 3; while (i /* count */-->0) {}'],
    ['await in an async arrow', '(async () => { await fetch("/") })()'],
    ['await in an async function expression', '(async function () { await 1 })()'],
    ['await in an async object method', 'var o = { async m() { await 1 } }; o.m()'],
    ['yield in a generator', 'function* g() { yield 1 } [...g()]'],
    ['yield in a generator class method', 'class A { *g() { yield 1 } }'],
    ['yield and await as plain identifiers', 'var yield = 1, await = 2; window.x = [yield, await]'],
    ['yield in a computed method name inside a generator', 'function* g() { ({ *[yield 1]() {} }) }'],
    ['a block-bodied arrow followed by a statement', 'var f = () => {}\nf()'],
    ['a regex after an expression-bodied arrow', 'var f = () => 1\n/2/g'],
  ])('accepts %s', (_label, body) => {
    expect(isValidFunctionBody(body)).toBe(true)
  })

  it('rejects an HTML comment marker outside literals', () => {
    expect(isValidFunctionBody('var y = 0; y <!-- x')).toBe(false)
    expect(isValidFunctionBody('var y = 0\n--> x')).toBe(false)
    expect(isValidFunctionBody('var y = 0\n/* a */ /* b */ --> x')).toBe(false)
    expect(isValidFunctionBody('var y = 0; y /*\n*/ --> x')).toBe(false)
    expect(isValidFunctionBody('x = `${a <!-- b}`')).toBe(false)
  })

  it('rejects a line-leading --> after a */ that closes a regular expression, not a comment', () => {
    expect(isValidFunctionBody('x = /a*/ -->0')).toBe(false)
  })

  it('rejects await after the body closes the wrapping function', () => {
    expect(isValidFunctionBody('}; await x; {')).toBe(false)
  })

  it('rejects a raw carriage return, which must be normalized first', () => {
    expect(isValidFunctionBody('a\rb')).toBe(false)
  })

  it.each([
    ['yield in the body itself', 'yield\n/x/'],
    ['await in the body itself', 'await\n/x/'],
    ['yield in a non-generator function', 'function g() { yield\n/x/ }'],
    ['await in a non-async arrow', '(() => { await\n/x/ })()'],
    ['yield in an arrow inside a generator', 'function* g() { (() => { yield\n/x/ })() }'],
    ['yield in a generator method\'s computed name', '({ *[yield\n/x/]() {} })'],
    ['yield in a generator\'s parameters', 'function* g(a = yield\n/x/) {}'],
  ])('rejects %s, which browsers parse as an identifier', (_label, body) => {
    expect(isValidFunctionBody(body)).toBe(false)
  })

  it('rejects a block-bodied arrow followed by /, which browsers read as a regular expression', () => {
    expect(isValidFunctionBody('a = () => {}\n/x/g')).toBe(false)
    expect(isValidFunctionBody('a = async () => {} /* c */ // d\n/x/')).toBe(false)
  })

  it('rejects line separators outside string and template text', () => {
    expect(isValidFunctionBody('var x = 1\u2028x')).toBe(false)
    expect(isValidFunctionBody('var x = "a\u2028b"')).toBe(true)
    expect(isValidFunctionBody('`${a\u2028}`')).toBe(false)
  })

  it('checks long runs of blank lines in linear time', () => {
    const start = performance.now()
    expect(isValidFunctionBody('\n'.repeat(200_000) + 'var x = 1')).toBe(true)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('serialize', () => {
  it('never overlaps runs and reruns once after a burst of calls', async () => {
    let active = 0
    let maxActive = 0
    let runs = 0
    const release: (() => void)[] = []
    const run = serialize(async () => {
      runs++
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise<void>((r) => release.push(r))
      active--
    })

    const first = run()
    run()
    run()
    await Promise.resolve()
    expect(runs).toBe(1)
    release.shift()!()
    await vi.waitFor(() => expect(runs).toBe(2))
    release.shift()!()
    await first
    expect(runs).toBe(2)
    expect(maxActive).toBe(1)
  })

  it('keeps running after a failed run', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const task = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined)
    const run = serialize(task)
    await run()
    await run()
    expect(task).toHaveBeenCalledTimes(2)
    errors.mockRestore()
  })
})
