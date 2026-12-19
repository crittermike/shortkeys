import Mousetrap from 'mousetrap'
import { fetchConfig, normalizeShortcutKey, normalizeTriggerKey, shouldStopCallback } from '@/utils/content-logic'
import { ACTION_CATEGORIES } from '@/utils/actions-registry'
import { activateLinkHints, deactivateLinkHints, isLinkHintModeActive } from '@/utils/link-hints'
import type { KeySetting } from '@/utils/url-matching'
import { IS_FIREFOX } from '@/utils/firefox-consent'
import { createCaptureMousetrap } from '@/utils/capture-mousetrap'
import { formatKeyParts } from '@/utils/format-key'
import { getCheatSheetSections } from '@/utils/cheat-sheet'
import { shortcutHandlerId } from '@/utils/user-script-handler-id'

export default defineContentScript({
  matches: ['<all_urls>', 'file:///*'],
  // Bind before the page finishes loading so shortcuts work on slow pages (#1063).
  runAt: 'document_start',
  allFrames: false,

  main() {
    let keys: KeySetting[] = []
    const mousetrap = createCaptureMousetrap(window, isLinkHintModeActive)

    // Build action → label lookup for cheat sheet
    const actionLabels: Record<string, string> = {}
    for (const actions of Object.values(ACTION_CATEGORIES)) {
      for (const a of actions) actionLabels[a.value] = a.label
    }

    /** Check if the extension context is still valid (not orphaned after reload). */
    function isContextValid(): boolean {
      try {
        return !!chrome.runtime?.id
      } catch {
        return false
      }
    }

    function doAction(keySetting: KeySetting): void {
      const action = keySetting.action

      // Custom JS runs via event dispatch to MAIN world
      if (action === 'javascript' && !IS_FIREFOX) {
        document.dispatchEvent(new CustomEvent('shortkeys_js_run', { detail: shortcutHandlerId(keySetting.id) }))
        trackContentAction(keySetting)
        return
      }

      if (action === 'trigger' && keySetting.trigger) {
        mousetrap.trigger(normalizeTriggerKey(keySetting.trigger))
        trackContentAction(keySetting)
        return
      }

      // Content-script-only actions (need direct DOM access)
      if (action === 'showcheatsheet') {
        toggleCheatSheet()
        trackContentAction(keySetting)
        return
      }
      if (action === 'toggledarkmode') {
        toggleDarkMode()
        trackContentAction(keySetting)
        return
      }
      if (action === 'linkhints') {
        activateLinkHints(false)
        trackContentAction(keySetting)
        return
      }
      if (action === 'linkhintsnew') {
        activateLinkHints(true)
        trackContentAction(keySetting)
        return
      }
      if (action === 'editurl') {
        showEditUrlBar()
        trackContentAction(keySetting)
        return
      }

      const message: any = { ...keySetting }
      if (action === 'buttonnexttab') {
        if (keySetting.button) {
          document.querySelector<HTMLElement>(keySetting.button)?.click()
        }
        message.action = 'nexttab'
      }

      if (!isContextValid()) return
      // Usage tracking for these actions happens in background.ts when it receives the message
      browser.runtime.sendMessage(message).catch(() => {})
    }

    /** Send a tracking message to background for actions handled entirely in content script. */
    function trackContentAction(keySetting: KeySetting): void {
      if (!keySetting.id || !isContextValid()) return
      browser.runtime.sendMessage({ action: 'trackUsage', shortcutId: keySetting.id }).catch(() => {})
    }

    function activateKey(keySetting: KeySetting): void {
      const key = keySetting.key ? normalizeShortcutKey(keySetting.key) : ''
      if (!key) return
      mousetrap.bind(key, () => {
        // Orphaned after an extension update or reload: leave keys to the page.
        if (!isContextValid()) return
        doAction(keySetting)
        return false
      })
    }

    // Override stopCallback to respect per-shortcut input settings
    Mousetrap.prototype.stopCallback = function (
      e: KeyboardEvent,
      element: HTMLElement,
      combo: string,
      sequence?: string,
    ) {
      // When link hint mode is active, block all Mousetrap bindings so the
      // hint keystroke handler gets the events instead.
      if (isLinkHintModeActive()) return true
      // Capture-phase listening runs before the extension overlays' own key handlers.
      if (element.closest?.('#__shortkeys-editurl')) return true
      if (e.key === 'Escape' && document.getElementById('__shortkeys-cheatsheet')) return true
      return shouldStopCallback(element, combo, keys, sequence)
    }

    function toggleCheatSheet() {
      const existing = document.getElementById('__shortkeys-cheatsheet')
      if (existing) { existing.remove(); return }

      const overlay = document.createElement('div')
      overlay.id = '__shortkeys-cheatsheet'
      Object.assign(overlay.style, {
        position: 'fixed', inset: '0', zIndex: '2147483647',
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      })
      overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove() })

      const panel = document.createElement('div')
      Object.assign(panel.style, {
        background: '#1e293b', color: '#e2e8f0', borderRadius: '16px',
        padding: '24px 32px', maxWidth: '600px', width: '90vw',
        maxHeight: '70vh', overflowY: 'auto',
        boxShadow: '0 25px 50px rgba(0,0,0,0.4)',
      })

      const title = document.createElement('div')
      Object.assign(title.style, {
        fontSize: '16px', fontWeight: '700', marginBottom: '16px',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        color: '#f1f5f9',
      })
      title.innerHTML = '<span>⌨️ Shortkeys — Active Shortcuts</span><span style="color:#64748b;font-size:12px;font-weight:400">Press Esc or click outside to close</span>'
      panel.appendChild(title)

      const grid = document.createElement('div')
      Object.assign(grid.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' })

      const sections = getCheatSheetSections(keys)
      if (sections.length === 0) {
        grid.style.gridTemplateColumns = '1fr'
        const empty = document.createElement('div')
        Object.assign(empty.style, { padding: '16px', textAlign: 'center', color: '#94a3b8' })
        empty.textContent = 'No active shortcuts on this page'
        grid.appendChild(empty)
      }
      sections.forEach((section, sectionIndex) => {
        if (section.name) {
          const heading = document.createElement('div')
          heading.setAttribute('role', 'heading')
          heading.setAttribute('aria-level', '2')
          Object.assign(heading.style, {
            gridColumn: '1 / -1', fontSize: '11px', fontWeight: '600', color: '#94a3b8',
            textTransform: 'uppercase', letterSpacing: '0.05em',
            margin: sectionIndex === 0 ? '0 0 2px' : '10px 0 2px',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          })
          heading.textContent = section.name
          grid.appendChild(heading)
        }
        for (const k of section.keys) {
          const row = document.createElement('div')
          Object.assign(row.style, {
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '8px 12px', background: '#334155', borderRadius: '8px', gap: '12px',
          })
          const label = document.createElement('span')
          Object.assign(label.style, { fontSize: '13px', color: '#cbd5e1', flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })
          label.textContent = k.label || actionLabels[k.action] || k.action
          const kbd = document.createElement('span')
          Object.assign(kbd.style, { flexShrink: '0' })
          formatKeyParts(k.key).forEach((step, si) => {
            if (si > 0) {
              const sep = document.createElement('span')
              Object.assign(sep.style, { fontSize: '11px', color: '#94a3b8', marginLeft: '5px', marginRight: '2px' })
              sep.textContent = 'then'
              kbd.appendChild(sep)
            }
            for (const p of step) {
              const chip = document.createElement('span')
              chip.style.cssText = 'display:inline-block;padding:2px 7px;background:#475569;border-radius:5px;font-size:11px;font-family:SF Mono,Menlo,monospace;color:#f1f5f9;margin-left:3px;text-transform:capitalize'
              chip.textContent = p
              kbd.appendChild(chip)
            }
          })
          row.appendChild(label)
          row.appendChild(kbd)
          grid.appendChild(row)
        }
      })
      panel.appendChild(grid)
      overlay.appendChild(panel)
      const parent = document.body ?? document.documentElement
      parent.appendChild(overlay)

      // Close on Escape
      const closeOnEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', closeOnEsc) }
      }
      document.addEventListener('keydown', closeOnEsc)
    }

    function toggleDarkMode() {
      const STYLE_ID = '__shortkeys-darkmode'
      const existing = document.getElementById(STYLE_ID)
      if (existing) { existing.remove(); return }

      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = `
        html { filter: invert(1) hue-rotate(180deg) !important; }
        img, video, picture, canvas, svg, [style*="background-image"] {
          filter: invert(1) hue-rotate(180deg) !important;
        }
      `
      document.documentElement.appendChild(style)
    }

    function showEditUrlBar() {
      const existing = document.getElementById('__shortkeys-editurl')
      if (existing) { existing.remove(); return }

      const overlay = document.createElement('div')
      overlay.id = '__shortkeys-editurl'
      Object.assign(overlay.style, {
        position: 'fixed', top: '0', left: '0', right: '0', zIndex: '2147483647',
        display: 'flex', justifyContent: 'center', padding: '12px',
        background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      })

      const field = document.createElement('div')
      Object.assign(field.style, { width: '100%', maxWidth: '700px' })

      const input = document.createElement('input')
      input.type = 'text'
      input.value = window.location.href
      input.setAttribute('aria-label', 'Edit URL')
      Object.assign(input.style, {
        width: '100%', boxSizing: 'border-box', padding: '10px 16px',
        fontSize: '14px', fontFamily: 'SF Mono, Menlo, Consolas, monospace',
        border: '2px solid #4361ee', borderRadius: '10px', outline: 'none',
        background: '#1e293b', color: '#f1f5f9',
        boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
      })

      const error = document.createElement('div')
      error.id = '__shortkeys-editurl-error'
      error.setAttribute('role', 'alert')
      error.textContent = 'Enter an http or https URL'
      Object.assign(error.style, {
        display: 'none', marginTop: '6px', padding: '4px 10px', width: 'fit-content',
        fontSize: '13px', color: '#fff', background: '#dc2626', borderRadius: '6px',
      })

      const setInvalid = (invalid: boolean) => {
        input.style.borderColor = invalid ? '#ef4444' : '#4361ee'
        error.style.display = invalid ? 'block' : 'none'
        if (invalid) {
          input.setAttribute('aria-invalid', 'true')
          input.setAttribute('aria-describedby', error.id)
        } else {
          input.removeAttribute('aria-invalid')
          input.removeAttribute('aria-describedby')
        }
      }

      const isNavigableUrl = (url: string) => {
        try {
          const parsed = new URL(url)
          // Chromium percent-encodes spaces in hosts (`https://hello world`) instead of throwing
          return ['http:', 'https:'].includes(parsed.protocol) && !parsed.hostname.includes('%')
        } catch {
          return false
        }
      }

      input.addEventListener('input', () => setInvalid(false))

      input.addEventListener('keydown', (e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          let url = input.value.trim()
          if (url && !url.match(/^[a-zA-Z]+:\/\//)) {
            url = 'https://' + url
          }
          if (!isNavigableUrl(url)) {
            setInvalid(true)
            return
          }
          window.location.href = url
          overlay.remove()
        } else if (e.key === 'Escape') {
          overlay.remove()
        }
      })

      // Keep page handlers from seeing keys while editing
      input.addEventListener('keyup', (e) => e.stopPropagation())
      input.addEventListener('keypress', (e) => e.stopPropagation())

      overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove() })
      field.appendChild(input)
      field.appendChild(error)
      overlay.appendChild(field)
      const parent = document.body ?? document.documentElement
      parent.appendChild(overlay)

      // Select all text and focus
      requestAnimationFrame(() => { input.focus(); input.select() })
    }

    function bindAllKeys() {
      mousetrap.reset()
      keys.forEach(activateKey)
    }

    // Fetch keys from background and activate them
    function loadKeys() {
      if (!isContextValid()) return
      browser.runtime.sendMessage({ action: 'getKeys', url: document.URL }).then((response) => {
        if (response) {
          keys = response
          bindAllKeys()
        }
      }).catch(() => {})
    }

    // Listen for live reload and forwarded content-script actions
    browser.runtime.onMessage.addListener((message) => {
      if (message.action === 'refreshKeys') {
        loadKeys()
      } else if (message.action === 'showcheatsheet') {
        toggleCheatSheet()
      } else if (message.action === 'toggledarkmode') {
        toggleDarkMode()
      } else if (message.action === 'linkhints') {
        activateLinkHints(false)
      } else if (message.action === 'linkhintsnew') {
        activateLinkHints(true)
      } else if (message.action === 'editurl') {
        showEditUrlBar()
      } else if (message.action === 'trigger' && message.trigger) {
        mousetrap.trigger(normalizeTriggerKey(message.trigger))
      } else if (message.action === 'javascript') {
        document.dispatchEvent(new CustomEvent('shortkeys_js_run', { detail: shortcutHandlerId(message.id) }))
      }
    })

    loadKeys()
  },
})
