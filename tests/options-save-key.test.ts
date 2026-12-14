import { describe, it, expect } from 'vitest'
import { isSaveKey } from '../src/utils/options-save-key'

function press(init: Partial<KeyboardEvent> = {}) {
  return isSaveKey({
    key: 's', code: 'KeyS', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, ...init,
  } as KeyboardEvent)
}

describe('isSaveKey', () => {
  it('accepts Ctrl+S and Cmd+S, including with Caps Lock on', () => {
    expect(press()).toBe(true)
    expect(press({ ctrlKey: false, metaKey: true })).toBe(true)
    expect(press({ key: 'S' })).toBe(true)
  })

  it('ignores a bare S, other keys and extra modifiers', () => {
    expect(press({ ctrlKey: false })).toBe(false)
    expect(press({ key: 'd', code: 'KeyD' })).toBe(false)
    expect(press({ shiftKey: true })).toBe(false)
    expect(press({ altKey: true })).toBe(false)
    expect(press({ metaKey: true })).toBe(false)
  })

  it('matches the physical S key on non-Latin layouts but not on Latin remaps like Dvorak', () => {
    expect(press({ key: 'ы' })).toBe(true)
    expect(press({ key: 'o' })).toBe(false)
  })

  it('leaves events another handler already took, such as the shortcut recorder', () => {
    expect(press({ defaultPrevented: true })).toBe(false)
  })
})
