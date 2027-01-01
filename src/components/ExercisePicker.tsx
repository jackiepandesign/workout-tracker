import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState, type FormEvent } from 'react'
import { db } from '../data/db'
import { MUSCLE_GROUPS } from '../data/starterExercises'
import { createExercise, finishedWorkouts } from '../data/store'
import { nameKey } from '../domain/workout'
import type { Exercise, Workout } from '../types'
import { useHoldUpdate } from '../updates'
import { ignoreDoubleTap } from './doubleTap'
import LoadBoundary from './LoadBoundary'
import Sheet from './Sheet'

type Group = [heading: string, exercises: Exercise[]]

function byMuscle(exercises: Exercise[]): Group[] {
  const sorted = [...exercises].sort((a, b) => a.name.localeCompare(b.name))
  // Restored data may name a muscle the app does not list; show it after the rest.
  const muscles = new Set<string>([...MUSCLE_GROUPS, ...sorted.map((e) => e.muscle)])
  return Array.from(muscles, (muscle): Group => [muscle, sorted.filter((e) => e.muscle === muscle)])
    .filter(([, group]) => group.length > 0)
}

/** When each exercise last had a set done. */
function lastDoneDates(finished: Workout[]): Map<string, number> {
  const dates = new Map<string, number>()
  for (const { startedAt, exercises } of finished) {
    for (const { exerciseId, sets } of exercises) {
      if (sets.some((s) => s.done)) dates.set(exerciseId, Math.max(startedAt, dates.get(exerciseId) ?? startedAt))
    }
  }
  return dates
}

/**
 * To swap an exercise of this muscle: the same muscle first, and in it what has been done before, latest first. The
 * dates are missing if they could not be read.
 */
function forSwap(exercises: Exercise[], muscle: string, lastDone: Map<string, number> | undefined): Group[] {
  const groups = byMuscle(exercises)
  const others = groups.filter(([heading]) => heading !== muscle)
  const same = groups.find(([heading]) => heading === muscle)?.[1] ?? []
  if (!lastDone) return same.length > 0 ? [[muscle, same], ...others] : others
  const done = same.filter((e) => lastDone.has(e.id)).sort((a, b) => lastDone.get(b.id)! - lastDone.get(a.id)!)
  const first: Group[] = [
    [`${muscle} you've done`, done],
    [`Other ${muscle.toLowerCase()}`, same.filter((e) => !lastDone.has(e.id))],
  ]
  return [...first.filter(([, group]) => group.length > 0), ...others]
}

const swappingMessage = ({ name }: Exercise) => `"${name}" is the one you're swapping.`

/** Undefined if it could not be read: the list works without it. */
async function readLastDone(): Promise<Map<string, number> | undefined> {
  try {
    return lastDoneDates(await finishedWorkouts())
  } catch (e) {
    console.error(e)
  }
}

interface ListOptions {
  /** The exercise being swapped: it is left out, and those most likely to replace it come first. */
  suggestFor?: string
  /** Exercises to mark as in the workout already. */
  inWorkout?: string[]
}

/** Search, the grouped list and adding a new exercise. Rows pick when onPick is given, else open the exercise. */
export function ExerciseBrowser({
  onPick,
  suggestFor,
  inWorkout,
}: ListOptions & { onPick?: (exerciseId: string) => void }) {
  // Read together, so that the rows do not change places under the finger.
  const data = useLiveQuery(
    async () => ({
      exercises: await db.exercises.toArray(),
      lastDone: suggestFor === undefined ? undefined : await readLastDone(),
    }),
    [suggestFor],
  )
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const wanted = nameKey(query)
  const matches = data?.exercises.filter((e) => e.id !== suggestFor && e.name.toLowerCase().includes(wanted))
  const swapped = data?.exercises.find((e) => e.id === suggestFor)
  const groups = swapped ? forSwap(matches ?? [], swapped.muscle, data!.lastDone) : byMuscle(matches ?? [])
  const wantsSwapped = swapped !== undefined && wanted === nameKey(swapped.name)
  const findsOnlySwapped = matches?.length === 0 && swapped && nameKey(swapped.name).includes(wanted)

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
        <NewExerciseForm initialName={query.trim()} swapped={swapped} onCreated={created} onCancel={() => setCreating(false)} />
      ) : (
        !wantsSwapped && (
          <button type="button" className="btn btn-block" onClick={() => setCreating(true)}>
            New exercise
          </button>
        )
      )}
      {(wantsSwapped || findsOnlySwapped) && <p className="muted">{swappingMessage(swapped!)}</p>}
      {matches?.length === 0 && !findsOnlySwapped && <p className="muted">No exercises match "{query.trim()}".</p>}
      {swapped && !data!.lastDone && (
        <p className="muted">Your past workouts could not be loaded, so what you've done before is not listed first.</p>
      )}
      {groups.map(([heading, group]) => (
        <section key={heading} className="group" aria-label={heading}>
          <h2 className="section-title">{heading}</h2>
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
                    <span>{e.name}</span>
                    {inWorkout?.includes(e.id) && (
                      <>
                        {' '}
                        <span className="list-mark">In this workout</span>
                      </>
                    )}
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
  swapped,
  onCreated,
  onCancel,
}: {
  initialName: string
  /** The exercise being swapped, if any. */
  swapped?: Exercise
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
    if (swapped && nameKey(name) === nameKey(swapped.name)) return setError(swappingMessage(swapped))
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
  ...options
}: ListOptions & {
  title?: string
  onPick: (exerciseId: string) => void
  onClose: () => void
}) {
  const picked = useRef(false)

  function pickOnce(exerciseId: string) {
    if (picked.current) return
    picked.current = true
    onPick(exerciseId)
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <LoadBoundary>
        <ExerciseBrowser onPick={pickOnce} {...options} />
      </LoadBoundary>
    </Sheet>
  )
}
