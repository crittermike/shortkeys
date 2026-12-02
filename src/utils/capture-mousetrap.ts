import Mousetrap from 'mousetrap'

/**
 * Mousetrap listens on `document` in the bubble phase, so pages that stop key
 * events on a focused element (e.g. Google Maps) swallow shortcuts first (#1063).
 * This instance listens on `window` in the capture phase, before page handlers.
 */
export function createCaptureMousetrap(target: Window = window): Mousetrap.MousetrapInstance {
  const captureTarget = {
    addEventListener: (type: string, listener: EventListener) => target.addEventListener(type, listener, true),
  }
  return new Mousetrap(captureTarget as unknown as Element)
}
