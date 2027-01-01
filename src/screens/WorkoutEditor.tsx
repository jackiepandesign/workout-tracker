import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ignoreDoubleTap } from '../components/doubleTap'
import ExercisePicker from '../components/ExercisePicker'
import { NoteField } from '../components/NoteField'
import Question from '../components/Question'
import { saveTyping } from '../components/saveTyping'
import SetFocus from '../components/SetFocus'
import { db } from '../data/db'
import { deleteFinishedWorkout, newId, readSettings, saveFinishedWorkout, WorkoutChanged } from '../data/store'
import { exerciseLabels, plural } from '../domain/labels'
import { cleanNote, dayValue, isTimed, moveToDay, onDay, prefillSets } from '../domain/workout'
import { navigate, useAskBeforeLeaving } from '../router'
import type { Exercise, SetEntry, StoredExercise, StoredSet, StoredWorkout, Unit } from '../types'
import { useToday } from '../useToday'

/** Edits a finished workout. Nothing is stored before Save. Remount it (key) to change id. */
export default function WorkoutEditor({ id }: { id: string }) {
  // Read once, not live: the form owns the draft, and Save checks that nothing else has changed the workout.
  const [found, setFound] = useState<{ workout?: StoredWorkout; unit: Unit }>()
  const exercises = useLiveQuery(async () => new Map((await db.exercises.toArray()).map((e) => [e.id, e])))

  useEffect(() => {
    Promise.all([db.workouts.get(id), readSettings()]).then(
      ([workout, { unit }]) => setFound({ workout, unit }),
      (e) =>
        // For the LoadBoundary around the screen.
        setFound(() => {
          throw e
        }),
    )
  }, [id])

  if (!found || !exercises) return null
  if (found.workout?.status === 'finished') {
    return <Editor opened={found.workout} unit={found.unit} exercises={exercises} />
  }
  return (
    <>
      <h1 className="page-title">Edit workout</h1>
      <p>Workout not found.</p>
      <a className="btn btn-block" href="#/history">
        Back to history
      </a>
    </>
  )
}

interface DraftExercise {
  /** As it was opened or added. What the editor does not show is kept from here. */
  entry: StoredExercise
  /** As typed. */
  note: string
  sets: StoredSet[]
}

interface Draft {
  /** As in the date field; '' while it is empty. */
  day: string
  exercises: DraftExercise[]
}

const draftOf = (workout: StoredWorkout): Draft => ({
  day: dayValue(workout.startedAt),
  exercises: workout.exercises.map((entry) => ({ entry, note: entry.note ?? '', sets: entry.sets })),
})

/** Whether it has lost all its sets, and so goes on Save. One that was stored without any stays. */
const isEmptied = ({ entry, sets }: DraftExercise) => sets.length === 0 && entry.sets.length > 0

/** The workout with the changes. What was not changed stays as it was, down to the order of its fields. */
function applyDraft(opened: StoredWorkout, draft: Draft, dayChanged: boolean): StoredWorkout {
  const exercises = draft.exercises
    .filter((exercise) => !isEmptied(exercise))
    .map(({ entry, note: typed, sets }): StoredExercise => {
      if (typed === (entry.note ?? '')) return { ...entry, sets }
      const { note: _, ...withoutNote } = entry
      const note = cleanNote(typed)
      return note ? { ...entry, note, sets } : { ...withoutNote, sets }
    })
  const workout = { ...opened, exercises }
  // A backup that points at an exercise that is gone cannot be restored.
  if (!exercises.some((e) => e.id === workout.currentId)) delete workout.currentId
  return dayChanged ? moveToDay(workout, draft.day, Date.now()) : workout
}

