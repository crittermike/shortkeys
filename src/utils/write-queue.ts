let tail: Promise<unknown> = Promise.resolve()

/**
 * Runs shortcut writes one at a time, in call order. Each write reads the shortcut list when it
 * runs, so a write queued behind a pending save (e.g. an import) can't overwrite what it stored.
 */
export function enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
  const run = tail.then(write, write)
  tail = run.catch(() => {})
  return run
}
