import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { plural } from '../domain/labels'
import { MAX_TARGET_REPS } from '../domain/workout'
import { ignoreDoubleTap } from './doubleTap'

/** Where − and + start from auto. */
const FIRST_TARGET_REPS = 12

/** The rep target of one exercise; undefined is auto. */
export default function RepTarget({
  exercise,
  value,
  onChange,
}: {
  exercise: string
  value: number | undefined
  onChange: (reps: number | undefined) => void
}) {
  // Stays open once opened, so that clearing the field does not take it away.
  const [open, setOpen] = useState(value !== undefined)
  // What is being typed, and the target from before it, which stays if that is not a number of reps.
  const [typing, setTyping] = useState<{ text: string; before: number | undefined }>()
  // Nothing is said before the first change, and while typing the field speaks for itself.
  const [changed, setChanged] = useState(false)
  const control = useRef<HTMLDivElement>(null)

  if (!open) {
    return (
      <button
        type="button"
        className="btn rep-auto"
        aria-label={`Reps: auto, ${exercise}`}
        onClick={(event) => {
          // The second tap of a double tap would land on − or +.
          ignoreDoubleTap(event)
          flushSync(() => setOpen(true))
          // Not the field, which would bring up the phone's keyboard.
          control.current?.focus()
        }}
      >
        Reps: auto
      </button>
    )
  }

  function type(text: string) {
    const before = typing ? typing.before : value
    setTyping({ text, before })
    setChanged(true)
    const reps = /^\d+$/.test(text) ? Number(text) : 0
    if (text === '') onChange(undefined)
    else onChange(reps >= 1 && reps <= MAX_TARGET_REPS ? reps : before)
  }

  function step(by: -1 | 1) {
    setTyping(undefined)
    setChanged(true)
    onChange(value === undefined ? FIRST_TARGET_REPS : Math.min(MAX_TARGET_REPS, Math.max(1, value + by)))
  }

  return (
    <div ref={control} className="stepper rep-target" role="group" tabIndex={-1} aria-label={`Reps for ${exercise}`}>
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`Decrease reps for ${exercise}`}
        disabled={value !== undefined && value <= 1}
        onClick={() => step(-1)}
      >
        −
      </button>
      <span className="stepper-field">
        <input
          className="input num"
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          maxLength={3}
          placeholder="auto"
          aria-label={`Reps for ${exercise}`}
          value={typing?.text ?? value ?? ''}
          onChange={(e) => type(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => setTyping(undefined)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // Not the form's Enter, which would save the routine.
            e.preventDefault()
            e.currentTarget.blur()
          }}
        />
        <span className="stepper-caption" aria-hidden="true">
          reps
        </span>
      </span>
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`Increase reps for ${exercise}`}
        disabled={value !== undefined && value >= MAX_TARGET_REPS}
        onClick={() => step(1)}
      >
        +
      </button>
      <span className="visually-hidden" role="status">
        {changed && !typing && (value === undefined ? 'auto' : plural(value, 'rep', 'reps'))}
      </span>
    </div>
  )
}