function Editor({
  opened,
  unit,
  exercises,
}: {
  opened: StoredWorkout
  /** For sets that have none above them. */
  unit: Unit
  exercises: Map<string, Exercise>
}) {
  const [initial] = useState(() => draftOf(opened))
  const [draft, setDraft] = useState(initial)
  // The same at once, for Save right after a number being typed has gone into it.
  const latest = useRef(draft)
  const today = useToday()
  const [openId, setOpenId] = useState<string>()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  // The count makes the question come up afresh each time.
  const [asking, setAsking] = useState<{ leave: () => void; count: number } | 'delete'>()
  /** The id of the exercise within the workout. */
  const [removing, setRemoving] = useState<string>()
  const [saving, setSaving] = useState(false)
  const isSaving = useRef(false)
  const back = `/history/${opened.id}`

  function change(edit: (draft: Draft) => Draft) {
    latest.current = edit(latest.current)
    setDraft(latest.current)
    setError('')
    // It may have sets again, and deleting was offered for having none.
    setAsking((last) => (last === 'delete' ? undefined : last))
  }

  // Always, because a number that is still being typed is a change too. Asked only if there is one.
  useAskBeforeLeaving(true, (leave) => {
    // Too late: it is being saved, and that leaves by itself.
    if (isSaving.current) return
    saveTyping()
    if (JSON.stringify(latest.current) === JSON.stringify(initial)) return leave()
    // The picker would cover the question.
    setPicking(false)
    setAsking((last) => ({ leave, count: (typeof last === 'object' ? last.count : 0) + 1 }))
  })

  useLayoutEffect(() => {
    if (!openId) return
    const open = document.querySelector<HTMLElement>('.set-open')
    open?.scrollIntoView?.({ block: 'nearest' })
    // The line or button that had the focus is gone or out of place.
    open?.focus({ preventScroll: true })
  }, [openId])

  const changeExercise = (id: string, edit: (exercise: DraftExercise) => Partial<DraftExercise>) =>
    change((d) => ({ ...d, exercises: d.exercises.map((e) => (e.entry.id === id ? { ...e, ...edit(e) } : e)) }))

  const changeSet = (id: string, setId: string, patch: Partial<SetEntry>) =>
    changeExercise(id, ({ sets }) => ({ sets: sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) }))

  const firstSet = (timed: boolean): StoredSet => ({
    id: newId(),
    ...prefillSets(undefined, 1, unit, timed)[0],
    done: true,
  })

  function addSet(id: string, timed: boolean) {
    saveTyping()
    const last = latest.current.exercises.find((e) => e.entry.id === id)?.sets.at(-1)
    const set: StoredSet = last
      ? {
          id: newId(),
          weight: last.weight,
          unit: last.unit,
          reps: last.reps,
          ...(last.seconds !== undefined && { seconds: last.seconds }),
          done: true,
        }
      : firstSet(timed)
    changeExercise(id, ({ sets }) => ({ sets: [...sets, set] }))
    setOpenId(set.id)
  }

  const removeExercise = (id: string) =>
    change((d) => ({ ...d, exercises: d.exercises.filter((e) => e.entry.id !== id) }))

  async function addExercise(exerciseId: string) {
    try {
      // Not from the list on this screen, which may not have one made just now.
      const timed = isTimed(await db.exercises.get(exerciseId), [])
      const set = firstSet(timed)
      const entry: StoredExercise = { id: newId(), exerciseId, sets: [set] }
      change((d) => ({ ...d, exercises: [...d.exercises, { entry, note: '', sets: entry.sets }] }))
      setOpenId(set.id)
    } catch (e) {
      console.error(e)
      setError('The exercise could not be added. Try again.')
    }
    setPicking(false)
  }

  async function save() {
    if (isSaving.current) return
    saveTyping()
    setError('')
    setAsking(undefined)
    const { day } = latest.current
    const dayChanged = day !== initial.day
    if (latest.current.exercises.every((e) => e.sets.length === 0)) return setAsking('delete')
    // A date that was not touched is not judged, so that the rest of the workout can always be put right.
    // A year such as 0202 is half typed.
    if (dayChanged && (!day || day.startsWith('0'))) return setError('Choose the date of the workout.')
    if (dayChanged && onDay(today, day) > today) return setError("The date can't be in the future.")
    const workout = applyDraft(opened, latest.current, dayChanged)
    await leaveAfter(() => saveFinishedWorkout(workout, opened), back)
  }

  async function leaveAfter(store: () => Promise<void>, path: string) {
    if (isSaving.current) return
    isSaving.current = true
    setSaving(true)
    try {
      await store()
      navigate(path)
    } catch (e) {
      console.error(e)
      setError(e instanceof WorkoutChanged ? e.message : 'The changes could not be saved. Try again.')
      setSaving(false)
      isSaving.current = false
    }
  }

  const labels = exerciseLabels(
    draft.exercises.map((e) => e.entry.exerciseId),
    new Map(Array.from(exercises.values(), (e) => [e.id, e.name])),
  )

  function exerciseSection(exercise: DraftExercise, label: string) {
    const { entry, note, sets } = exercise
    const timed = isTimed(exercises.get(entry.exerciseId), entry.sets)
    const { id } = entry
    return (
      <section key={id} className="exercise edit-exercise" aria-label={label}>
        <h2 className="exercise-title">{label}</h2>
        <NoteField exercise={label} value={note} onChange={(text) => changeExercise(id, () => ({ note: text }))} />
        {isEmptied(exercise) && <p className="muted">No sets left. This exercise is removed when you save.</p>}
        <SetFocus
          label={label}
          sets={sets}
          openId={openId}
          timed={timed}
          onOpen={(set) => {
            saveTyping()
            setOpenId(set.id)
          }}
          onChange={async (setId, patch) => {
            changeSet(id, setId, patch)
            return true
          }}
          onRemove={(setId) => changeExercise(id, (e) => ({ sets: e.sets.filter((s) => s.id !== setId) }))}
        />
        {removing === id ? (
          <Question
            text={`Remove ${label} and its ${plural(sets.length, 'set', 'sets')}?`}
            confirm="Yes, remove"
            cancel="Keep exercise"
            danger
            onConfirm={() => {
              setRemoving(undefined)
              removeExercise(id)
            }}
            onCancel={() => setRemoving(undefined)}
          />
        ) : (
          <div className="actions">
            <button
              type="button"
              className="btn"
              aria-label={`Add set to ${label}`}
              onClick={(event) => {
                ignoreDoubleTap(event)
                addSet(id, timed)
              }}
            >
              Add set
            </button>
            <button
              type="button"
              className="btn btn-danger"
              aria-label={`Remove exercise ${label}`}
              onClick={(event) => {
                // The next exercise's Remove may come up in the same place.
                ignoreDoubleTap(event)
                saveTyping()
                if (sets.length > 0) setRemoving(id)
                else removeExercise(id)
              }}
            >
              Remove exercise
            </button>
          </div>
        )}
      </section>
    )
  }

  return (
    <>
      <header className="edit-head" inert={saving}>
        <div className="top-row">
          <a className="btn btn-ghost" href={`#${back}`} onClick={ignoreDoubleTap}>
            Back
          </a>
          <button type="button" className="btn btn-primary" onClick={(event) => ignoreDoubleTap(event, save())}>
            Save
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {asking === 'delete' && (
          <Question
            text="No sets are left. Delete this workout? This cannot be undone."
            confirm="Delete workout"
            cancel="Keep editing"
            danger
            onConfirm={() => {
              setAsking(undefined)
              return leaveAfter(() => deleteFinishedWorkout(opened), '/history')
            }}
            onCancel={() => setAsking(undefined)}
          />
        )}
        {typeof asking === 'object' && (
          <Question
            key={asking.count}
            text="Discard changes?"
            confirm="Discard"
            cancel="Keep editing"
            danger
            onConfirm={asking.leave}
            onCancel={() => setAsking(undefined)}
          />
        )}
      </header>
      <div className="stack" inert={saving}>
        <div>
          <h1 className="page-title">Edit workout</h1>
          <p className="muted note">{opened.name}</p>
        </div>
        <label className="field">
          Date
          <input
            className="input"
            type="date"
            max={dayValue(today)}
            value={draft.day}
            onChange={(e) => {
              const day = e.target.value
              change((d) => ({ ...d, day }))
            }}
          />
        </label>
        {draft.exercises.length > 0 && <p className="muted">Tap a set to change it.</p>}
        {draft.exercises.map((exercise, i) => exerciseSection(exercise, labels[i]))}
        <button
          type="button"
          className="btn btn-block"
          onClick={(event) => {
            ignoreDoubleTap(event)
            saveTyping()
            setPicking(true)
          }}
        >
          Add exercise
        </button>
      </div>
      {picking && (
        <ExercisePicker
          inWorkout={draft.exercises.map((e) => e.entry.exerciseId)}
          onPick={addExercise}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}
