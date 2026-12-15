import { describe, it, expect } from 'vitest'
import { recordingStopValue } from '../src/utils/shortcut-recorder'

describe('recordingStopValue', () => {
  it('emits the recorded sequence', () => {
    expect(recordingStopValue('ctrl+k', ['g', 'i'])).toBe('g i')
    expect(recordingStopValue('ctrl+k', ['alt+j'])).toBe('alt+j')
  })

  it('restores the previous shortcut when nothing was recorded', () => {
    expect(recordingStopValue('ctrl+k', [])).toBe('ctrl+k')
  })

  it('emits nothing when there was no previous shortcut to restore', () => {
    expect(recordingStopValue('', [])).toBeNull()
  })
})
