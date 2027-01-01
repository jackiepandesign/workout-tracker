import { useEffect, useReducer, useRef } from 'react'
import { clockLabel } from '../domain/labels'
import { beep, unlockBeep } from './beep'
import { useSaved } from './useSaved'

const TICK_MS = 250
const ADJUST_MS = 15_000
// Later than this, the phone was locked or the app in the background when the rest ended.
const BEEP_WITHIN_MS = 2000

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
  // The whole rest is the most that was ever left of it.
  const whole = useRef(1)
  whole.current = running ? Math.max(whole.current, secondsLeft) : 1

  useEffect(() => {
    if (!running) return
    const timer = setInterval(refresh, TICK_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [running])

  /** After a reload, this may be the first tap that can allow the beep. */
  function adjust(next?: number) {
    unlockBeep()
    change(next)
  }

  const wasRunning = useRef(false)
  useEffect(() => {
    if (wasRunning.current && !running && end !== undefined && Date.now() - end < BEEP_WITHIN_MS) beep()
    wasRunning.current = running
  }, [running, end])

  if (end === undefined) return null
  return (
    <section className="rest-timer" aria-label="Rest timer">
      {running && (
        <span
          className="rest-left"
          aria-hidden="true"
          style={{ transform: `scaleX(${Math.max(0, (end! - Date.now()) / 1000 / whole.current)})` }}
        />
      )}
      <div className="rest-timer-row">
        {running && (
          <span className="num" role="timer" aria-label="Rest left">
            {clockLabel(secondsLeft)}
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
              onClick={() => adjust(Math.max(Date.now(), end - ADJUST_MS))}
            >
              −15 s
            </button>
            <button
              type="button"
              className="btn"
              aria-label="15 seconds more rest"
              onClick={() => adjust(end + ADJUST_MS)}
            >
              +15 s
            </button>
            <button type="button" className="btn" aria-label="Skip rest" onClick={() => adjust()}>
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
