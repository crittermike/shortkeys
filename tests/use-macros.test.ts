import { describe, expect, it, vi } from 'vitest'
import type { KeySetting } from '../src/utils/url-matching'
import { MAX_MACRO_STEPS } from '../src/actions/action-handlers'

const expandedRow = vi.hoisted(() => ({ value: null as number | null }))
vi.mock('../src/composables/useShortcuts', () => ({
  useShortcuts: () => ({ expandedRow }),
}))
const { useMacros } = await import('../src/composables/useMacros')

const steps = (...actions: string[]) => actions.map((action) => ({ action }))

describe('useMacros step editing', () => {
  describe('addMacroStep', () => {
    it('initializes macroSteps when missing', () => {
      const row: KeySetting = { key: 'a', action: 'macro' }
      useMacros().addMacroStep(row)
      expect(row.macroSteps).toEqual([{ action: '' }])
    })

    it('appends a blank step to existing steps', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: steps('newtab') }
      useMacros().addMacroStep(row)
      expect(row.macroSteps).toEqual(steps('newtab', ''))
    })

    it('stops at MAX_MACRO_STEPS', () => {
      const row: KeySetting = { key: 'a', action: 'macro' }
      const { addMacroStep } = useMacros()
      for (let i = 0; i < MAX_MACRO_STEPS + 3; i++) addMacroStep(row)
      expect(MAX_MACRO_STEPS).toBe(10)
      expect(row.macroSteps).toHaveLength(MAX_MACRO_STEPS)
    })
  })

  describe('removeMacroStep', () => {
    it('removes the step at the index', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: steps('a', 'b', 'c') }
      useMacros().removeMacroStep(row, 1)
      expect(row.macroSteps).toEqual(steps('a', 'c'))
    })

    it('is a no-op when macroSteps is undefined', () => {
      const row: KeySetting = { key: 'a', action: 'macro' }
      useMacros().removeMacroStep(row, 0)
      expect(row.macroSteps).toBeUndefined()
    })
  })

  describe('moveMacroStep', () => {
    it('swaps with the previous step when moving up', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: steps('a', 'b', 'c') }
      useMacros().moveMacroStep(row, 2, 'up')
      expect(row.macroSteps).toEqual(steps('a', 'c', 'b'))
    })

    it('swaps with the next step when moving down', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: steps('a', 'b', 'c') }
      useMacros().moveMacroStep(row, 0, 'down')
      expect(row.macroSteps).toEqual(steps('b', 'a', 'c'))
    })

    it('is a no-op when moving the first step up', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: steps('a', 'b') }
      useMacros().moveMacroStep(row, 0, 'up')
      expect(row.macroSteps).toEqual(steps('a', 'b'))
    })

    it('is a no-op when moving the last step down', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: steps('a', 'b') }
      useMacros().moveMacroStep(row, 1, 'down')
      expect(row.macroSteps).toEqual(steps('a', 'b'))
    })

    it('is a no-op without steps', () => {
      const row: KeySetting = { key: 'a', action: 'macro' }
      useMacros().moveMacroStep(row, 0, 'down')
      expect(row.macroSteps).toBeUndefined()
    })
  })

  describe('convertToMacro', () => {
    it('starts with no steps when the row has no action', () => {
      expandedRow.value = null
      const row: KeySetting = { key: 'a' }
      useMacros().convertToMacro(row, 3)
      expect(row.action).toBe('macro')
      expect(row.macroSteps).toEqual([])
      expect(expandedRow.value).toBe(3)
    })
  })

  describe('convertToSingleAction', () => {
    it('clears the action when macroSteps is undefined', () => {
      const row: KeySetting = { key: 'a', action: 'macro' }
      expect(() => useMacros().convertToSingleAction(row)).not.toThrow()
      expect(row.action).toBe('')
      expect(row.macroSteps).toBeUndefined()
    })

    it('clears the action when macroSteps is empty', () => {
      const row: KeySetting = { key: 'a', action: 'macro', macroSteps: [] }
      expect(() => useMacros().convertToSingleAction(row)).not.toThrow()
      expect(row.action).toBe('')
      expect(row.macroSteps).toBeUndefined()
    })
  })
})
