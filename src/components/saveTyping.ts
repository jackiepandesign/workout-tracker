import { useEffect, type FocusEvent as ReactFocusEvent } from 'react'

/**
 * Saves what is still being typed: leaving the field saves it, and not every tap leaves the field. With stay, the
 * field is told that it was left but keeps the focus, as when the browser itself loses it.
 */
export function saveTyping({ stay = false } = {}) {
  const field = document.activeElement
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return
  if (stay) field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  else field.blur()
}

/** In a blur handler: true if the app was left and not the field, so that typing can go on in it later. */
export const isStillFocused = (event: ReactFocusEvent) => document.activeElement === event.currentTarget

/** Saves what is being typed when the app goes to the background or is closed, which reports no blur. */
export function useSaveTypingOnHide() {
  useEffect(() => {
    const save = () => saveTyping({ stay: true })
    const saveIfHidden = () => {
      if (document.visibilityState === 'hidden') save()
    }
    document.addEventListener('visibilitychange', saveIfHidden)
    window.addEventListener('pagehide', save)
    return () => {
      document.removeEventListener('visibilitychange', saveIfHidden)
      window.removeEventListener('pagehide', save)
    }
  }, [])
}
