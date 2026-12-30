import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { db } from '../data/db'
import { MUSCLE_GROUPS } from '../data/starterExercises'
import { createExercise } from '../data/store'
import type { Exercise } from '../types'
import { useHoldUpdate } from '../updates'
import { ignoreDoubleTap } from './doubleTap'

function byMuscle(exercises: Exercise[]): [muscle: string, exercises: Exercise[]][] {
  const sorted = [...exercises].sort((a, b) => a.name.localeCompare(b.name))
  // Restored data may name a muscle the app does not list; show it after the rest.
  const muscles = new Set<string>([...MUSCLE_GROUPS, ...sorted.map((e) => e.muscle)])
  return Array.from(muscles, (muscle): [string, Exercise[]] => [muscle, sorted.filter((e) => e.muscle === muscle)])
    .filter(([, group]) => group.length > 0)
}

/** Search, the grouped list and adding a new exercise. Rows pick when onPick is given, else open the exercise. */
export function ExerciseBrowser({ onPick }: { onPick?: (exerciseId: string) => void }) {
  const exercises = useLiveQuery(() => db.exercises.toArray())
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const wanted = query.trim().toLowerCase()
  const matches = exercises?.filter((e) => e.name.toLowerCase().includes(wanted))

  function created(id: string, name: string) {
    setCreating(false)
    // Narrows the list to the new exercise, so it is in view.
    setQuery(name)
    onPick?.(id)
  }

  return (
    <>
      <input
        className="input"
        type="search"
        aria-label="Search exercises"
        placeholder="Search exercises"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {creating ? (
        <NewExerciseForm initialName={query.trim()} onCreated={created} onCancel={() => setCreating(false)} />
      ) : (
        <button type="button" className="btn btn-block" onClick={() => setCreating(true)}>
          New exercise
        </button>
      )}
      {matches?.length === 0 && <p className="muted">No exercises match "{query.trim()}".</p>}
      {byMuscle(matches ?? []).map(([muscle, group]) => (
        <section key={muscle} className="group" aria-label={muscle}>
          <h2 className="section-title">{muscle}</h2>
          <ul className="list">
            {group.map((e) => (
              <li key={e.id}>
                {onPick ? (
                  <button
                    type="button"
                    className="list-item"
                    onClick={(event) => {
                      ignoreDoubleTap(event)
                      onPick(e.id)
                    }}
                  >
                    {e.name}
                  </button>
                ) : (
                  <a className="list-item" href={`#/exercise/${e.id}`}>
                    {e.name}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function NewExerciseForm({
  initialName,
  onCreated,
  onCancel,
}: {
  initialName: string
  onCreated: (id: string, name: string) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initialName)
  const [muscle, setMuscle] = useState<string>(MUSCLE_GROUPS[0])
  const [timed, setTimed] = useState(false)
  const [error, setError] = useState('')
  useHoldUpdate(name.trim() !== '')

  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      onCreated(await createExercise(name, muscle, timed), name.trim())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The exercise could not be saved.')
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <label className="field">
        Exercise name
        <input
          className="input"
          autoFocus
          autoComplete="off"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
      </label>
      <label className="field">
        Muscle group
        <select className="input" value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          {MUSCLE_GROUPS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <div>
        <label className="check">
          <input
            type="checkbox"
            aria-describedby="timed-hint"
            checked={timed}
            onChange={(e) => setTimed(e.target.checked)}
          />
          Timed
        </label>
        <p id="timed-hint" className="muted">
          Log a time instead of weight and reps, as for a plank. This can't be changed later.
        </p>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" onClick={ignoreDoubleTap}>
          Add exercise
        </button>
      </div>
    </form>
  )
}

/** A full-screen list to choose one exercise. The caller unmounts it from onPick and onClose. */
export default function ExercisePicker({
  title = 'Add exercise',
  onPick,
  onClose,
}: {
  title?: string
  onPick: (exerciseId: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picked = useRef(false)

  useEffect(() => {
    // StrictMode runs effects twice, and showModal throws on an open non-modal dialog.
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])

  function pickOnce(exerciseId: string) {
    if (picked.current) return
    picked.current = true
    onPick(exerciseId)
  }

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="picker-title" onClose={onClose}>
      <div className="sheet-header">
        <h2 id="picker-title" className="sheet-title">
          {title}
        </h2>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={(event) => {
            ignoreDoubleTap(event)
            onClose()
          }}
        >
          Close
        </button>
      </div>
      <div className="sheet-body">
        <ExerciseBrowser onPick={pickOnce} />
      </div>
    </dialog>
  )
}
