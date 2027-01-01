import { midnight, weekStart } from '../domain/coach'
import { dayLabel, plural } from '../domain/labels'
import type { Workout } from '../types'
import { ignoreDoubleTap } from './doubleTap'

const weekdayLabel = (time: number) => new Date(time).toLocaleDateString(undefined, { weekday: 'short' })

/** The days of this week. Those with workouts open the latest one. */
export default function WeekStrip({
  workouts,
  today,
  firstDay,
}: {
  /** The ones that count, in any order. */
  workouts: Workout[]
  /** Local midnight. */
  today: number
  /** 0 for Sunday to 6 for Saturday. */
  firstDay: number
}) {
  const start = weekStart(today, firstDay)
  const days = Array.from({ length: 7 }, (_, i) => {
    const time = midnight(start, i)
    const end = midnight(start, i + 1)
    const ofDay = workouts.filter((w) => w.startedAt >= time && w.startedAt < end)
    return { time, workouts: ofDay.sort((a, b) => b.startedAt - a.startedAt) }
  })
  const count = days.reduce((sum, day) => sum + day.workouts.length, 0)

  return (
    <section className="group" aria-labelledby="week-title">
      <h2 id="week-title" className="section-title">
        {count === 0 ? 'No workouts yet this week' : `${plural(count, 'workout', 'workouts')} this week`}
      </h2>
      <ol className="week">
        {days.map(({ time, workouts: [latest, ...earlier] }) => {
          const isToday = time === today
          const name = dayLabel(time) + (isToday ? ', today' : '')
          const face = (
            <>
              <span className="day-name">{isToday ? 'Today' : weekdayLabel(time)}</span>
              <span className="day-number">{new Date(time).getDate()}</span>
              {earlier.length > 0 && <span className="day-count">×{earlier.length + 1}</span>}
            </>
          )
          return (
            <li key={time} className={isToday ? 'week-day week-today' : 'week-day'}>
              {latest ? (
                <a
                  className="day day-done"
                  href={`#/history/${latest.id}`}
                  aria-label={`${name}: ${earlier.length > 0 ? `${earlier.length + 1} workouts, latest ${latest.name}` : latest.name}`}
                  onClick={ignoreDoubleTap}
                >
                  {face}
                </a>
              ) : (
                <>
                  <span className="visually-hidden">{name}</span>
                  <span className="day" aria-hidden="true">
                    {face}
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
