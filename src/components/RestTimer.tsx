import { useEffect, useReducer, useRef } from 'react'
import { beep } from './beep'
import { useSaved } from './useSaved'

const TICK_MS = 250
const ADJUST_MS = 15_000
// Later than this, the phone was locked or the app in the background when the rest ended.
const BEEP_WITHIN_MS = 2000

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Counts down to endsAt. Calls onChange, which returns false on failure, with a new end or with nothing to stop. */
export default function RestTimer({
  endsAt,
  onChange,
}: {
  endsAt: number
  onChange: (endsAt?: number) => Promise<boolean>
}) {
  const [end, change] = useSaved<number | undefined>(endsAt, onChange)
  const [, refresh] = useReducer((n: number) => n + 1, 0)

  // Always from the clock, never counted, so a locked phone or a reload cannot make it drift.
  const secondsLeft = end === undefined ? 0 : Math.max(0, Math.ceil((end - Date.now()) / 1000))
  const running = secondsLeft > 0

  useEffect(() => {
    if (!running) return
    const timer = setInterval(refresh, TICK_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [running])

  const wasRunning = useRef(false)
  useEffect(() => {
    if (wasRunning.current && !running && end !== undefined && Date.now() - end < BEEP_WITHIN_MS) beep()
    wasRunning.current = running
  }, [running, end])

  if (end === undefined) return null
  return (
    <section className="rest-timer" aria-label="Rest timer">
      <div className="rest-timer-row">
        {running && (
          <span className="num" role="timer" aria-label="Rest left">
            {clock(secondsLeft)}
          </span>
        )}
        {/* Always present, so that screen readers announce the text when it appears. */}
        <span className="rest-over" role="status">
          {!running && 'Rest over'}
        </span>
        {running ? (
          <>
            <button
              type="button"
              className="btn"
              aria-label="15 seconds less rest"
              onClick={() => change(Math.max(Date.now(), end - ADJUST_MS))}
            >
              −15 s
            </button>
            <button
              type="button"
              className="btn"
              aria-label="15 seconds more rest"
              onClick={() => change(end + ADJUST_MS)}
            >
              +15 s
            </button>
            <button type="button" className="btn" aria-label="Skip rest" onClick={() => change(undefined)}>
              Skip
            </button>
          </>
        ) : (
          <button type="button" className="btn" aria-label="Dismiss rest timer" onClick={() => change(undefined)}>
            Dismiss
          </button>
        )}
      </div>
    </section>
  )
}
