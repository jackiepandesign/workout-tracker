import { useEffect, useReducer } from 'react'
import { workoutDuration } from '../domain/labels'
import type { Workout } from '../types'

const REFRESH_MS = 15_000

/** How long the workout has been going. Nothing when it is so long that it must have been left open. */
export default function Elapsed({ workout }: { workout: Workout }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const duration = workoutDuration({ ...workout, finishedAt: Date.now() })
  return duration ? <p className="log-elapsed muted">{duration}</p> : null
}
