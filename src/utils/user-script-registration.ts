import { getBookmarkletCode, macroStepScriptId } from './bookmarklet'
import { isValidFunctionBody } from './function-body-syntax'

declare var handlers: Record<string, () => void>

export const USER_SCRIPT_ID = 'shortkeys-actions'

type UserScriptsApi = Pick<typeof chrome.userScripts, 'getScripts' | 'register' | 'update' | 'unregister'>

/**
 * Wrap `task` so overlapping calls never run it concurrently: a call during a run queues one
 * rerun, which starts after the current run finishes. Bursts (bulk bookmark imports, sync) collapse
 * into at most one extra run, and the last run always sees the newest state.
 */
export function serialize(task: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null
  let rerun = false
  const loop = async () => {
    do {
      rerun = false
      try {
        await task()
      } catch (e) {
        console.error(e)
      }
    } while (rerun)
    running = null
  }
  return () => {
    if (running) {
      rerun = true
      return running
    }
    running = loop()
    return running
  }
}

/** Handler ID for a macro's JavaScript step in the MAIN-world user script. */
export function macroStepHandlerId(shortcutId: string, stepIndex: number): string {
  return `${shortcutId}:${stepIndex}`
}

/**
 * Collect [handler id, code] pairs for everything the user script runs: JavaScript shortcuts and
 * macro steps, plus Open bookmark shortcuts (or macro steps) that point to bookmarklets.
 */
async function collectHandlers(
  keys: any[],
  resolve: (title: string | undefined) => Promise<string>,
): Promise<[string, string][]> {
  // One bad bookmark lookup shouldn't drop every other handler. Bookmarklet bodies are spliced into
  // the shared script, so skip any that don't parse on their own: they would break every handler
  // or run code when the page loads instead of when the shortcut is pressed.
  const resolveBookmarklet = async (title: string | undefined) => {
    const code = await resolve(title).catch(() => '')
    return code && isValidFunctionBody(code) ? code : ''
  }
  const entries: [string, string][] = []
  for (const k of keys) {
    if (k.action === 'javascript') {
      entries.push([k.id, k.code])
    } else if (k.action === 'openbookmark' && k.id) {
      const code = await resolveBookmarklet(k.bookmark)
      if (code) entries.push([k.id, code])
    } else if (k.action === 'macro' && k.id && Array.isArray(k.macroSteps)) {
      for (const [index, step] of k.macroSteps.entries()) {
        if (step?.action === 'javascript' && step.code) {
          entries.push([macroStepHandlerId(k.id, index), step.code])
        } else if (step?.action === 'openbookmark') {
          const code = await resolveBookmarklet(step.bookmark)
          if (code) entries.push([macroStepScriptId(k.id, index), code])
        }
      }
    }
  }
  return entries
}

/**
 * Keep the MAIN-world user script in sync with the saved JavaScript shortcuts, macro steps and bookmarklets.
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
      }, '{__proto__:null,') + '}'

    // Serialized via toString(); `var handlers` must stay function-scoped in the generated code.
    // It only runs after serialization, so v8 can't map its coverage back here; the eval-based
    // tests in tests/user-script-registration.test.ts cover it.
    /* v8 ignore start */
    function registerHandlers() {
      document.addEventListener('shortkeys_js_run', function (e: any) {
        // The page controls prototypes in the MAIN world: the map has a null prototype so inherited
        // getters can't see it, and a plain call avoids a patchable Function.prototype.call. The
        // generated script is sloppy mode, so `this` is still the window bookmarklets expect.
        var fn = handlers[e.detail]
        if (typeof fn === 'function') fn()
      })
    }
    /* v8 ignore stop */

    const scripts = [
      {
        id: USER_SCRIPT_ID,
        matches: ['*://*/*', 'file:///*'] as string[],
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
