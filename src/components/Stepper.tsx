import { useEffect, useRef, useState } from 'react'
import { parseAmount, step as stepBy } from '../domain/units'
import { useSaved } from './useSaved'

/** A number with − and + buttons that can also be typed. The label completes "Increase …". */
export default function Stepper({
  label,
  caption,
  value,
  step,
  whole = false,
  onChange,
}: {
  label: string
  /** Short text under the number, such as the unit. */
  caption: string
  value: number
  step: number
  /** Rejects typed fractions. */
  whole?: boolean
  /** Saves the value; false if that failed. */
  onChange: (value: number) => Promise<boolean>
}) {
  const [current, change] = useSaved(value, onChange)
  // What is being typed; undefined when nothing is.
  const [draft, setDraft] = useState<string>()

  /** The typed number, or the current one if nothing usable was typed. */
  function entered(): number {
    const typed = draft === undefined ? null : parseAmount(draft)
    return typed === null || (whole && !Number.isInteger(typed)) ? current : typed
  }

  function commit(next: number) {
    setDraft(undefined)
    if (next !== current) change(next)
  }

  // Leaving the screen, unlike leaving the field, reports no blur. So save what was typed on unmount too.
  const leave = useRef(() => {})
  useEffect(() => {
    leave.current = () => commit(entered())
  })
  useEffect(() => () => leave.current(), [])

  return (
    <div className="stepper">
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`Decrease ${label}`}
        onClick={() => commit(stepBy(entered(), -step))}
      >
        −
      </button>
      <span className="stepper-field">
        <input
          className="input num"
          type="text"
          inputMode={whole ? 'numeric' : 'decimal'}
          enterKeyHint="done"
          autoComplete="off"
          maxLength={6}
          aria-label={label[0].toUpperCase() + label.slice(1)}
          value={draft ?? String(current)}
          onChange={(e) => setDraft(e.target.value)}
          // Typing replaces the number instead of adding digits to it.
          onFocus={(e) => e.target.select()}
          onBlur={() => commit(entered())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        <span className="stepper-caption" aria-hidden="true">
          {caption}
        </span>
      </span>
      <button
        type="button"
        className="btn btn-icon"
        aria-label={`Increase ${label}`}
        onClick={() => commit(stepBy(entered(), step))}
      >
        +
      </button>
    </div>
  )
}
