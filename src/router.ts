import { useEffect, useRef, useSyncExternalStore } from 'react'

/** The screen that must not be left without asking, if any. */
let held: { hash: string; ask: (leave: () => void) => void } | undefined

function subscribe(onChange: () => void) {
  const changed = () => {
    if (!held || window.location.hash === held.hash) return onChange()
    // The browser's Back has already left. Going there again as a new step holds the screen, and one step back
    // then leads to where the user wanted to go. All before React reads the new address.
    const mine = held
    window.history.pushState(null, '', mine.hash)
    mine.ask(() => {
      // A double tap must not go back twice.
      if (held !== mine) return
      held = undefined
      window.history.back()
    })
  }
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}

/** The hash split on "/": "#/history/abc" is ['history', 'abc']. */
export function useRoute(): string[] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const parts = hash.replace(/^#/, '').split('/').filter(Boolean)
  return parts.length ? parts : ['workout']
}

/** Takes a path such as "/history/abc". Never held back by useAskBeforeLeaving. */
export function navigate(path: string): void {
  held = undefined
  window.location.hash = path
}

/**
 * While active, a link or the browser's Back leaves the screen only when the function given to ask is called. Closing
 * the app is not held back.
 */
export function useAskBeforeLeaving(active: boolean, ask: (leave: () => void) => void) {
  const latest = useRef(ask)
  useEffect(() => {
    latest.current = ask
  })
  useEffect(() => {
    if (!active) return
    const mine = { hash: window.location.hash, ask: (leave: () => void) => latest.current(leave) }
    held = mine
    // Before the link is followed, so that a link adds no steps for Back to go through.
    const holdLink = (event: MouseEvent) => {
      const hash = event.target instanceof Element && event.target.closest('a')?.hash
      if (held !== mine || !hash || hash === mine.hash) return
      event.preventDefault()
      mine.ask(() => navigate(hash))
    }
    document.addEventListener('click', holdLink)
    return () => {
      document.removeEventListener('click', holdLink)
      if (held === mine) held = undefined
    }
  }, [active])
}
