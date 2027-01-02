<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { getActionLabel, getActionOptionsForSelect } from '@/utils/actions-registry'
import type { KeySetting, GroupSettings } from '@/utils/url-matching'
import { needsActionSettings } from '@/utils/action-parameters'
import { getPaletteItems, getQuickAddKeyWarnings, stepPaletteIndex, type PaletteItem } from '@/utils/command-palette'
import { loadKeys, saveKeys, loadGroupSettings } from '@/utils/storage'
import { useTheme } from '@/composables/useTheme'
import ShortcutRecorder from '@/components/ShortcutRecorder.vue'
import SearchSelect from '@/components/SearchSelect.vue'
import { formatKeyParts } from '@/utils/format-key'

const query = ref('')
const keys = ref<KeySetting[]>([])
const selectedIndex = ref(0)
const searchInput = ref<HTMLInputElement | null>(null)
const quickAdd = ref<HTMLElement | null>(null)
const currentUrl = ref('')
const groupSettings = ref<Record<string, GroupSettings>>({})
const error = ref('')
useTheme().initTheme()

const creating = ref(false)
const newKey = ref('')
const newAction = ref('')

function startCreating() {
  creating.value = true
  newKey.value = ''
  newAction.value = ''
  nextTick(() => {
    quickAdd.value?.querySelector<HTMLInputElement>('.shortcut-input')?.focus()
  })
}

function cancelCreating() {
  creating.value = false
  newKey.value = ''
  newAction.value = ''
  nextTick(() => {
    searchInput.value?.focus()
  })
}

async function saveNewShortcut() {
  if (!newKey.value || !newAction.value) return
  error.value = ''
  try {
    if (needsActionSettings(newAction.value)) {
      const params = new URLSearchParams({ key: newKey.value, action: newAction.value })
      await chrome.tabs.create({ url: chrome.runtime.getURL('/options.html') + '?' + params.toString() })
      window.close()
      return
    }
    const saved = await loadKeys()
    const currentKeys: KeySetting[] = saved ? JSON.parse(saved) : []
    currentKeys.push({
      id: crypto.randomUUID(), key: newKey.value, action: newAction.value, enabled: true,
    })
    await saveKeys(currentKeys)
    keys.value = currentKeys
    cancelCreating()
  } catch (cause) {
    console.error('[Shortkeys] Could not create shortcut:', cause)
    error.value = 'Could not create shortcut. Please try again.'
  }
}

const newKeyWarnings = computed(() => getQuickAddKeyWarnings(newKey.value, keys.value))

const filtered = computed(() => getPaletteItems(keys.value, currentUrl.value, groupSettings.value, query.value))
const showResults = computed(() => filtered.value.length > 0 && !creating.value)
const searchAria = computed(() => ({
  role: 'combobox',
  'aria-label': 'Search shortcuts and actions',
  'aria-autocomplete': 'list' as const,
  'aria-controls': 'palette-results',
  'aria-expanded': showResults.value,
  'aria-activedescendant': showResults.value ? `palette-option-${selectedIndex.value}` : undefined,
}))
watch(filtered, () => { selectedIndex.value = 0 })

async function triggerItem(item: PaletteItem) {
  error.value = ''
  try {
    const response = await chrome.runtime.sendMessage({
      action: 'runPaletteAction', shortcutId: item.shortcut?.id, builtinAction: item.shortcut ? undefined : item.action,
    })
    if (response?.error) throw new Error(response.error)
    window.close()
  } catch (cause) {
    console.error('[Shortkeys] Could not run action:', cause)
    error.value = cause instanceof Error ? cause.message : 'Could not run action.'
  }
}

function onKeydown(e: KeyboardEvent) {
  if (creating.value) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedIndex.value = stepPaletteIndex(selectedIndex.value, 1, filtered.value.length)
    scrollToSelected()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedIndex.value = stepPaletteIndex(selectedIndex.value, -1, filtered.value.length)
    scrollToSelected()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (filtered.value[selectedIndex.value]) {
      triggerItem(filtered.value[selectedIndex.value])
    }
  }
}

