import { useEffect } from 'react'

// Less than this is a browser toolbar that comes and goes.
const SMALLEST_KEYBOARD = 100

/**
 * Tells the styles how much of the page the phone's keyboard covers, as --keyboard, because what is fixed at the
 * bottom of the page would be hidden behind it.
 */
export function useKeyboardInset() {
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return
    const root = document.documentElement
    let open = false

    function update() {
      const covered = Math.round(window.innerHeight - view!.height - view!.offsetTop)
      const wasOpen = open
      // Zooming in makes the visible part smaller too.
      open = view!.scale < 1.01 && window.innerHeight - view!.height > SMALLEST_KEYBOARD
      root.classList.toggle('keyboard-open', open)
      if (open) root.style.setProperty('--keyboard', `${Math.max(0, covered)}px`)
      else root.style.removeProperty('--keyboard')
      // The browser brought the field into view before the bar moved up over it.
      if (open && !wasOpen) document.activeElement?.scrollIntoView({ block: 'nearest' })
    }

    update()
    view.addEventListener('resize', update)
    view.addEventListener('scroll', update)
    return () => {
      view.removeEventListener('resize', update)
      view.removeEventListener('scroll', update)
      root.classList.remove('keyboard-open')
      root.style.removeProperty('--keyboard')
    }
  }, [])
}
