import { useLiveQuery } from 'dexie-react-hooks'
import ProgressChart from '../components/ProgressChart'
import { db } from '../data/db'
import { readSettings } from '../data/store'
import { dateLabel, measureLabel, setLabel } from '../domain/labels'
import { personalBest, progress } from '../domain/stats'
import { summarizeSets } from '../domain/workout'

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

  const best = personalBest(workouts, id, unit)
  const { measure, points } = progress(workouts, id, unit)
  // Newest first.
  const recent = workouts
    .filter((w) => w.status === 'finished')
    .map((w) => ({
      workout: w,
      sets: w.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.filter((s) => s.done)),
    }))
    .filter(({ sets }) => sets.length > 0)
    .reverse()
    .slice(0, RECENT_COUNT)

  return (
    <>
      <a className="btn btn-ghost back" href="#/exercises">
        All exercises
      </a>
      <h1 className="page-title">{exercise.name}</h1>
      <p className="muted">{exercise.muscle}</p>

      {!best ? (
        <p className="muted">No workouts yet</p>
      ) : (
        <>
          <section className="card" aria-labelledby="best-title">
            <h2 id="best-title" className="section-title">
              Personal best
            </h2>
            <p className="num">
              {best.measure === 'weight'
                ? setLabel(best.weight, best.reps, unit)
                : measureLabel(best.reps, 'reps', unit)}
            </p>
            <p className="muted">{dateLabel(best.date)}</p>
          </section>

          <section className="card" aria-labelledby="chart-title">
            <h2 id="chart-title" className="section-title">
              {measure === 'weight' ? `Top weight (${unit})` : 'Most reps'}
            </h2>
            <ProgressChart points={points} measure={measure} unit={unit} />
          </section>

          <section className="group" aria-labelledby="recent-title">
            <h2 id="recent-title" className="section-title">
              Recent sessions
            </h2>
            <ul className="list">
              {recent.map(({ workout, sets }) => (
                <li key={workout.id}>
                  <a className="list-item list-item-stack" href={`#/history/${workout.id}`}>
                    <span className="muted">{dateLabel(workout.startedAt)}</span>
                    <span className="list-title">
                      {summarizeSets(sets, unit)} {measure === 'weight' ? unit : 'reps'}
                    </span>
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
