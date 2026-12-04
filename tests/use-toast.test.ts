import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useToast } from '../src/composables/useToast'

describe('useToast', () => {
  const { snackMessage, snackType, snackAction, showSnack, dismissSnack } = useToast()

  beforeEach(() => {
    vi.useFakeTimers()
    dismissSnack()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('clears a plain toast after 3000 ms', () => {
    showSnack('Saved')
    vi.advanceTimersByTime(2999)
    expect(snackMessage.value).toBe('Saved')
    vi.advanceTimersByTime(1)
    expect(snackMessage.value).toBe('')
  })

  it('keeps a toast with an action for 5000 ms', () => {
    const action = { label: 'Undo', handler: vi.fn() }
    showSnack('Deleted', 'success', action)
    vi.advanceTimersByTime(4999)
    expect(snackMessage.value).toBe('Deleted')
    expect(snackAction.value).toStrictEqual(action)
    vi.advanceTimersByTime(1)
    expect(snackMessage.value).toBe('')
    expect(snackAction.value).toBeNull()
  })

  it('clears the previous timer when called again', () => {
    showSnack('First')
    vi.advanceTimersByTime(2000)
    showSnack('Second')
    vi.advanceTimersByTime(1500)
    expect(snackMessage.value).toBe('Second')
    vi.advanceTimersByTime(1500)
    expect(snackMessage.value).toBe('')
  })

  it('dismissSnack clears message and action immediately and cancels the timer', () => {
    showSnack('Deleted', 'success', { label: 'Undo', handler: vi.fn() })
    dismissSnack()
    expect(snackMessage.value).toBe('')
    expect(snackAction.value).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('defaults type to success', () => {
    showSnack('Oops', 'danger')
    expect(snackType.value).toBe('danger')
    showSnack('Saved')
    expect(snackType.value).toBe('success')
  })
})
