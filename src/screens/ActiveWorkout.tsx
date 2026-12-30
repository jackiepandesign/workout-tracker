import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { unlockBeep } from '../components/beep'
import { DOUBLE_TAP_MS, ignoreDoubleTap } from '../components/doubleTap'
import ExerciseCard, { type Actions } from '../components/ExerciseCard'
import ExercisePicker from '../components/ExercisePicker'
import Question from '../components/Question'
import SaveError from '../components/SaveError'
import { saveTyping } from '../components/saveTyping'
import { trackSave } from '../components/useSaved'
import { db } from '../data/db'
import {
  activeWorkout,
  addExercise,
  deleteWorkout,
  finish,
  readSettings,
  setRest,
  swapExercise,
  updateSet,
} from '../data/store'
import { rememberEdit, type Edit } from '../data/unsavedEdits'
import { exerciseLabels, plural } from '../domain/labels'
import { countSets, isTimed } from '../domain/workout'
import { navigate } from '../router'
import type { Exercise, Settings, StoredWorkout } from '../types'
import WorkoutHome from './WorkoutHome'

export default function ActiveWorkout() {
  const data = useLiveQuery(async () => ({
    workout: await activeWorkout(),
    settings: await readSettings(),
    exercises: new Map((await db.exercises.toArray()).map((e) => [e.id, e])),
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
        exercises={data.exercises}
        onLeaving={setLeaving}
      />
    )
  }
  return leaving ? null : <WorkoutHome />
}

function Logger({
  workout,
  settings,
  exercises,
  onLeaving,
}: {
  workout: StoredWorkout
  settings: Settings
  exercises: Map<string, Exercise>
  onLeaving: (leaving: boolean) => void
}) {
  const [picking, setPicking] = useState<'add' | { swap: string; label: string }>()
  const [asking, setAsking] = useState<'finish' | 'discard'>()
  const [failed, setFailed] = useState<string[]>([])
  const labels = exerciseLabels(
    workout.exercises.map((e) => e.exerciseId),
    new Map(Array.from(exercises.values(), (e) => [e.id, e.name])),
  )
  const { done, notDone } = countSets(workout.exercises)

  // Changes are saved one at a time in the order of the taps. Settles when the latest one is saved.
  const saved = useRef(Promise.resolve(true))
  // Failed changes of a weight, reps or note that no Done or Finish has been held back for yet.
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
    return trackSave(saved.current)
  }

  function saveEdit(key: string, edit: Edit) {
    // At once, and not when its turn comes, because the page may be closing.
    const change = rememberEdit(edit)
    return save(key, async () => {
      failedEdits.current.add(key)
      await change()
      failedEdits.current.delete(key)
    })
  }

  const editSet: Actions['editSet'] = (setId, patch) =>
    saveEdit(`${setId} ${Object.keys(patch)}`, { workoutId: workout.id, id: setId, set: patch })

  const editNote: Actions['editNote'] = (id, note) =>
    saveEdit(`${id} note`, { workoutId: workout.id, id, note })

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
    const now = performance.now()
    if (now - lastRemoval.current <= DOUBLE_TAP_MS) return
    lastRemoval.current = now
    save(key, change)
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

  // Not opened after a failed edit, because the picker would cover the message.
  async function openSwap(id: string, label: string) {
    if (await typingSaved()) setPicking({ swap: id, label })
  }

  function pick(exerciseId: string) {
    setPicking(undefined)
    if (typeof picking === 'object') {
      const { swap } = picking
      save(`swap ${swap}`, () => swapExercise(workout.id, swap, exerciseId))
    } else {
      save('add exercise', () => addExercise(workout.id, exerciseId))
    }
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
          timed={isTimed(exercises.get(exercise.exerciseId), exercise.sets)}
          settings={settings}
          actions={{ save, editSet, editNote, toggleDone, remove }}
          onSwap={() => openSwap(exercise.id, labels[i])}
        />
      ))}
      <button
        type="button"
        className="btn btn-block"
        onClick={(event) => {
          ignoreDoubleTap(event)
          setPicking('add')
        }}
      >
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
          title={picking === 'add' ? undefined : `Swap ${picking.label}`}
          onPick={pick}
          onClose={() => setPicking(undefined)}
        />
      )}
    </>
  )
}
