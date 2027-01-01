import { useLiveQuery } from 'dexie-react-hooks'
import ProgressChart from '../components/ProgressChart'
import { db } from '../data/db'
import { readSettings } from '../data/store'
import { dateLabel, measureLabel, sessionLabel, setLabel } from '../domain/labels'
import { personalBest, progress, sessions } from '../domain/stats'
import { isTimed } from '../domain/workout'

const RECENT_COUNT = 10

/** The personal best, chart and latest sessions of one exercise. Remount it (key) to change id. */
export default function ExerciseDetail({ id }: { id: string }) {
  const data = useLiveQuery(async () => ({
    exercise: await db.exercises.get(id),
    workouts: await db.workouts.orderBy('startedAt').toArray(),
    unit: (await readSettings()).unit,
  }))

  if (!data) return null
  const { exercise, workouts, unit } = data
  if (!exercise) {
    return (
      <>
        <h1 className="page-title">Exercise</h1>
        <p>Exercise not found.</p>
        <a className="btn btn-block" href="#/exercises">
          Back to exercises
        </a>
      </>
    )
  }

  const timed = isTimed(exercise, [])
  const best = personalBest(workouts, id, unit, timed)
  const { measure, points } = progress(workouts, id, unit, timed)
  // Newest first.
  const recent = sessions(workouts, id).reverse().slice(0, RECENT_COUNT)

  return (
    <>
      <a className="btn btn-ghost back" href="#/exercises">
        All exercises
      </a>
      <h1 className="page-title">{exercise.name}</h1>
      <p className="muted">{exercise.muscle}</p>

      {recent.length === 0 ? (
        <p className="muted">No workouts yet.</p>
      ) : (
        <>
          {best && (
            <section className="card" aria-labelledby="best-title">
              <h2 id="best-title" className="section-title">
                Personal best
              </h2>
              <p className="num">
                {best.measure === 'weight'
                  ? setLabel(best.weight, best.reps, unit)
                  : measureLabel(best.seconds ?? best.reps, best.measure, unit)}
              </p>
              <p className="muted">{dateLabel(best.date)}</p>
            </section>
          )}

          <section className="card" aria-labelledby="chart-title">
            <h2 id="chart-title" className="section-title">
              {measure === 'time' ? 'Longest time' : measure === 'weight' ? `Top weight (${unit})` : 'Most reps'}
            </h2>
            <ProgressChart points={points} measure={measure} unit={unit} />
          </section>

          <section className="group" aria-labelledby="recent-title">
            <h2 id="recent-title" className="section-title">
              Recent sessions
            </h2>
            <ul className="list">
              {recent.map(({ id: workoutId, date, sets, notes }) => (
                <li key={workoutId}>
                  <a className="list-item list-item-stack" href={`#/history/${workoutId}`}>
                    <span className="muted">{dateLabel(date)}</span>
                    <span className="list-title">{sessionLabel(sets, unit, timed)}</span>
                    {notes && <span className="muted note">{notes}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  )
}
