import { useEffect, useRef, useState } from 'react'
import { addSet, lastTime, removeExercise, removeSet } from '../data/store'
import { plural } from '../domain/labels'
import { convert } from '../domain/units'
import { countSets, summarizeSets } from '../domain/workout'
import type { SetEntry, Settings, StoredExercise, StoredSet, Unit } from '../types'
import { DOUBLE_TAP_MS, ignoreDoubleTap } from './doubleTap'
import SavedNoteField from './NoteField'
import Question from './Question'
import { saveTyping } from './saveTyping'
import Stepper from './Stepper'
import { useSaved } from './useSaved'

const WEIGHT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 }
const REPS_STEP = 1
const SECONDS_STEP = 5

/** What the rows need to change the workout. The functions return false when nothing was saved. */
export interface Actions {
  /** The key names what is changed, so that a failure is forgotten only when the same change succeeds. */
  save: (key: string, change: () => Promise<void>) => Promise<boolean>
  editSet: (setId: string, patch: Partial<SetEntry>) => Promise<boolean>
  /** Takes the id of the exercise within the workout, not its exerciseId. */
  editNote: (id: string, note: string) => Promise<boolean>
  toggleDone: (setId: string, done: boolean) => Promise<boolean>
  /** Like save, but ignores the second tap of a double tap, which can land on what moved into the gap. */
  remove: (key: string, change: () => Promise<void>) => void
}

/** One exercise of the active workout with its sets. */
export default function ExerciseCard({
  workoutId,
  exercise,
  label,
  timed,
  settings,
  actions,
  onSwap,
}: {
  workoutId: string
  exercise: StoredExercise
  label: string
  /** Its sets are durations. */
  timed: boolean
  settings: Settings
  actions: Actions
  onSwap: () => void
}) {
  const { id, exerciseId, lastEntry, note, sets } = exercise
  const { unit } = settings
  // Read once, not live: history cannot change during a workout, and searching it on every tap would be slow.
  const [previous, setPrevious] = useState<Awaited<ReturnType<typeof lastTime>>>()
  const [confirming, setConfirming] = useState(false)
  const { done } = countSets([exercise])

  useEffect(() => {
    lastTime(exerciseId, lastEntry).then(setPrevious)
  }, [exerciseId, lastEntry])

  const removeThis = () => removeExercise(workoutId, id)

  return (
    <section className="card exercise-card" aria-label={label}>
      <div>
        <h2 className="card-title">{label}</h2>
        {previous && previous.sets.length > 0 && (
          <p className="muted note">
            {previous.notes ? `last (${previous.notes})` : 'last'}: {summarizeSets(previous.sets, unit, timed)}
          </p>
        )}
      </div>
      <SavedNoteField exercise={label} note={note} onSave={(text) => actions.editNote(id, text)} />
      {sets.map((set, i) => (
        <SetRow
          key={set.id}
          number={i + 1}
          label={`${label} set ${i + 1}`}
          set={set}
          timed={timed}
          unit={unit}
          onChange={(patch) => actions.editSet(set.id, patch)}
          onToggle={(done) => actions.toggleDone(set.id, done)}
          onRemove={() => {
            saveTyping()
            actions.remove(`remove ${set.id}`, () => removeSet(workoutId, set.id))
          }}
        />
      ))}
      {confirming ? (
        <Question
          text={`Remove ${label} and its ${plural(done, 'done set', 'done sets')}?`}
          confirm="Yes, remove"
          cancel="Keep exercise"
          danger
          onConfirm={() => {
            setConfirming(false)
            actions.save(`remove ${id}`, removeThis)
          }}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <div className="actions">
          <button
            type="button"
            className="btn"
            aria-label={`Add set to ${label}`}
            onClick={() => {
              saveTyping()
              actions.save(`add set ${id}`, () => addSet(workoutId, id))
            }}
          >
            Add set
          </button>
          <button
            type="button"
            className="btn"
            aria-label={`Swap ${label}`}
            onClick={(event) => {
              ignoreDoubleTap(event)
              onSwap()
            }}
          >
            Swap
          </button>
          <button
            type="button"
            className="btn btn-danger"
            aria-label={`Remove ${label}`}
            onClick={() => (done > 0 ? setConfirming(true) : actions.remove(`remove ${id}`, removeThis))}
          >
            Remove
          </button>
        </div>
      )}
    </section>
  )
}

function SetRow({
  number,
  label,
  set,
  timed,
  unit,
  onChange,
  onToggle,
  onRemove,
}: {
  number: number
  label: string
  set: StoredSet
  timed: boolean
  unit: Unit
  onChange: (patch: Partial<SetEntry>) => Promise<boolean>
  onToggle: (done: boolean) => Promise<boolean>
  onRemove: () => void
}) {
  const [done, setDone] = useSaved(set.done, onToggle)
  const markedDoneAt = useRef(-Infinity)
  const [confirming, setConfirming] = useState(false)

  function tapDone() {
    const now = performance.now()
    // The second tap of a double tap must not undo the first.
    if (done && now - markedDoneAt.current <= DOUBLE_TAP_MS) return
    if (!done) markedDoneAt.current = now
    setConfirming(false)
    setDone(!done)
  }

  const row = (
    <div className={`set-row${done ? ' set-row-done' : ''}${timed ? ' set-row-timed' : ''}`} role="group" aria-label={label}>
      <div className="set-side">
        <span className="set-number" aria-hidden="true">
          {number}
        </span>
        <button
          type="button"
          className="btn btn-icon btn-ghost set-remove"
          aria-label={`Remove ${label}`}
          onClick={() => (done ? setConfirming(true) : onRemove())}
        >
          ×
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
      <button
        type="button"
        className={done ? 'btn btn-primary set-done' : 'btn set-done'}
        aria-label={`Done, ${label}`}
        aria-pressed={done}
        onClick={tapDone}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        Done
      </button>
    </div>
  )

  return (
    <>
      {row}
      {confirming && (
        <Question
          text={`Remove ${label}? It is done.`}
          confirm="Yes, remove"
          cancel="Keep set"
          danger
          onConfirm={() => {
            setConfirming(false)
            onRemove()
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
