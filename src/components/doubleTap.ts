/** The second tap of a double tap comes within this time. */
export const DOUBLE_TAP_MS = 500

// How far apart the two taps of a double tap can land, in CSS pixels.
const DOUBLE_TAP_REACH = 40

/**
 * For taps that open or close the picker: ignores a second tap in the same place, which would land on whatever
 * is there now.
 */
export function ignoreDoubleTap({ clientX, clientY }: { clientX: number; clientY: number }) {
  // A click from the keyboard has no place.
  if (clientX === 0 && clientY === 0) return
  const ignore = (event: MouseEvent) => {
    if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > DOUBLE_TAP_REACH) return
    event.preventDefault()
    event.stopPropagation()
  }
  // The mousedown too, which would focus a field and bring up the keyboard.
  const events = ['mousedown', 'click'] as const
  for (const name of events) window.addEventListener(name, ignore, true)
  setTimeout(() => {
    for (const name of events) window.removeEventListener(name, ignore, true)
  }, DOUBLE_TAP_MS)
}
