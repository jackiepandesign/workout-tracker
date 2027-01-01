import { useEffect } from 'react'

export const canKeepAwake = () => 'wakeLock' in navigator

/** Keeps the screen on while enabled. If the phone refuses or cannot, the screen just turns off as usual. */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !canKeepAwake()) return
    let ended = false
    let lock: WakeLockSentinel | undefined

    async function request() {
      // The browser releases it whenever the app is hidden.
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return
      try {
        const granted = await navigator.wakeLock.request('screen')
        if (ended || (lock && !lock.released)) await granted.release()
        else lock = granted
      } catch {
        // Refused, for example to save battery. The next return to the app tries again.
      }
    }

    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      ended = true
      document.removeEventListener('visibilitychange', request)
      lock?.release().catch(() => {})
    }
  }, [enabled])
}
