import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type FormEvent } from 'react'
import { ignoreDoubleTap } from '../components/doubleTap'
import ExercisePicker from '../components/ExercisePicker'
import { NoteField } from '../components/NoteField'
import Question from '../components/Question'
import RepTarget from '../components/RepTarget'
import { db } from '../data/db'
import { deleteRoutine, newId, saveRoutine } from '../data/store'
import { exerciseLabels } from '../domain/labels'
import { cleanNote } from '../domain/workout'
import { navigate, useAskBeforeLeaving } from '../router'
import type { Routine } from '../types'

const MIN_SETS = 1
const MAX_SETS = 10
const DEFAULT_SETS = 3

/** Edits the routine with this id, or a new one when there is none. Remount it (key) to change id. */
export default function RoutineEditor({ id }: { id?: string }) {
  // Read once, not live: the form owns the draft, and deleting must not flash "not found".
  const [found, setFound] = useState<{ routine?: Routine }>()

  useEffect(() => {
    if (id === undefined) return
    db.routines.get(id).then(
      (routine) => setFound({ routine }),
      (e) =>
        // For the LoadBoundary around the screen.
        setFound(() => {
          throw e
        }),
    )
  }, [id])

  if (id === undefined) return <RoutineForm />
  if (!found) return null
  if (found.routine) return <RoutineForm saved={found.routine} />
  return (
    <>
      <h1 className="page-title">Edit routine</h1>
      <p>Routine not found.</p>
      <a className="btn btn-block" href="#/workout">
        Back to workouts
      </a>
    </>
  )
}

function RoutineForm({ saved }: { saved?: Routine }) {
  const exercises = useLiveQuery(() => db.exercises.toArray())
  // Fixed for the life of the form, so a double tap on Save cannot create two routines.
  const [routineId] = useState(() => saved?.id ?? newId())
  const [name, setName] = useState(saved?.name ?? '')
  // The key follows an item when it moves; the same exercise can appear twice.
  const [items, setItems] = useState(() => (saved?.items ?? []).map((item) => ({ ...item, key: newId() })))
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // Set while asking whether to discard the changes. The count makes the question come into view each time.
  const [leaving, setLeaving] = useState<{ leave: () => void; count: number }>()

  const draft: Routine = {
    id: routineId,
    name: name.trim(),
    items: items.map(({ exerciseId, targetSets, targetReps, note = '' }) => {
      const cleaned = cleanNote(note)
      return { exerciseId, targetSets, ...(targetReps !== undefined && { targetReps }), ...(cleaned && { note: cleaned }) }
    }),
  }
  const draftText = JSON.stringify(draft)
  const [unchangedText] = useState(draftText)
  useAskBeforeLeaving(draftText !== unchangedText, (leave) => {
    // The picker would cover the question.
    setPicking(false)
    setLeaving((last) => ({ leave, count: (last?.count ?? 0) + 1 }))
  })

  const names = new Map(exercises?.map((e) => [e.id, e.name]))

  const labels = exerciseLabels(
    items.map((item) => item.exerciseId),
    names,
  )

  function change(next: typeof items) {
    setItems(next)
    setError('')
  }

  function setTarget(index: number, targetSets: number) {
    change(items.map((item, i) => (i === index ? { ...item, targetSets } : item)))
  }

  function setTargetReps(index: number, targetReps: number | undefined) {
    change(items.map((item, i) => (i === index ? { ...item, targetReps } : item)))
  }

  function setNote(index: number, note: string) {
    change(items.map((item, i) => (i === index ? { ...item, note } : item)))
  }

  function move(index: number, by: -1 | 1) {
    const next = [...items]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    change(next)
  }

  function add(exerciseId: string) {
    change([...items, { exerciseId, targetSets: DEFAULT_SETS, key: newId() }])
    setPicking(false)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft.name) return setError('Enter a name for the routine.')
    if (items.length === 0) return setError('Add at least one exercise.')
    await leaveAfter(() => saveRoutine(draft), 'The routine could not be saved. Try again.')
  }

  const remove = () => leaveAfter(() => deleteRoutine(routineId), 'The routine could not be deleted. Try again.')

  async function leaveAfter(change: () => Promise<void>, failure: string) {
    try {
      await change()
      navigate('/workout')
    } catch (e) {
      console.error(e)
      setError(failure)
    }
  }

  return (
    <>
      {leaving ? (
        <Question
          key={leaving.count}
          text="Discard changes?"
          confirm="Discard"
          cancel="Keep editing"
          danger
          onConfirm={leaving.leave}
          onCancel={() => setLeaving(undefined)}
        />
      ) : (
        <a className="btn btn-ghost back" href="#/workout">
          Back
        </a>
      )}
      <h1 className="page-title">{saved ? 'Edit routine' : 'New routine'}</h1>
      <form className="stack" onSubmit={save} noValidate>
        <label className="field">
          Routine name
          <input
            className="input"
            autoComplete="off"
            placeholder="Push day"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
          />
        </label>

        {items.map((item, i) => (
          <section key={item.key} className="card" aria-label={labels[i]}>
            <h2 className="card-title">{labels[i]}</h2>
            <NoteField exercise={labels[i]} value={item.note ?? ''} onChange={(note) => setNote(i, note)} />
            <div className="row">
              <button
                type="button"
                className="btn btn-icon"
                aria-label={`Fewer sets for ${labels[i]}`}
                disabled={item.targetSets <= MIN_SETS}
                onClick={() => setTarget(i, item.targetSets - 1)}
              >
                −
              </button>
              <span className="count" aria-live="polite">
                {item.targetSets} {item.targetSets === 1 ? 'set' : 'sets'}
              </span>
              <button
                type="button"
                className="btn btn-icon"
                aria-label={`More sets for ${labels[i]}`}
                disabled={item.targetSets >= MAX_SETS}
                onClick={() => setTarget(i, item.targetSets + 1)}
              >
                +
              </button>
            </div>
            {/* Not before it is known whether the exercise is timed, which has no reps. */}
            {exercises && !exercises.find((e) => e.id === item.exerciseId)?.timed && (
              <RepTarget exercise={labels[i]} value={item.targetReps} onChange={(reps) => setTargetReps(i, reps)} />
            )}
            <div className="actions">
              <button
                type="button"
                className="btn"
                aria-label={`Move ${labels[i]} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                Up
              </button>
              <button
                type="button"
                className="btn"
                aria-label={`Move ${labels[i]} down`}
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
              >
                Down
              </button>
              <button
                type="button"
                className="btn btn-danger"
                aria-label={`Remove ${labels[i]}`}
                onClick={(event) => {
                  // The next exercise's Remove may come up in the same place.
                  ignoreDoubleTap(event)
                  change(items.filter((_, j) => j !== i))
                }}
              >
                Remove
              </button>
            </div>
          </section>
        ))}

        <button type="button" className="btn btn-block" onClick={() => setPicking(true)}>
          Add exercise
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block">
          Save routine
        </button>
      </form>

      {saved &&
        (confirming ? (
          <Question
            text={`Delete ${saved.name}? Past workouts are kept.`}
            confirm="Yes, delete"
            cancel="Keep routine"
            danger
            onConfirm={remove}
            onCancel={() => setConfirming(false)}
          />
        ) : (
          <button type="button" className="btn btn-danger btn-block" onClick={() => setConfirming(true)}>
            Delete routine
          </button>
        ))}

      {picking && <ExercisePicker onPick={add} onClose={() => setPicking(false)} />}
    </>
  )
}
