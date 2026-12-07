import { ref, computed } from 'vue'
import { getAvailableActionCategories } from '@/utils/actions-registry'
import { useShortcuts } from './useShortcuts'
import { useConflicts } from './useConflicts'
import { DEFAULT_GROUP } from '@/utils/default-group'
import { isFeatureEnabled } from '@/utils/feature-flags'

// Module-level state (singleton) so all callers share the same searchQuery
const searchQuery = ref('')

/** Build a lookup from action value → label */
const actionLabels = computed(() => {
  const map: Record<string, string> = {}
  for (const actions of Object.values(getAvailableActionCategories())) {
    for (const a of actions) map[a.value] = a.label
  }
  return map
})

/** ACTION_CATEGORIES without 'macro' to prevent recursive macros, with descriptions as sublabels */
const macroActionOptions = computed(() => {
  const filtered: Record<string, { value: string; label: string; sublabel?: string }[]> = {}
  for (const [category, actions] of Object.entries(getAvailableActionCategories())) {
    const withoutMacro = actions.filter((a) => a.value !== 'macro')
    if (withoutMacro.length > 0) {
      filtered[category] = withoutMacro.map((a) => ({
        value: a.value,
        label: a.label,
        sublabel: a.description,
      }))
    }
  }
  return filtered
})

export function useSearch() {
  const { keys } = useShortcuts()
  const { conflicts } = useConflicts()

  /** Indices of shortcuts that match the search query */
  const filteredIndices = computed(() => {
    const q = searchQuery.value.toLowerCase().trim()
    if (!q) return keys.value.map((_: any, i: number) => i)
    const matchGroups = isFeatureEnabled('options-search-groups')
    return keys.value
      .map((row: any, i: number) => {
        const label = (row.label || '').toLowerCase()
        const key = (row.key || '').toLowerCase()
        const action = (actionLabels.value[row.action] || row.action || '').toLowerCase()
        if (label.includes(q) || key.includes(q) || action.includes(q)) return i
        if (matchGroups && (row.group || DEFAULT_GROUP).toLowerCase().includes(q)) return i
        return -1
      })
      .filter((i: number) => i >= 0)
  })

  /** Actions matching the search query, so a filter with no matching shortcuts can offer to add one */
  const matchingActions = computed(() => {
    const q = searchQuery.value.toLowerCase().trim()
    if (!q) return []
    return Object.values(getAvailableActionCategories())
      .flat()
      .filter((a) => a.label.toLowerCase().includes(q) || a.description?.toLowerCase().includes(q))
      .slice(0, 5)
  })

  const stats = computed(() => {
    const total = keys.value.length
    const enabled = keys.value.filter((k: any) => k.enabled !== false).length
    const disabled = total - enabled
    const withConflicts = conflicts.value.size
    return { total, enabled, disabled, withConflicts }
  })

  return { searchQuery, actionLabels, macroActionOptions, filteredIndices, matchingActions, stats }
}
