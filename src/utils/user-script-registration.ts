declare var handlers: Record<string, () => void>

export const USER_SCRIPT_ID = 'shortkeys-actions'

type UserScriptsApi = Pick<typeof chrome.userScripts, 'getScripts' | 'register' | 'update' | 'unregister'>

/** Handler ID for a macro's JavaScript step in the MAIN-world user script. */
export function macroStepHandlerId(shortcutId: string, stepIndex: number): string {
  return `${shortcutId}:${stepIndex}`
}

/** Collect every JavaScript snippet the user script runs: top-level shortcuts and macro steps. */
function collectHandlers(keys: any[]): { id: string; code: string }[] {
  const handlers: { id: string; code: string }[] = []
  for (const k of keys) {
    if (k.action === 'javascript') {
      handlers.push({ id: k.id, code: k.code })
    } else if (k.action === 'macro' && k.id && Array.isArray(k.macroSteps)) {
      k.macroSteps.forEach((step: any, i: number) => {
        if (step?.action === 'javascript' && step.code) {
          handlers.push({ id: macroStepHandlerId(k.id, i), code: step.code })
        }
      })
    }
  }
  return handlers
}

/**
 * Keep the MAIN-world user script in sync with the saved JavaScript shortcuts and macro steps.
 * Removes the script when no JavaScript remains, so deleted code stops running.
 */
export async function syncUserScript(api: UserScriptsApi, keys: any[]): Promise<void> {
  const jsActions = collectHandlers(keys)

  try {
    const existingScripts = await api.getScripts({ ids: [USER_SCRIPT_ID] })

    if (jsActions.length === 0) {
      if (existingScripts.length) {
        await api.unregister({ ids: [USER_SCRIPT_ID] })
      }
      return
    }

    const handlersObj =
      jsActions.reduce((acc: string, cur: any) => {
        acc += JSON.stringify(cur.id) + ':'
        acc += 'function() {' + cur.code + '},'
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
    // User hasn't enabled "Allow User Scripts" — silently ignore
  }
}
