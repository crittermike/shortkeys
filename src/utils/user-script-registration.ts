import { getBookmarkletCode, macroStepScriptId } from './bookmarklet'

declare var handlers: Record<string, () => void>

export const USER_SCRIPT_ID = 'shortkeys-actions'

type UserScriptsApi = Pick<typeof chrome.userScripts, 'getScripts' | 'register' | 'update' | 'unregister'>

/** Collect [handler id, code] pairs for JavaScript shortcuts and Open bookmark shortcuts (or macro steps) that point to bookmarklets. */
async function collectHandlers(
  keys: any[],
  resolve: (title: string | undefined) => Promise<string>,
): Promise<[string, string][]> {
  // One bad bookmark lookup shouldn't drop every other handler.
  const resolveBookmarklet = (title: string | undefined) => resolve(title).catch(() => '')
  const entries: [string, string][] = []
  for (const k of keys) {
    if (k.action === 'javascript') {
      entries.push([k.id, k.code])
    } else if (k.action === 'openbookmark' && k.id) {
      const code = await resolveBookmarklet(k.bookmark)
      if (code) entries.push([k.id, code])
    } else if (k.action === 'macro' && k.id && Array.isArray(k.macroSteps)) {
      for (const [index, step] of k.macroSteps.entries()) {
        if (step?.action !== 'openbookmark') continue
        const code = await resolveBookmarklet(step.bookmark)
        if (code) entries.push([macroStepScriptId(k.id, index), code])
      }
    }
  }
  return entries
}

/**
 * Keep the MAIN-world user script in sync with the saved JavaScript shortcuts and bookmarklets.
 * Removes the script when nothing is left to run, so deleted code stops running.
 */
export async function syncUserScript(
  api: UserScriptsApi,
  keys: any[],
  resolveBookmarklet: (title: string | undefined) => Promise<string> = getBookmarkletCode,
): Promise<void> {
  try {
    const jsActions = await collectHandlers(keys, resolveBookmarklet)
    const existingScripts = await api.getScripts({ ids: [USER_SCRIPT_ID] })

    if (jsActions.length === 0) {
      if (existingScripts.length) {
        await api.unregister({ ids: [USER_SCRIPT_ID] })
      }
      return
    }

    const handlersObj =
      jsActions.reduce((acc: string, [id, code]) => {
        acc += JSON.stringify(id) + ':'
        // Newline so a trailing // comment can't swallow the closing brace.
        acc += 'function() {' + code + '\n},'
        return acc
      }, '{') + '}'

    // Serialized via toString(); `var handlers` must stay function-scoped in the generated code.
    // It only runs after serialization, so v8 can't map its coverage back here; the eval-based
    // tests in tests/user-script-registration.test.ts cover it.
    /* v8 ignore start */
    function registerHandlers() {
      document.addEventListener('shortkeys_js_run', function (e: any) {
        if (handlers[e.detail]) {
          handlers[e.detail]()
        }
      })
    }
    /* v8 ignore stop */

    const scripts = [
      {
        id: USER_SCRIPT_ID,
        matches: ['*://*/*'] as string[],
        world: 'MAIN' as const,
        js: [{ code: `(function(){var handlers = ${handlersObj};\n(${registerHandlers.toString()})();})();` }],
      },
    ]

    if (existingScripts.length) {
      await api.update(scripts)
    } else {
      await api.register(scripts)
    }
  } catch (e) {
    // User hasn't enabled "Allow User Scripts" (or bookmarks are unavailable) — silently ignore
  }
}
