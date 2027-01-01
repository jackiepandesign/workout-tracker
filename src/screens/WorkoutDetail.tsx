import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { ignoreDoubleTap } from '../components/doubleTap'
import Question from '../components/Question'
import SaveError from '../components/SaveError'
import { db } from '../data/db'
import { deleteWorkout, readSettings } from '../data/store'
import { dateLabel, exerciseLabels, setLabel, timeLabel, timeOfSet, workoutDuration } from '../domain/labels'
import { convert } from '../domain/units'
import { isTimed } from '../domain/workout'
import { navigate } from '../router'

/** One finished workout. Remount it (key) to change id. */
export default function WorkoutDetail({ id }: { id: string }) {
  const data = useLiveQuery(async () => ({
    workout: await db.workouts.get(id),
    unit: (await readSettings()).unit,
    exercises: new Map((await db.exercises.toArray()).map((e) => [e.id, e])),
  }))
  const [confirming, setConfirming] = useState(false)
  // Set while deleting, so that "not found" does not flash up before the list.
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    setConfirming(false)
    setFailed(false)
    setDeleting(true)
    try {
      await deleteWorkout(id)
      navigate('/history')
    } catch (e) {
      console.error(e)
      setDeleting(false)
      setFailed(true)
    }
  }

  if (!data) return null
  const { workout, unit, exercises } = data

  // The active workout belongs to the logging screen, not to history.
  if (workout?.status !== 'finished') {
    return deleting ? null : (
      <>
        <h1 className="page-title">History</h1>
        <p>Workout not found.</p>
        <a className="btn btn-block" href="#/history">
          Back to history
        </a>
      </>
    )
  }

  const duration = workoutDuration(workout)
  const labels = exerciseLabels(
    workout.exercises.map((e) => e.exerciseId),
    new Map(Array.from(exercises.values(), (e) => [e.id, e.name])),
  )

  return (
    <>
      <div className="top-row">
        <a className="btn btn-ghost back" href="#/history">
          All workouts
        </a>
        <a className="btn btn-ghost" href={`#/history/${id}/edit`} onClick={ignoreDoubleTap}>
          Edit workout
        </a>
      </div>
      <h1 className="page-title">{workout.name}</h1>
      <p className="muted">
        {dateLabel(workout.startedAt)}
        {/* A workout without a finish time was logged by date alone, so its start time says nothing. */}
        {workout.finishedAt !== undefined && `, ${timeLabel(workout.startedAt)}`}
        {duration && ` · ${duration}`}
      </p>
      {failed && <SaveError onDismiss={() => setFailed(false)} />}
      <a className="btn btn-block" href={`#/history/${id}/summary`} onClick={ignoreDoubleTap}>
        See summary
      </a>
      {workout.exercises.map((exercise, i) => (
        <section key={exercise.id} className="card" aria-label={labels[i]}>
          <h2 className="card-title">
            {exercises.has(exercise.exerciseId) ? (
              <a href={`#/exercise/${exercise.exerciseId}`}>{labels[i]}</a>
            ) : (
              labels[i]
            )}
          </h2>
          {exercise.note && <p className="muted note">{exercise.note}</p>}
          <ol className="set-list">
            {exercise.sets.map((set) => (
              <li key={set.id}>
                {isTimed(exercises.get(exercise.exerciseId), exercise.sets)
                  ? timeOfSet(set)
                  : setLabel(convert(set.weight, set.unit, unit), set.reps, unit)}
              </li>
            ))}
          </ol>
        </section>
      ))}
      {confirming ? (
        <Question
          text="Delete this workout? This cannot be undone."
          confirm="Yes, delete"
          cancel="Keep workout"
          danger
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <button type="button" className="btn btn-danger btn-block" disabled={deleting} onClick={() => setConfirming(true)}>
          Delete workout
        </button>
      )}
    </>
  )
}
