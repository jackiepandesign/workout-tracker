import { useState } from 'react'
import { setLabel, timeOfSet } from '../domain/labels'
import { convert, SECONDS_STEP, WEIGHT_STEP } from '../domain/units'
import { isLongHold } from '../domain/workout'
import type { SetEntry, StoredSet, Unit } from '../types'
import { ignoreDoubleTap } from './doubleTap'
import HoldClock from './HoldClock'
import Question from './Question'
import Stepper from './Stepper'

const REPS_STEP = 1

/** The clock for timed sets. */
export interface Holding {
  /** The set being held, and since when. */
  current?: { id: string; since: number }
  start: (setId: string) => void
  cancel: () => void
}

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
  holding,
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
  /** Missing for a past workout, where there is nothing to time. */
  holding?: Holding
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
              holding={holding}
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
  holding,
  onChange,
  onUndo,
  onRemove,
}: {
  number: number
  label: string
  set: StoredSet
  timed: boolean
  unit: Unit
  holding?: Holding
  onChange: (patch: Partial<SetEntry>) => Promise<boolean>
  onUndo?: () => void
  onRemove: () => Promise<unknown> | void
}) {
  const [confirming, setConfirming] = useState(false)
  const since = holding?.current?.id === set.id ? holding.current.since : undefined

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
            onClick={(event) => {
              const isLoss = (set.done && onUndo) || (since !== undefined && isLongHold(since, Date.now()))
              if (isLoss) setConfirming(true)
              else ignoreDoubleTap(event, onRemove())
            }}
          >
            Remove
          </button>
        </div>
        <div className="set-steppers">
          {timed && holding && since !== undefined ? (
            <HoldClock
              label={label}
              since={since}
              planned={set.seconds ?? 0}
              onCancel={holding.cancel}
            />
          ) : timed ? (
            <Stepper
              label={`time, ${label}`}
              caption="min:sec"
              value={set.seconds ?? 0}
              step={SECONDS_STEP}
              time
              middle={
                holding &&
                !set.done && (
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Start the clock, ${label}`}
                    onClick={(event) => {
                      ignoreDoubleTap(event)
                      holding.start(set.id)
                    }}
                  >
                    Start
                  </button>
                )
              }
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
          text={`Remove ${label}? ${set.done ? 'It is done.' : 'Its clock is running.'}`}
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
