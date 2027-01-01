import { useLiveQuery } from 'dexie-react-hooks'
import type { ReactNode } from 'react'
import CountUp from '../components/CountUp'
import { ignoreDoubleTap } from '../components/doubleTap'
import { db } from '../data/db'
import { finishedWorkouts, readSettings } from '../data/store'
import { doneWorkouts, firstWeekday, midnight, weekStart } from '../domain/coach'
import { dateLabel, durationLabel, plural, shortDateLabel, workoutDuration } from '../domain/labels'
import { summarizeWorkout } from '../domain/summary'

const MINUTE_MS = 60_000

/** What a finished workout came to. Shown when it is finished, and later from its page in the history. */
export default function WorkoutSummary({ id }: { id: string }) {
  const data = useLiveQuery(async () => ({
    workouts: await finishedWorkouts(),
    unit: (await readSettings()).unit,
    exercises: new Map((await db.exercises.toArray()).map((e) => [e.id, e])),
  }))
  if (!data) return null
  const { workouts, unit, exercises } = data
  const workout = workouts.find((w) => w.id === id)
  if (!workout) {
    return (
      <>
        <h1 className="page-title">Workout summary</h1>
        <p>Workout not found.</p>
        <a className="btn btn-block" href="#/history">
          Back to history
        </a>
      </>
    )
  }

  const { sets, reps, volume, last, muscles, exercises: done } = summarizeWorkout(workout, workouts, exercises, unit)
  const bests = done.filter((e) => e.isBest)
  const week = weekStart(workout.startedAt, firstWeekday())
  const thisWeek = doneWorkouts(workouts).filter(
    (w) => w.startedAt >= week && w.startedAt < midnight(week, 7) && w.startedAt <= workout.startedAt,
  ).length

  // Left out when it is unknown or so long that the workout was left open.
  const duration = workoutDuration(workout) && workout.finishedAt! - workout.startedAt
  const lastDuration =
    last?.durationMs !== undefined && workoutDuration({ ...workout, startedAt: 0, finishedAt: last.durationMs })
      ? last.durationMs
      : undefined
  const minutes = (ms: number) => Math.max(1, Math.round(ms / MINUTE_MS))

  return (
    <>
      <header className="summary-head">
        <h1 className="next-title">
          <span className="next-kicker">Workout complete</span> {workout.name}
        </h1>
        <p className="muted">
          {dateLabel(workout.startedAt)} · {plural(thisWeek, 'workout', 'workouts')}{' '}
          {Date.now() < midnight(week, 7) ? 'this week' : 'that week'}
        </p>
      </header>

      <section className="group" aria-labelledby="totals-title">
        <h2 id="totals-title" className="section-title">
          Totals
        </h2>
        <dl className="metrics">
          {typeof duration === 'number' && (
            <Metric
              label="Time"
              change={lastDuration === undefined ? undefined : minutes(duration) - minutes(lastDuration)}
              format={(size) => durationLabel(size * MINUTE_MS)}
            >
              {durationLabel(duration)}
            </Metric>
          )}
          <Metric label="Sets" change={last && sets - last.sets}>
            <CountUp value={sets} />
          </Metric>
          {volume > 0 && (
            <Metric
              label={`Volume (${unit})`}
              change={last && last.volume > 0 ? volume - last.volume : undefined}
            >
              <CountUp value={volume} />
            </Metric>
          )}
          {reps > 0 && (
            <Metric label="Reps" change={last && reps - last.reps}>
              <CountUp value={reps} />
            </Metric>
          )}
        </dl>
        <p className="muted summary-hint">
          {last && `Compared with ${shortDateLabel(last.date)}, the last time you did this workout. `}
          {volume > 0 && 'Volume is weight × reps, as logged.'}
        </p>
      </section>

      {bests.length > 0 && (
        <section className="group summary-bests" aria-labelledby="bests-title">
          <h2 id="bests-title" className="section-title">
            {plural(bests.length, 'new best', 'new bests')}
          </h2>
          <ul className="items">
            {bests.map(({ id, name, top }) => (
              <li key={id}>
                <span className="item-name">{name}</span>
                <span className="item-amount">{top}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="group" aria-labelledby="exercises-title">
        <h2 id="exercises-title" className="section-title">
          Each exercise against last time
        </h2>
        <ul className="items">
          {done.map(({ id, name, sets, change }) => (
            <li key={id}>
              <span className="item-name">
                {name}
                <span className="muted summary-sets">{sets}</span>
              </span>
              <span className={change.startsWith('+') ? 'item-amount summary-up' : 'item-amount summary-level'}>
                {change}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {muscles.length > 0 && (
        <section className="group" aria-labelledby="muscles-title">
          <h2 id="muscles-title" className="section-title">
            Sets per muscle
          </h2>
          <ul className="summary-muscles">
            {muscles.map(([muscle, count]) => (
              <li key={muscle}>
                <span>{muscle}</span>
                <span className="summary-track" aria-hidden="true">
                  <span className="muscle-bar muscle-this" style={{ width: `${(count / muscles[0][1]) * 100}%` }} />
                </span>
                <span className="summary-count">{count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <a className="btn btn-primary btn-block btn-large" href="#/workout" onClick={ignoreDoubleTap}>
        Done
      </a>
      <a className="btn btn-block" href={`#/history/${id}`} onClick={ignoreDoubleTap}>
        View or edit sets
      </a>
    </>
  )
}

function Metric({
  label,
  change,
  format = (size) => size.toLocaleString(),
  children,
}: {
  label: string
  /** Against the last time. Missing when there is nothing to compare with. */
  change?: number
  format?: (size: number) => string
  children: ReactNode
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <span className="num">{children}</span>
        {change !== undefined && (
          <span className="metric-change">{change === 0 ? 'Same' : `${change > 0 ? '+' : '−'}${format(Math.abs(change))}`}</span>
        )}
      </dd>
    </div>
  )
}
