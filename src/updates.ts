import { useEffect, useSyncExternalStore } from 'react'
import { saveTyping } from './components/saveTyping'
import { allSaved } from './components/useSaved'

const ACTIVATE_WITHIN_MS = 3000

// A new version is installed and waits for a reload, and the user has not dismissed it.
let offered = false
// How many forms hold text that a reload would lose.
let unsavedForms = 0
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

function offer(value: boolean) {
  offered = value
  notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useUpdateOffered = () => useSyncExternalStore(subscribe, () => offered && unsavedForms === 0)

/** Offers no update while active, because a reload would lose what is in the form. */
export function useHoldUpdate(active: boolean) {
  useEffect(() => {
    if (!active) return
    unsavedForms++
    notify()
    return () => {
      unsavedForms--
      notify()
    }
  }, [active])
}

export const dismissUpdate = () => offer(false)

/**
 * Makes the app work offline and looks for new versions, at launch and on every return to the app, because an
 * app on the home screen can stay open for days.
 *
 * Not the plugin's own client: that one never reloads if the app has been open since its first visit, and it
 * reloads by itself when another window takes the update.
 */
export async function watchForUpdates() {
  // Missing when the app is opened over plain http.
  if (!('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.register('./sw.js')

    const watch = (worker: ServiceWorker | null) => {
      const check = () => {
        // With none active, this is the first visit and not an update.
        if (worker?.state === 'installed' && registration.active) offer(true)
      }
      worker?.addEventListener('statechange', check)
      check()
    }
    watch(registration.waiting)
    watch(registration.installing)
    registration.addEventListener('updatefound', () => watch(registration.installing))

    document.addEventListener('visibilitychange', () => {
      // Fails without a connection. The next return to the app tries again.
      if (document.visibilityState === 'visible') registration.update().catch(() => {})
    })
  } catch (e) {
    // The app still works, but only with a connection.
    console.error(e)
  }
}

/** Saves what is being typed, then switches to the new version. Stays if saving failed; the screen says so. */
export async function reloadToUpdate() {
  saveTyping()
  if (!(await allSaved())) return
  const registration = await navigator.serviceWorker.getRegistration()
  // None is waiting if another window has already switched.
  if (registration?.waiting) await activate(registration.waiting)
  window.location.reload()
}

function activate(worker: ServiceWorker) {
  return new Promise<void>((done) => {
    worker.addEventListener('statechange', () => done())
    // Reloads in any case, so that the button never seems dead.
    setTimeout(done, ACTIVATE_WITHIN_MS)
    worker.postMessage({ type: 'SKIP_WAITING' })
  })
}
