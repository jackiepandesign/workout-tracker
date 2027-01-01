/** The second tap of a double tap comes within this time. */
export const DOUBLE_TAP_MS = 500

// How far apart the two taps of a double tap can land, in CSS pixels.
const DOUBLE_TAP_REACH = 40

function ignoreTapsWhere(matches: (event: MouseEvent) => boolean, saving?: unknown) {
  const ignore = (event: MouseEvent) => {
    if (!matches(event)) return
    event.preventDefault()
    event.stopPropagation()
  }
  // The mousedown too, which would focus a field and bring up the keyboard.
  const events = ['mousedown', 'click'] as const
  for (const name of events) window.addEventListener(name, ignore, true)
  const stop = () =>
    setTimeout(() => {
      for (const name of events) window.removeEventListener(name, ignore, true)
    }, DOUBLE_TAP_MS)
  Promise.resolve(saving).then(stop, stop)
}

/** For when the screen moves on by itself: ignores every tap for a moment, as it was meant for what was there. */
export const ignoreTaps = () => ignoreTapsWhere(() => true)

/**
 * For taps that put something else under the finger, such as opening the picker: ignores a second tap in the same
 * place. If that takes saving first, pass its promise: taps are then ignored until a moment after it settles.
 */
export function ignoreDoubleTap({ clientX, clientY }: { clientX: number; clientY: number }, saving?: unknown) {
  // A click from the keyboard has no place.
  if (clientX === 0 && clientY === 0) return
  ignoreTapsWhere(
    (event) => Math.hypot(event.clientX - clientX, event.clientY - clientY) <= DOUBLE_TAP_REACH,
    saving,
  )
}
