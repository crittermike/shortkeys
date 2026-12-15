// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useTheme } from '../src/composables/useTheme'

function stubSystemDark(matches: boolean) {
  const matchMedia = vi.fn().mockReturnValue({ matches })
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMedia })
  return matchMedia
}

describe('useTheme', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('uses a saved dark theme over the system preference', () => {
    localStorage.setItem('shortkeys-theme', 'dark')
    const matchMedia = stubSystemDark(false)
    const { darkMode, initTheme } = useTheme()
    initTheme()
    expect(darkMode.value).toBe(true)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(matchMedia).not.toHaveBeenCalled()
  })

  it('uses a saved light theme over the system preference', () => {
    localStorage.setItem('shortkeys-theme', 'light')
    const matchMedia = stubSystemDark(true)
    const { darkMode, initTheme } = useTheme()
    initTheme()
    expect(darkMode.value).toBe(false)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(matchMedia).not.toHaveBeenCalled()
  })

  it.each([
    [true, 'dark'],
    [false, 'light'],
  ])('falls back to the system preference (dark=%s) when nothing is saved', (systemDark, theme) => {
    const matchMedia = stubSystemDark(systemDark)
    const { darkMode, initTheme } = useTheme()
    initTheme()
    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)')
    expect(darkMode.value).toBe(systemDark)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
  })

  it('ignores an unrecognized saved value', () => {
    localStorage.setItem('shortkeys-theme', 'purple')
    stubSystemDark(true)
    const { darkMode, initTheme } = useTheme()
    initTheme()
    expect(darkMode.value).toBe(true)
  })

  it('toggles the theme, applies it and saves it', () => {
    stubSystemDark(false)
    const { darkMode, initTheme, toggleTheme } = useTheme()
    initTheme()

    toggleTheme()
    expect(darkMode.value).toBe(true)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('shortkeys-theme')).toBe('dark')

    toggleTheme()
    expect(darkMode.value).toBe(false)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem('shortkeys-theme')).toBe('light')
  })

  it('falls back to the system preference when localStorage throws', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    stubSystemDark(true)
    const { darkMode, initTheme } = useTheme()
    expect(() => initTheme()).not.toThrow()
    expect(darkMode.value).toBe(true)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    getItem.mockRestore()
  })
})
