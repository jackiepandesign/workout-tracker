import { useId, useMemo, useState } from 'react'
import { midnight, monthStart, weekStart } from '../domain/coach'
import { dayLabel, monthLabel, plural, timeLabel, weekdayLabel } from '../domain/labels'
import type { Workout } from '../types'
import { ignoreDoubleTap } from './doubleTap'

/** One month at a time. A day with one workout opens it; a day with several lists them below its week. */
export default function MonthCalendar({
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
  const titleId = useId()
  const dayListId = useId()
  // Null is the current month, whichever that is by now.
  const [chosen, setChosen] = useState<number | null>(null)
  const [openDay, setOpenDay] = useState<number | null>(null)

  /** By local midnight, earliest first. Again when today changes, as it does with the time zone. */
  const byDay = useMemo(() => {
    const days = new Map<number, Workout[]>()
    for (const workout of [...workouts].sort((a, b) => a.startedAt - b.startedAt)) {
      const day = midnight(workout.startedAt)
      const ofDay = days.get(day)
      if (ofDay) ofDay.push(workout)
      else days.set(day, [workout])
    }
    return days
  }, [workouts, today])

  const current = monthStart(today)
  const [earliest = today] = byDay.keys()
  const first = Math.min(monthStart(earliest), current)
  const month = Math.min(Math.max(chosen ?? current, first), current)
  const nextMonth = monthStart(month, 1)

  const firstWeek = weekStart(month, firstDay)
  const weeks: number[][] = []
  for (let day = firstWeek; day < nextMonth; day = midnight(firstWeek, weeks.length * 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => midnight(day, i)))
  }
  const inMonth = (day: number) => day >= month && day < nextMonth
  const count = weeks.flat().reduce((sum, day) => sum + (inMonth(day) ? (byDay.get(day)?.length ?? 0) : 0), 0)

  function move(months: number) {
    const to = monthStart(month, months)
    setChosen(to === current ? null : to)
    setOpenDay(null)
  }

  const arrow = (label: string, path: string, months: number, atEnd: boolean) => (
    // Not disabled, which would take the focus away from the keyboard at the last step.
    <button
      type="button"
      className="btn btn-icon"
      aria-label={label}
      aria-disabled={atEnd}
      onClick={() => !atEnd && move(months)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  )

  function dayCell(day: number) {
    if (!inMonth(day)) return <td key={day} />
    const isToday = day === today
    const ofDay = byDay.get(day) ?? []
    const name = `${dayLabel(day)}${isToday ? ', today' : ''}, ${plural(ofDay.length, 'workout', 'workouts')}`
    const number = <span className="day-number">{new Date(day).getDate()}</span>
    return (
      <td key={day} className={isToday ? 'month-today' : undefined}>
        {ofDay.length === 0 && (
          <span className="day">
            {number}
            {isToday && <span className="visually-hidden">today</span>}
          </span>
        )}
        {ofDay.length === 1 && (
          <a className="day day-done" href={`#/history/${ofDay[0].id}`} aria-label={name} onClick={ignoreDoubleTap}>
            {number}
          </a>
        )}
        {ofDay.length > 1 && (
          <button
            type="button"
            className="day day-done"
            aria-label={name}
            aria-expanded={day === openDay}
            aria-controls={day === openDay ? dayListId : undefined}
            onClick={(event) => {
              ignoreDoubleTap(event)
              setOpenDay(day === openDay ? null : day)
            }}
          >
            {number}
            <span className="day-count">×{ofDay.length}</span>
          </button>
        )}
      </td>
    )
  }

  function dayList(day: number) {
    const ofDay = byDay.get(day) ?? []
    return (
      ofDay.length > 1 && (
        <tr>
          <td colSpan={7} className="day-workouts">
            <ul id={dayListId} className="list" aria-label={dayLabel(day)}>
              {ofDay.map(({ id, name, startedAt, finishedAt }) => (
                <li key={id}>
                  <a className="list-item" href={`#/history/${id}`} onClick={ignoreDoubleTap}>
                    <span className="list-title">{name}</span>
                    {/* Without a finish time it was logged by date alone, so its start time says nothing. */}
                    {finishedAt !== undefined && <span className="list-mark">{timeLabel(startedAt)}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )
    )
  }

  return (
    <section className="group" aria-labelledby={titleId}>
      <div className="month-head">
        <div className="month-heading" aria-live="polite">
          <h2 id={titleId} className="card-title">
            {monthLabel(month)}
          </h2>
          <p className="muted">{count === 0 ? 'No workouts' : plural(count, 'workout', 'workouts')}</p>
        </div>
        {arrow('Previous month', 'M15 6l-6 6 6 6', -1, month === first)}
        {arrow('Next month', 'M9 6l6 6-6 6', 1, month === current)}
      </div>
      <table className="month" aria-labelledby={titleId}>
        <thead>
          <tr>
            {weeks[0].map((day) => (
              <th key={day} scope="col">
                {weekdayLabel(day)}
              </th>
            ))}
          </tr>
        </thead>
        {weeks.map((week) => (
          <tbody key={week[0]}>
            <tr>{week.map(dayCell)}</tr>
            {openDay !== null && week.includes(openDay) && inMonth(openDay) && dayList(openDay)}
          </tbody>
        ))}
      </table>
    </section>
  )
}
