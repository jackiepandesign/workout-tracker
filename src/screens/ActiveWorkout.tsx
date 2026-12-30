import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { unlockBeep } from '../components/beep'
import ExercisePicker from '../components/ExercisePicker'
import Stepper from '../components/Stepper'
import { db } from '../data/db'
import {
  activeWorkout,
  addExercise,
  addSet,
  deleteWorkout,
  finish,
  previousSets,
  readSettings,
  removeExercise,
  removeSet,
  setRest,
  updateSet,
} from '../data/store'
import { exerciseLabels } from '../domain/labels'
import { convert } from '../domain/units'
import { summarizeSets } from '../domain/workout'
import { navigate } from '../router'
import type { SetEntry, Settings, Unit, Workout, WorkoutExercise } from '../types'
import WorkoutHome from './WorkoutHome'

const WEIGHT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 }
const REPS_STEP = 1

type Save = (change: () => Promise<void>) => Promise<void>

/** Saves a number that is still being typed: leaving the field saves it, and not every tap leaves the field. */
function saveTyping() {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
}

function countSets(exercises: WorkoutExercise[]) {
  const sets = exercises.flatMap((e) => e.sets)
  const done = sets.filter((s) => s.done).length
  return { done, notDone: sets.length - done }
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

export default function ActiveWorkout() {
  const data = useLiveQuery(async () => ({
    workout: await activeWorkout(),
    settings: await readSettings(),
    names: new Map((await db.exercises.toArray()).map((e) => [e.id, e.name])),
  }))
  // Set while finishing or discarding, so that the home screen does not flash up before the next screen.
  const [leaving, setLeaving] = useState(false)

  if (!data) return null
  if (data.workout) {
    return (
      <Logger
        key={data.workout.id}
        workout={data.workout}
        settings={data.settings}
        names={data.names}
        onLeaving={setLeaving}
      />
    )
  }
  return leaving ? null : <WorkoutHome />
}

function Logger({
  workout,
  settings,
  names,
  onLeaving,
}: {
  workout: Workout
  settings: Settings
  names: Map<string, string>
  onLeaving: (leaving: boolean) => void
}) {
  const [picking, setPicking] = useState(false)
  const [asking, setAsking] = useState<'finish' | 'discard'>()
  const [error, setError] = useState('')
  const labels = exerciseLabels(
    workout.exercises.map((e) => e.exerciseId),
    names,
  )
  const { done, notDone } = countSets(workout.exercises)

  // Changes are saved one at a time in the order of the taps. Settles when the latest one is saved.
  const saved = useRef(Promise.resolve())

  const save: Save = (change) => {
    saved.current = saved.current.then(change).then(
      () => setError(''),
      (e) => {
        console.error(e)
        setError('The last change could not be saved. Try again.')
      },
    )
    return saved.current
  }

  function leave(path: string, change: () => Promise<unknown>) {
    return save(async () => {
      onLeaving(true)
      try {
        // False means there was nothing to finish; the workout is still here.
        if ((await change()) !== false) return navigate(path)
      } catch (e) {
        onLeaving(false)
        throw e
      }
      onLeaving(false)
    })
  }

  const finishNow = () => leave('/history', () => finish(workout.id))
  const discard = () => leave('/workout', () => deleteWorkout(workout.id))

  async function tapFinish() {
    saveTyping()
    // A set marked done just now may not be on screen yet, so count what is stored.
    await saved.current
    const latest = countSets((await activeWorkout())?.exercises ?? [])
    if (latest.done > 0 && latest.notDone === 0) finishNow()
    else setAsking('finish')
  }

  return (
    <>
      <h1 className="page-title">{workout.name}</h1>
      {error && (
        <p className="error save-error" role="alert">
          {error}
        </p>
      )}
      {workout.exercises.length === 0 && <p className="muted">Add your first exercise to start logging.</p>}
      {workout.exercises.map((exercise, i) => (
        <ExerciseCard
          // Labels are unique, and unlike the index they stay with an exercise when one above it is removed.
          key={`${exercise.exerciseId} ${labels[i]}`}
          workoutId={workout.id}
          exercise={exercise}
          index={i}
          label={labels[i]}
          settings={settings}
          save={save}
        />
      ))}
      <button type="button" className="btn btn-block" onClick={() => setPicking(true)}>
        Add exercise
      </button>

      {asking === undefined && (
        <>
          <button type="button" className="btn btn-primary btn-block" onClick={tapFinish}>
            Finish
          </button>
          <button type="button" className="btn btn-danger btn-block" onClick={() => setAsking('discard')}>
            Discard workout
          </button>
        </>
      )}
      {asking === 'finish' && done === 0 && (
        <Question
          text="No sets are done, so there is nothing to save."
          confirm="Discard workout"
          danger
          onConfirm={discard}
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asking === 'finish' && done > 0 && (
        <Question
          text={
            notDone > 0
              ? `${plural(notDone, 'set is', 'sets are')} not done and will be dropped.`
              : 'All sets are done.'
          }
          confirm="Finish workout"
          onConfirm={() => {
            saveTyping()
            return finishNow()
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asking === 'discard' && (
        <Question
          text="Discard this workout? None of its sets will be saved."
          confirm="Yes, discard"
          danger
          onConfirm={discard}
          onCancel={() => setAsking(undefined)}
        />
      )}

      {picking && (
        <ExercisePicker
          onPick={(exerciseId) => {
            setPicking(false)
            save(() => addExercise(workout.id, exerciseId))
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}

function ExerciseCard({
  workoutId,
  exercise,
  index,
  label,
  settings,
  save,
}: {
  workoutId: string
  exercise: WorkoutExercise
  index: number
  label: string
  settings: Settings
  save: Save
}) {
  const { exerciseId, sets } = exercise
  const { unit, restSeconds } = settings
  // Read once, not live: history cannot change during a workout, and searching it on every tap would be slow.
  const [previous, setPrevious] = useState<SetEntry[]>()
  const [confirming, setConfirming] = useState(false)
  const { done } = countSets([exercise])

  useEffect(() => {
    previousSets(exerciseId).then(setPrevious)
  }, [exerciseId])

  function toggleDone(setIndex: number, nowDone: boolean) {
    const restEndsAt = Date.now() + restSeconds * 1000
    saveTyping()
    if (nowDone) unlockBeep()
    save(async () => {
      await updateSet(workoutId, index, setIndex, { done: nowDone })
      if (nowDone) await setRest(workoutId, restEndsAt)
    })
  }

  function remove() {
    setConfirming(false)
    save(() => removeExercise(workoutId, index))
  }

  return (
    <section className="card exercise-card" aria-label={label}>
      <div>
        <h2 className="card-title">{label}</h2>
        {previous && previous.length > 0 && <p className="muted">last: {summarizeSets(previous, unit)}</p>}
      </div>
      {sets.map((set, i) => (
        <SetRow
          key={i}
          number={i + 1}
          label={`${label} set ${i + 1}`}
          set={set}
          unit={unit}
          onChange={(patch) => save(() => updateSet(workoutId, index, i, patch))}
          onToggle={() => toggleDone(i, !set.done)}
          onRemove={() => {
            saveTyping()
            save(() => removeSet(workoutId, index, i))
          }}
        />
      ))}
      {confirming ? (
        <Question
          text={`Remove ${label} and its ${plural(done, 'done set', 'done sets')}?`}
          confirm="Yes, remove"
          cancel="Keep exercise"
          danger
          onConfirm={remove}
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
              save(() => addSet(workoutId, index))
            }}
          >
            Add set
          </button>
          <button
            type="button"
            className="btn btn-danger"
            aria-label={`Remove ${label}`}
            onClick={() => (done > 0 ? setConfirming(true) : remove())}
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
  unit,
  onChange,
  onToggle,
  onRemove,
}: {
  number: number
  label: string
  set: SetEntry
  unit: Unit
  onChange: (patch: Partial<SetEntry>) => Promise<void>
  onToggle: () => void
  onRemove: () => void
}) {
  return (
    <div className={set.done ? 'set-row set-row-done' : 'set-row'} role="group" aria-label={label}>
      <div className="set-side">
        <span className="set-number" aria-hidden="true">
          {number}
        </span>
        <button type="button" className="btn btn-icon btn-ghost set-remove" aria-label={`Remove ${label}`} onClick={onRemove}>
          ×
        </button>
      </div>
      <div className="set-steppers">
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
      </div>
      <button
        type="button"
        className={set.done ? 'btn btn-primary set-done' : 'btn set-done'}
        aria-label={`Done, ${label}`}
        aria-pressed={set.done}
        onClick={onToggle}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        Done
      </button>
    </div>
  )
}

/** An in-page confirmation that takes the place of the button that asked for it. */
function Question({
  text,
  confirm,
  cancel = 'Keep going',
  danger = false,
  onConfirm,
  onCancel,
}: {
  text: string
  confirm: string
  cancel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="card" role="group" aria-label={text}>
      <p>{text}</p>
      <div className="actions">
        <button type="button" className="btn" autoFocus onClick={onCancel}>
          {cancel}
        </button>
        <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm}>
          {confirm}
        </button>
      </div>
    </div>
  )
}
