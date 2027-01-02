import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { clockLabel } from '../domain/labels'
import { parseAmount, parseSeconds, step as stepBy } from '../domain/units'
import { MAX_SECONDS, MIN_SECONDS } from '../domain/workout'
import { isStillFocused } from './saveTyping'
import { useOnLeave } from './useOnLeave'
import { useSaved } from './useSaved'

const clampTime = (seconds: number) => Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, seconds))

/** A number with − and + buttons that can also be typed. The label completes "Increase …". */
export default function Stepper({
  label,
  caption,
  value,
  step,
  whole = false,
  time = false,
  middle,
  onChange,
}: {
  label: string
  /** Short text under the number, such as the unit. */
  caption: string
  value: number
  step: number
  /** Rejects typed fractions. */
  whole?: boolean
  /** The value is a duration in seconds, shown as m:ss. */
  time?: boolean
  /** A button between − and +. */
  middle?: ReactNode
  /** Saves the value; false if that failed. */
  onChange: (value: number) => Promise<boolean>
}) {
  const [current, change] = useSaved(value, onChange)
  // What is being typed; undefined when nothing is.
  const [draft, setDraft] = useState<string>()
  // While typing a time, the caption shows how: phone keypads with digits have no colon.
  const [focused, setFocused] = useState(false)

  /** The typed number; undefined if nothing usable was typed. */
  function typedNumber(): number | undefined {
    if (draft === undefined) return undefined
    const typed = time ? parseSeconds(draft) : parseAmount(draft)
    if (typed === null || (whole && !Number.isInteger(typed)) || (time && clampTime(typed) !== typed)) return undefined
    return typed
  }

  const text = draft ?? (time ? clockLabel(current) : String(current))

  const entered = () => typedNumber() ?? current

  function commit(next: number) {
    setDraft(undefined)
    if (next !== current) change(next)
  }

  function stepTo(delta: number) {
    const next = stepBy(entered(), delta)
    commit(time ? clampTime(next) : next)
  }

  /** Saves on leaving the app, and leaves the text as it was typed, so that typing can go on. */
  function saveAndStay(input: HTMLInputElement) {
    const typed = typedNumber()
    if (typed !== undefined) {
      if (typed !== current) change(typed)
    } else if (draft !== undefined) {
      // Shows the old number at once and selects it, so that typing replaces it.
      flushSync(() => setDraft(undefined))
      input.select()
    }
  }

  useOnLeave(() => commit(entered()))

  return (
    <div className={middle ? 'stepper stepper-middle' : 'stepper'}>
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`Decrease ${label}`}
        onClick={() => stepTo(-step)}
      >
        −
      </button>
      <span className="stepper-field">
        <input
          className={text.length > 5 ? 'input num input-long' : 'input num'}
          type="text"
          // The numeric keypad has no separator for minutes and seconds; the decimal one has.
          inputMode={whole ? 'numeric' : 'decimal'}
          enterKeyHint="done"
          autoComplete="off"
          maxLength={6}
          aria-label={label[0].toUpperCase() + label.slice(1)}
          value={text}
          onChange={(e) => setDraft(e.target.value)}
          // Typing replaces the number instead of adding digits to it, except on return to a half-typed one.
          onFocus={(e) => {
            if (draft === undefined) e.target.select()
            setFocused(true)
          }}
          onBlur={(e) => {
            if (isStillFocused(e)) return saveAndStay(e.currentTarget)
            setFocused(false)
            commit(entered())
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <span className="stepper-caption" aria-hidden="true">
          {time && focused ? '90 or 1.30' : caption}
        </span>
      </span>
      {middle}
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`Increase ${label}`}
        onClick={() => stepTo(step)}
      >
        +
      </button>
    </div>
  )
}
