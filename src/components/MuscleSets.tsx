import { useId } from 'react'
import { MUSCLE_GROUPS } from '../data/starterExercises'
import { midnight, setsPerMuscle, weekStart } from '../domain/coach'
import type { Exercise, Workout } from '../types'

/** Done sets per muscle, this week so far beside the whole of last week. A table, so that it can be read out. */
export default function MuscleSets({
  workouts,
  exercises,
  today,
  firstDay,
}: {
  workouts: Workout[]
  exercises: Exercise[]
  /** Local midnight. */
  today: number
  /** 0 for Sunday to 6 for Saturday. */
  firstDay: number
}) {
  const titleId = useId()
  const start = weekStart(today, firstDay)
  const thisWeek = setsPerMuscle(workouts, exercises, start, midnight(start, 7))
  const lastWeek = setsPerMuscle(workouts, exercises, midnight(start, -7), start)
  // Restored data may name a muscle the app does not list; it comes after the rest.
  const muscles = [...new Set<string>([...MUSCLE_GROUPS, ...Object.keys(lastWeek), ...Object.keys(thisWeek)])]
  const most = Math.max(...Object.values(thisWeek), ...Object.values(lastWeek))

  const bar = (sets: number, className: string) =>
    sets > 0 && <div className={className} style={{ width: `${(sets / most) * 100}%` }} />

  return (
    <section className="group" aria-labelledby={titleId}>
      <h2 id={titleId} className="card-title">
        Sets per muscle
      </h2>
      <table className="muscles" aria-labelledby={titleId}>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Muscle</span>
            </th>
            <th scope="col">
              <span className="muscle-key muscle-this" aria-hidden="true" />
              This week so far
            </th>
            <th scope="col">
              <span className="muscle-key" aria-hidden="true" />
              Last week
            </th>
          </tr>
        </thead>
        <tbody>
          {muscles.map((muscle) => {
            const [now, before] = [thisWeek[muscle] ?? 0, lastWeek[muscle] ?? 0]
            return (
              <tr key={muscle}>
                <th scope="row">
                  <div className="muscle">
                    {muscle}
                    <div className="muscle-bars" aria-hidden="true">
                      {bar(now, 'muscle-bar muscle-this')}
                      {bar(before, 'muscle-bar')}
                    </div>
                  </div>
                </th>
                <td>{now}</td>
                <td>{before}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
