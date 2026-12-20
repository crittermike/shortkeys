import { describe, it, expect } from 'vitest'
import { enqueueWrite } from '../src/utils/write-queue'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('enqueueWrite', () => {
  it('runs writes one at a time in call order', async () => {
    const log: string[] = []
    const slow = deferred<void>()

    const first = enqueueWrite(async () => {
      log.push('first:start')
      await slow.promise
      log.push('first:end')
    })
    const second = enqueueWrite(async () => {
      log.push('second:start')
      log.push('second:end')
    })

    await Promise.resolve()
    await Promise.resolve()
    expect(log).toEqual(['first:start'])

    slow.resolve()
    await Promise.all([first, second])
    expect(log).toEqual(['first:start', 'first:end', 'second:start', 'second:end'])
  })

  it('rejects the caller with its write error and keeps running later writes', async () => {
    const error = new Error('quota exceeded')
    const failed = enqueueWrite(() => Promise.reject(error))
    const next = enqueueWrite(async () => 'saved')

    await expect(failed).rejects.toBe(error)
    await expect(next).resolves.toBe('saved')
  })

  it('gives each caller the value its own write resolved with', async () => {
    const results = await Promise.all([
      enqueueWrite(async () => 1),
      enqueueWrite(async () => 'two'),
      enqueueWrite(async () => ({ three: 3 })),
    ])
    expect(results).toEqual([1, 'two', { three: 3 }])
  })
})
