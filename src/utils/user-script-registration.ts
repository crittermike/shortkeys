import { getBookmarkletCode, macroStepScriptId } from './bookmarklet'
import { isValidFunctionBody } from './function-body-syntax'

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
  // a wrapper function, so skip any that don't parse as one function body: they would run code
  // when the page loads instead of when the shortcut is pressed.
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

    // Serialized via toString(); it only runs after serialization, so v8 can't map its coverage
    // back here. The eval-based tests in tests/user-script-registration.test.ts cover it.
    /* v8 ignore start */
    function listen(id: string, run: () => void) {
      // The page controls prototypes in the MAIN world, so compare ids directly instead of looking
      // them up in a map, and call `run` plainly instead of through a patchable Function.prototype.call.
      document.addEventListener('shortkeys_js_run', function (e: any) {
        if (e.detail === id) run()
      })
    }
    /* v8 ignore stop */

    // One source per handler: each is compiled as its own script, so a body the browser rejects
    // (for example duplicate `let` declarations) only disables its own shortcut. The arrow function
    // takes `this` from the sloppy-mode wrapper, so even a "use strict" body sees the window.
    const js = jsActions.map(([id, code]) => ({
      // Newline so a trailing // comment can't swallow the closing brace.
      code: `(function(){(${listen.toString()})(${JSON.stringify(id)}, () => {${code}\n});})();`,
    }))

    const scripts = [
      {
        id: USER_SCRIPT_ID,
        matches: ['*://*/*', 'file:///*'] as string[],
        world: 'MAIN' as const,
        js,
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
