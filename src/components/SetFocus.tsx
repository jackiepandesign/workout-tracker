import { useState } from 'react'
import { setLabel, timeOfSet } from '../domain/labels'
import { convert, SECONDS_STEP, WEIGHT_STEP } from '../domain/units'
import type { SetEntry, StoredSet, Unit } from '../types'
import { ignoreDoubleTap } from './doubleTap'
import Question from './Question'
import Stepper from './Stepper'

const REPS_STEP = 1

const Check = () => (
  <svg className="set-check" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)

/**
 * An exercise's sets: the open one large, with its controls, and the others one line each. Without onUndo they are
 * those of a past workout, where every set is done and removing one is not saved yet.
 */
export default function SetFocus({
  label,
  sets,
  openId,
  timed,
  unit,
  onOpen,
  onChange,
  onUndo,
  onRemove,
}: {
  /** The exercise's label. */
  label: string
  sets: StoredSet[]
  openId?: string
  timed: boolean
  /** To show and enter weights in. Missing means the unit of each set. */
  unit?: Unit
  onOpen: (set: StoredSet) => void
  /** Saves the change; false if that failed. */
  onChange: (setId: string, patch: Partial<SetEntry>) => Promise<boolean>
  onUndo?: (setId: string) => void
  /** Settles when it is saved. */
  onRemove: (setId: string) => Promise<unknown> | void
}) {
  const valueOf = (set: StoredSet) =>
    timed ? timeOfSet(set) : setLabel(convert(set.weight, set.unit, unit ?? set.unit), set.reps, unit ?? set.unit)

  return (
    <ol className="sets">
      {sets.map((set, i) => (
        <li key={set.id} className="set">
          {set.id === openId ? (
            <OpenSet
              number={i + 1}
              label={`${label} set ${i + 1}`}
              set={set}
              timed={timed}
              unit={unit ?? set.unit}
              onChange={(patch) => onChange(set.id, patch)}
              onUndo={onUndo && (() => onUndo(set.id))}
              onRemove={() => onRemove(set.id)}
            />
          ) : (
            <button
              type="button"
              className={set.done ? 'set-line set-line-done' : 'set-line'}
              aria-label={`Set ${i + 1}${set.done && onUndo ? ', done' : ''}: ${valueOf(set)}`}
              onClick={(event) => {
                ignoreDoubleTap(event)
                onOpen(set)
              }}
            >
              <span className="set-number">{i + 1}</span>
              <span className="set-value">{valueOf(set)}</span>
              {set.done && onUndo && <Check />}
            </button>
          )}
        </li>
      ))}
    </ol>
  )
}

function OpenSet({
  number,
  label,
  set,
  timed,
  unit,
  onChange,
  onUndo,
  onRemove,
}: {
  number: number
  label: string
  set: StoredSet
  timed: boolean
  unit: Unit
  onChange: (patch: Partial<SetEntry>) => Promise<boolean>
  onUndo?: () => void
  onRemove: () => Promise<unknown> | void
}) {
  const [confirming, setConfirming] = useState(false)

  return (
    <>
      <div className="set-open" role="group" tabIndex={-1} aria-label={label}>
        <div className="set-head">
          <p className="set-title">
            Set {number}
            {set.done && onUndo && (
              <span className="set-title-done">
                <Check /> Done
              </span>
            )}
          </p>
          {set.done && onUndo && (
            <button
              type="button"
              className="btn btn-ghost"
              aria-label={`Undo ${label}`}
              onClick={(event) => {
                ignoreDoubleTap(event)
                setConfirming(false)
                onUndo()
              }}
            >
              Undo
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost set-remove"
            aria-label={`Remove ${label}`}
            onClick={(event) => (set.done && onUndo ? setConfirming(true) : ignoreDoubleTap(event, onRemove()))}
          >
            Remove
          </button>
        </div>
        <div className="set-steppers">
          {timed ? (
            <Stepper
              label={`time, ${label}`}
              caption="min:sec"
              value={set.seconds ?? 0}
              step={SECONDS_STEP}
              time
              onChange={(seconds) => onChange({ seconds })}
            />
          ) : (
            <>
              <Stepper
                label={`weight, ${label}`}
                caption={unit}
                value={convert(set.weight, set.unit, unit)}
                step={WEIGHT_STEP[unit]}
                onChange={(weight) => onChange({ weight, unit })}
              />
              <Stepper
                label={`reps, ${label}`}
                caption="reps"
                value={set.reps}
                step={REPS_STEP}
                whole
                onChange={(reps) => onChange({ reps })}
              />
            </>
          )}
        </div>
      </div>
      {confirming && (
        <Question
          text={`Remove ${label}? It is done.`}
          confirm="Yes, remove"
          cancel="Keep set"
          danger
          onConfirm={() => {
            setConfirming(false)
            return onRemove()
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
