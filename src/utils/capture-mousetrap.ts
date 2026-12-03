import Mousetrap from 'mousetrap'

/**
 * Mousetrap listens on `document` in the bubble phase, so pages that stop key
 * events on a focused element (e.g. Google Maps) swallow shortcuts first (#1063).
 * This instance listens on `window` in the capture phase, before page handlers.
 *
 * Mousetrap matches plain characters on keypress, which browsers don't fire when
 * a page cancels keydown. In that case the keydown is replayed as a keypress.
 * `skip` is checked at keydown time, before extension handlers like link hints run.
 */
export function createCaptureMousetrap(target: Window = window, skip: () => boolean = () => false): Mousetrap.MousetrapInstance {
  let latest: { pressed: boolean } | null = null
  const captureTarget = {
    addEventListener: (type: string, listener: (e: KeyboardEvent) => void) => {
      target.addEventListener(type, ((e: KeyboardEvent) => {
        if (type === 'keydown') latest = null
        if (type === 'keypress' && latest) latest.pressed = true
        const prevented = e.defaultPrevented
        listener(e)
        // Mousetrap cancelled it, so a binding already handled it.
        if (type !== 'keydown' || (e.defaultPrevented && !prevented) || skip()) return
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.isComposing) return
        const entry = { pressed: false }
        latest = entry
        setTimeout(() => {
          if (entry.pressed || !e.defaultPrevented) return
          listener({
            type: 'keypress', which: e.key.charCodeAt(0), target: e.target,
            shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: false, metaKey: false,
            preventDefault() {}, stopPropagation() {},
          } as unknown as KeyboardEvent)
        })
      }) as EventListener, true)
    },
  }
  return new Mousetrap(captureTarget as unknown as Element)
}
