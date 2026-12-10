import { describe, it, expect } from 'vitest'
import { recordingStopValue } from '../src/utils/shortcut-recorder'

describe('recordingStopValue', () => {
  it('emits the recorded sequence whether or not the flag is on', () => {
    expect(recordingStopValue('ctrl+k', ['g', 'i'], false)).toBe('g i')
    expect(recordingStopValue('ctrl+k', ['alt+j'], true)).toBe('alt+j')
  })

  it('leaves the shortcut blank when nothing was recorded and the flag is off', () => {
    expect(recordingStopValue('ctrl+k', [], false)).toBeNull()
  })

  it('restores the previous shortcut when nothing was recorded and the flag is on', () => {
    expect(recordingStopValue('ctrl+k', [], true)).toBe('ctrl+k')
  })

  it('emits nothing when there was no previous shortcut to restore', () => {
    expect(recordingStopValue('', [], true)).toBeNull()
  })
})