function scrollToSelected() {
  nextTick(() => {
    const el = document.querySelector('.result-row.selected') as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function openSettings() {
  chrome.runtime.openOptionsPage()
  window.close()
}

onMounted(async () => {
  try {
    const [saved, groups, tabs] = await Promise.all([
      loadKeys(), loadGroupSettings(), chrome.tabs.query({ active: true, currentWindow: true }),
    ])
    keys.value = JSON.parse(saved || '[]')
    groupSettings.value = groups
    currentUrl.value = tabs[0]?.url || ''
  } catch (cause) {
    console.error('[Shortkeys] Could not load palette:', cause)
    error.value = 'Could not load actions. Please reopen the palette.'
  }
  await nextTick()
  searchInput.value?.focus()
})
</script>

<template>
  <div class="popup">
    <div class="search-bar">
      <i class="mdi mdi-magnify"></i>
      <input
        ref="searchInput"
        v-model="query"
        v-bind="searchAria"
        @keydown="onKeydown"
        placeholder="Search shortcuts and actions…"
        autofocus
      />
    </div>
    <div v-if="creating" ref="quickAdd" class="quick-add">
      <div class="quick-add-field">
        <label class="quick-add-label">Shortcut</label>
        <ShortcutRecorder v-model="newKey" />
        <p v-for="(warning, wi) in newKeyWarnings" :key="wi" class="quick-add-warning" role="status">
          <i class="mdi mdi-alert-outline" aria-hidden="true"></i> {{ warning }}
        </p>
      </div>
      <div class="quick-add-field">
        <label class="quick-add-label">Action</label>
        <SearchSelect v-model="newAction" :options="getActionOptionsForSelect()" placeholder="Choose an action…" />
      </div>
      <div class="quick-add-actions">
        <button class="quick-add-cancel" @click="cancelCreating" type="button">Cancel</button>
        <button class="quick-add-save" @click="saveNewShortcut" type="button" :disabled="!newKey || !newAction">{{ needsActionSettings(newAction) ? 'Configure' : 'Save' }}</button>
      </div>
    </div>
    <div id="palette-results" class="results" v-if="showResults" role="listbox" aria-label="Shortcuts and actions">
      <button
        v-for="(item, i) in filtered"
        :key="item.id"
        :class="['result-row', { selected: i === selectedIndex }]"
        :id="`palette-option-${i}`"
        role="option"
        :aria-selected="i === selectedIndex"
        tabindex="-1"
        @click="triggerItem(item)"
        @mouseenter="selectedIndex = i"
      >
        <div class="result-info">
          <span class="result-label">{{ item.label }}</span>
          <span class="result-action">{{ item.shortcut ? getActionLabel(item.action) : item.category }}</span>
        </div>
        <div class="result-key" v-if="item.key">
          <template v-for="(step, si) in formatKeyParts(item.key)" :key="si">
            <span v-if="si > 0" class="key-then">then</span>
            <kbd v-for="(part, pi) in step" :key="pi">{{ part }}</kbd>
          </template>
        </div>
      </button>
    </div>
    <div v-else-if="!creating" class="empty">
      <span>No matching shortcuts or actions</span>
      <button type="button" class="empty-create" @click="startCreating">
        <i class="mdi mdi-plus" aria-hidden="true"></i> Create a shortcut
      </button>
    </div>
    <p v-if="error" class="popup-error" role="alert">{{ error }}</p>
    <div class="footer">
      <span class="hint"><kbd>↑↓</kbd> navigate <kbd>↵</kbd> trigger</span>
      <div class="footer-links">
        <button type="button" class="settings-link" @click="startCreating" v-if="!creating">
          <i class="mdi mdi-plus" aria-hidden="true"></i> New
        </button>
        <button type="button" class="settings-link" @click="openSettings">
          <i class="mdi mdi-cog-outline" aria-hidden="true"></i> Settings
        </button>
      </div>
    </div>
  </div>
</template>

<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  width: 360px;
  max-height: 480px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 13px;
  color: #1a1a2e;
  background: #fff;
}

.popup { display: flex; flex-direction: column; max-height: 480px; }
.popup-error { padding: 8px 14px; color: #b91c1c; }

.search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid #e2e8f0;
}

.search-bar .mdi { color: #94a3b8; font-size: 18px; flex-shrink: 0; }

.search-bar input {
  flex: 1;
  border: none;
  outline: none;
  font-size: 14px;
  color: #1a1a2e;
  background: transparent;
}

.search-bar input::placeholder { color: #cbd5e1; }

.results {
  flex: 1;
  overflow-y: auto;
  max-height: 360px;
}

.result-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  padding: 10px 14px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background 0.1s;
  gap: 12px;
}

.result-row:hover, .result-row.selected { background: #f1f5f9; }
.result-row.selected { background: #eef2ff; }

.result-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.result-label {
  font-size: 13px;
  font-weight: 500;
  color: #1a1a2e;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.result-action {
  font-size: 11px;
  color: #94a3b8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.result-key {
  display: flex;
  gap: 3px;
  flex-shrink: 0;
}

.result-key .key-then {
  font-size: 11px;
  color: var(--text-muted, #94a3b8);
  align-self: center;
  margin: 0 2px;
}

.result-key kbd {
  display: inline-block;
  padding: 2px 6px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  font-family: -apple-system, BlinkMacSystemFont, 'SF Mono', Menlo, monospace;
  font-size: 11px;
  color: #475569;
  line-height: 1.4;
  text-transform: capitalize;
}

.empty {
  padding: 32px 14px;
  text-align: center;
  color: #94a3b8;
  font-size: 13px;
}

.empty-create {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 12px auto 0;
  padding: 5px 10px;
  border: none;
  border-radius: 5px;
  background: #4361ee;
  color: white;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.empty-create:hover { background: #3651d4; }
.empty-create:focus-visible { outline: 2px solid #4361ee; outline-offset: 2px; }

.footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 14px;
  border-top: 1px solid #e2e8f0;
  background: #f8fafc;
}

.footer .hint {
  color: #94a3b8;
  font-size: 11px;
}

.footer kbd {
  display: inline-block;
  padding: 1px 4px;
  background: #e2e8f0;
  border-radius: 3px;
  font-family: inherit;
  font-size: 10px;
  color: #64748b;
}

.settings-link {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #64748b;
  font-size: 12px;
  cursor: pointer;
  text-decoration: none;
  transition: color 0.15s;
}

.settings-link:hover { color: #4361ee; }
button.settings-link {
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  font-size: 12px;
  border-radius: 4px;
}
button.settings-link:focus-visible {
  color: #4361ee;
  outline: 2px solid #4361ee;
  outline-offset: 2px;
}
.settings-link .mdi { font-size: 14px; }

.footer-links {
  display: flex;
  gap: 12px;
}

.quick-add {
  padding: 12px 14px;
  border-bottom: 1px solid #e2e8f0;
  background: #f8fafc;
}

.quick-add-field {
  margin-bottom: 8px;
}

.quick-add-warning {
  display: flex;
  gap: 4px;
  margin-top: 4px;
  font-size: 11px;
  line-height: 1.4;
  color: #b45309;
}

.quick-add-label {
  display: block;
  font-size: 10px;
  font-weight: 500;
  color: #94a3b8;
  margin-bottom: 3px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
}

.quick-add-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  margin-top: 4px;
}

.quick-add-cancel {
  padding: 5px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 5px;
  background: white;
  color: #64748b;
  font-size: 12px;
  cursor: pointer;
}

.quick-add-save {
  padding: 5px 10px;
  border: none;
  border-radius: 5px;
  background: #4361ee;
  color: white;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.quick-add-save:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.quick-add-save:hover:not(:disabled) {
  background: #3451d1;
}

/* Variables also feed SearchSelect and ShortcutRecorder. */
[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0c0f1a;
  --bg-card: #161b2e;
  --bg-elevated: #1c2237;
  --bg-input: #0c0f1a;
  --bg-hover: #242b42;
  --text: #e8eaf0;
  --text-secondary: #8b92a8;
  /* Popup text is small, so muted text and accent stay at 4.5:1 or better. */
  --text-muted: #8b92a8;
  --text-placeholder: #3d4560;
  --border: #2a3150;
  --border-light: #1e2440;
  --blue: #818cf8;
  --blue-hover: #818cf8;
  --blue-bg: rgba(99,102,241,0.15);
}
[data-theme="dark"] body { background: var(--bg-card); color: var(--text); }
[data-theme="dark"] .search-bar,
[data-theme="dark"] .quick-add { border-color: var(--border); }
[data-theme="dark"] .search-bar input,
[data-theme="dark"] .result-label { color: var(--text); }
[data-theme="dark"] .search-bar input::placeholder { color: var(--text-muted); }
[data-theme="dark"] .result-action,
[data-theme="dark"] .empty,
[data-theme="dark"] .footer .hint,
[data-theme="dark"] .quick-add-label { color: var(--text-secondary); }
[data-theme="dark"] .result-row:hover { background: var(--bg-hover); }
[data-theme="dark"] .result-row.selected { background: var(--blue-bg); }
[data-theme="dark"] .result-key kbd,
[data-theme="dark"] .footer kbd { background: var(--bg-elevated); border-color: var(--border); color: var(--text-secondary); }
[data-theme="dark"] .footer,
[data-theme="dark"] .quick-add { background: var(--bg); border-color: var(--border); }
[data-theme="dark"] .settings-link { color: var(--text-secondary); }
[data-theme="dark"] .settings-link:hover,
[data-theme="dark"] button.settings-link:focus-visible { color: var(--blue-hover); }
[data-theme="dark"] .popup-error { color: #fca5a5; }
[data-theme="dark"] .quick-add-warning { color: var(--warning-text, #fcd34d); }
[data-theme="dark"] .quick-add-cancel { background: var(--bg-elevated); border-color: var(--border); color: var(--text-secondary); }
[data-theme="dark"] .quick-add .field-input,
[data-theme="dark"] .quick-add .ss-trigger { background: var(--bg-input); border-color: var(--border); color: var(--text); }
[data-theme="dark"] .quick-add .record-btn { background: var(--bg-elevated); border-color: var(--border); color: var(--text-secondary); }
[data-theme="dark"] .quick-add .record-btn:hover { background: var(--bg-hover); color: var(--text); }
[data-theme="dark"] .quick-add .field-input::placeholder,
[data-theme="dark"] .quick-add .ss-trigger-text.placeholder { color: var(--text-muted); }

/* ShortcutRecorder overrides for compact popup */
.quick-add .field-input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 5px 0 0 5px;
  border-right: none;
  font-size: 13px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-weight: 500;
  color: #1a1a2e;
  background: #fff;
  outline: none;
  transition: border-color 0.15s;
}

.quick-add .field-input:focus {
  border-color: #4361ee;
  box-shadow: none;
}

.quick-add .field-input::placeholder {
  color: #cbd5e1;
  font-weight: 400;
}

.quick-add .record-btn {
  padding: 0 8px;
  border: 1px solid #e2e8f0;
  border-radius: 0 5px 5px 0;
  background: #f8fafc;
  color: #94a3b8;
  font-size: 11px;
  font-weight: 400;
  gap: 3px;
}

.quick-add .record-btn:hover {
  background: #f1f5f9;
  color: #64748b;
}

.quick-add .field-input:focus + .record-btn {
  border-color: #4361ee;
}

.quick-add .record-btn .mdi {
  font-size: 12px;
}

.quick-add .record-btn .record-text {
  font-size: 11px;
}

/* SearchSelect overrides for compact popup */
.quick-add .ss-trigger {
  padding: 6px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 5px;
  font-size: 13px;
  color: #1a1a2e;
  background: #fff;
  transition: border-color 0.15s;
}

.quick-add .ss-trigger:hover {
  border-color: #cbd5e1;
}

.quick-add .ss-trigger:focus {
  border-color: #4361ee;
  box-shadow: none;
  outline: none;
}

.quick-add .ss-trigger-text.placeholder {
  color: #cbd5e1;
}

.quick-add .ss-search {
  padding: 6px 10px;
  border: 1px solid #4361ee;
  border-radius: 5px 5px 0 0;
  font-size: 13px;
  box-shadow: none;
}

.quick-add .ss-dropdown {
  max-height: 200px;
  border-radius: 0 0 5px 5px;
  box-shadow: 0 4px 12px rgba(0,0,0,0.08);
}

.quick-add .ss-group-label {
  padding: 4px 10px 3px;
  font-size: 10px;
}

.quick-add .ss-option {
  padding: 5px 10px 5px 16px;
  font-size: 12px;
}
</style>
