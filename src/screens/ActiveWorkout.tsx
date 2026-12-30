import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { unlockBeep } from '../components/beep'
import ExercisePicker from '../components/ExercisePicker'
import SaveError from '../components/SaveError'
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
import { useSaved } from '../components/useSaved'
import { exerciseLabels } from '../domain/labels'
import { convert } from '../domain/units'
import { summarizeSets } from '../domain/workout'
import { navigate } from '../router'
import type { SetEntry, Settings, StoredExercise, StoredSet, StoredWorkout, Unit, WorkoutExercise } from '../types'
import WorkoutHome from './WorkoutHome'

const WEIGHT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 }
const REPS_STEP = 1

// The second tap of a double tap comes within this time.
const DOUBLE_TAP_MS = 500

/** What the rows need to change the workout. The functions return false when nothing was saved. */
interface Actions {
  /** The key names what is changed, so that a failure is forgotten only when the same change succeeds. */
  save: (key: string, change: () => Promise<void>) => Promise<boolean>
  editSet: (setId: string, patch: Partial<SetEntry>) => Promise<boolean>
  toggleDone: (setId: string, done: boolean) => Promise<boolean>
  /** Like save, but ignores the second tap of a double tap, which can land on what moved into the gap. */
  remove: (key: string, change: () => Promise<void>) => void
}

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
  workout: StoredWorkout
  settings: Settings
  names: Map<string, string>
  onLeaving: (leaving: boolean) => void
}) {
  const [picking, setPicking] = useState(false)
  const [asking, setAsking] = useState<'finish' | 'discard'>()
  const [failed, setFailed] = useState<string[]>([])
  const labels = exerciseLabels(
    workout.exercises.map((e) => e.exerciseId),
    names,
  )
  const { done, notDone } = countSets(workout.exercises)

  // Changes are saved one at a time in the order of the taps. Settles when the latest one is saved.
  const saved = useRef(Promise.resolve(true))
  // Failed changes of a weight or reps that no Done or Finish has been held back for yet.
  const failedEdits = useRef(new Set<string>())
  const lastRemoval = useRef(-Infinity)

  const save: Actions['save'] = (key, change) => {
    saved.current = saved.current.then(change).then(
      () => {
        setFailed((keys) => keys.filter((k) => k !== key))
        return true
      },
      (e) => {
        console.error(e)
        setFailed((keys) => [...keys.filter((k) => k !== key), key])
        return false
      },
    )
    return saved.current
  }

  const editSet: Actions['editSet'] = (setId, patch) => {
    const key = `${setId} ${Object.keys(patch)}`
    return save(key, async () => {
      failedEdits.current.add(key)
      await updateSet(workout.id, setId, patch)
      failedEdits.current.delete(key)
    })
  }

  /**
   * True if an edit has failed, of one set or of any. Asking clears it: the action is held back once, and with
   * the message and the old number on screen the user can go on by tapping again.
   */
  function takeFailedEdit(setId = ''): boolean {
    const keys = [...failedEdits.current].filter((key) => key.startsWith(setId))
    for (const key of keys) failedEdits.current.delete(key)
    return keys.length > 0
  }

  const toggleDone: Actions['toggleDone'] = async (setId, nowDone) => {
    const restEndsAt = Date.now() + settings.restSeconds * 1000
    saveTyping()
    if (nowDone) unlockBeep()
    let heldBack = false
    const ok = await save(`${setId} done`, async () => {
      heldBack = nowDone && takeFailedEdit(setId)
      if (heldBack) return
      await updateSet(workout.id, setId, { done: nowDone })
      if (nowDone) await setRest(workout.id, restEndsAt)
    })
    return ok && !heldBack
  }

  const remove: Actions['remove'] = (key, change) => {
    const sinceLast = performance.now() - lastRemoval.current
    lastRemoval.current = performance.now()
    if (sinceLast > DOUBLE_TAP_MS) save(key, change)
  }

  function leave(path: string, change: () => Promise<unknown>) {
    return save('leave', async () => {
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

  /** Saves what is being typed and waits for all changes. False if an edit was lost. */
  async function typingSaved(): Promise<boolean> {
    saveTyping()
    await saved.current
    return !takeFailedEdit()
  }

  async function tapFinish() {
    if (!(await typingSaved())) return
    // A set marked done just now may not be on screen yet, so count what is stored.
    const latest = countSets((await activeWorkout())?.exercises ?? [])
    if (latest.done > 0 && latest.notDone === 0) finishNow()
    else setAsking('finish')
  }

  return (
    <>
      <h1 className="page-title">{workout.name}</h1>
      {failed.length > 0 && (
        <SaveError
          onDismiss={() => {
            setFailed([])
            failedEdits.current.clear()
          }}
        />
      )}
      {workout.exercises.length === 0 && <p className="muted">Add your first exercise to start logging.</p>}
      {workout.exercises.map((exercise, i) => (
        <ExerciseCard
          key={exercise.id}
          workoutId={workout.id}
          exercise={exercise}
          label={labels[i]}
          settings={settings}
          actions={{ save, editSet, toggleDone, remove }}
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
          onConfirm={async () => {
            if (await typingSaved()) finishNow()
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
            save('add exercise', () => addExercise(workout.id, exerciseId))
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
  label,
  settings,
  actions,
}: {
  workoutId: string
  exercise: StoredExercise
  label: string
  settings: Settings
  actions: Actions
}) {
  const { id, exerciseId, sets } = exercise
  const { unit } = settings
  // Read once, not live: history cannot change during a workout, and searching it on every tap would be slow.
  const [previous, setPrevious] = useState<SetEntry[]>()
  const [confirming, setConfirming] = useState(false)
  const { done } = countSets([exercise])

  useEffect(() => {
    previousSets(exerciseId).then(setPrevious)
  }, [exerciseId])

  const removeThis = () => removeExercise(workoutId, id)

  return (
    <section className="card exercise-card" aria-label={label}>
      <div>
        <h2 className="card-title">{label}</h2>
        {previous && previous.length > 0 && <p className="muted">last: {summarizeSets(previous, unit)}</p>}
      </div>
      {sets.map((set, i) => (
        <SetRow
          key={set.id}
          number={i + 1}
          label={`${label} set ${i + 1}`}
          set={set}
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
  unit,
  onChange,
  onToggle,
  onRemove,
}: {
  number: number
  label: string
  set: StoredSet
  unit: Unit
  onChange: (patch: Partial<SetEntry>) => Promise<boolean>
  onToggle: (done: boolean) => Promise<boolean>
  onRemove: () => void
}) {
  const [done, setDone] = useSaved(set.done, onToggle)

  return (
    <div className={done ? 'set-row set-row-done' : 'set-row'} role="group" aria-label={label}>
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
        className={done ? 'btn btn-primary set-done' : 'btn set-done'}
        aria-label={`Done, ${label}`}
        aria-pressed={done}
        onClick={() => setDone(!done)}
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
