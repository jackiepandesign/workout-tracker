import { useEffect, useReducer, useRef, useState } from 'react'
import { clockLabel } from '../domain/labels'
import { isLongHold, MAX_SECONDS } from '../domain/workout'
import { beep } from './beep'
import { ignoreDoubleTap } from './doubleTap'
import Question from './Question'

const TICK_MS = 250
// Later than this, the phone was locked or the app in the background when the time was reached.
const BEEP_WITHIN_MS = 2000

/** Counts up while a timed set is held, sounds at the planned time and goes on. */
export default function HoldClock({
  label,
  since,
  planned,
  onCancel,
}: {
  label: string
  since: number
  /** In seconds. */
  planned: number
  onCancel: () => void
}) {
  const [asking, setAsking] = useState(false)
  const [, refresh] = useReducer((n: number) => n + 1, 0)

  // Always from the clock, never counted, so a locked phone or a reload cannot make it drift.
  const passed = Math.max(0, Date.now() - since)
  const isReached = passed >= planned * 1000

  useEffect(() => {
    const timer = setInterval(refresh, TICK_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const wasReached = useRef(isReached)
  useEffect(() => {
    if (!wasReached.current && isReached && Date.now() - since - planned * 1000 < BEEP_WITHIN_MS) beep()
    wasReached.current = isReached
  }, [isReached, since, planned])

  return (
    <div className="stepper stepper-hold">
      <span className="stepper-field">
        <span className="num hold-time" role="timer" aria-label={`Time held, ${label}`}>
          {clockLabel(Math.min(MAX_SECONDS, Math.floor(passed / 1000)))}
        </span>
        <span className={isReached ? 'stepper-caption hold-reached' : 'stepper-caption'} role="status">
          {isReached ? `${clockLabel(planned)} reached` : `of ${clockLabel(planned)}`}
        </span>
      </span>
      {asking ? (
        <Question
          text="Drop this time?"
          confirm="Yes, drop it"
          danger
          onConfirm={onCancel}
          onCancel={() => setAsking(false)}
        />
      ) : (
        <button
          type="button"
          className="btn"
          aria-label={`Cancel the clock, ${label}`}
          onClick={(event) => {
            ignoreDoubleTap(event)
            if (isLongHold(since, Date.now())) setAsking(true)
            else onCancel()
          }}
        >
          Cancel
        </button>
      )}
    </div>
  )
}
