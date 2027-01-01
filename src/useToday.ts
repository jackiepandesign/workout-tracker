import { useEffect, useState } from 'react'
import { midnight } from './domain/coach'

/** Local midnight of today. Changes at midnight, and on return to the app after days in the background. */
export function useToday(): number {
  const [today, setToday] = useState(() => midnight(Date.now()))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function refresh() {
      clearTimeout(timer)
      const now = Date.now()
      setToday(midnight(now))
      timer = setTimeout(refresh, midnight(now, 1) - now)
    }
    refresh()
    // The phone stops timers in the background.
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return today
}
