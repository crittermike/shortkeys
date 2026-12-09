// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { isFilterFocusKey } from '../src/utils/options-search-keys'

function press(target: HTMLElement | null, init: Partial<KeyboardEvent> = {}) {
  return isFilterFocusKey({
    key: '/', ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false,
    target, ...init,
  } as KeyboardEvent)
}

describe('isFilterFocusKey', () => {
  it('accepts a bare slash on non-editable elements', () => {
    expect(press(document.body)).toBe(true)
    expect(press(document.createElement('button'))).toBe(true)
  })

  it('ignores other keys, modified slashes and handled events', () => {
    expect(press(document.body, { key: 'a' })).toBe(false)
    expect(press(document.body, { ctrlKey: true })).toBe(false)
    expect(press(document.body, { metaKey: true })).toBe(false)
    expect(press(document.body, { altKey: true })).toBe(false)
    expect(press(document.body, { defaultPrevented: true })).toBe(false)
  })

  it('accepts a bare slash with no target but still ignores modified slashes', () => {
    expect(press(null)).toBe(true)
    expect(press(null, { ctrlKey: true })).toBe(false)
  })

  it('leaves the key to the browser when the filter is on a hidden tab', () => {
    const e = { key: '/', ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: document.body } as unknown as KeyboardEvent
    expect(isFilterFocusKey(e, false)).toBe(false)
    expect(isFilterFocusKey(e, true)).toBe(true)
  })

  it('leaves typing in form fields alone', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(press(document.createElement(tag))).toBe(false)
    }
  })

  it('leaves typing in editors and ARIA text widgets alone', () => {
    const editor = document.createElement('div')
    editor.className = 'cm-editor'
    const line = document.createElement('div')
    editor.appendChild(line)
    expect(press(line)).toBe(false)

    const combo = document.createElement('div')
    combo.setAttribute('role', 'combobox')
    expect(press(combo)).toBe(false)

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const child = document.createElement('span')
    editable.appendChild(child)
    expect(press(child)).toBe(false)
  })
})
