import { useLiveQuery } from 'dexie-react-hooks'
import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import MonthCalendar, { CURRENT_MONTH } from '../components/MonthCalendar'
import MuscleSets from '../components/MuscleSets'
import { db } from '../data/db'
import { finishedWorkouts } from '../data/store'
import { doneWorkouts, firstWeekday, monthStart, newBests } from '../domain/coach'
import { dateLabel, monthLabel, plural, workoutDuration } from '../domain/labels'
import type { Exercise, Workout } from '../types'
import { useToday } from '../useToday'

/** What was on screen when a workout was opened from here. Not stored: the next start of the app begins afresh. */
let left = { view: CURRENT_MONTH, scroll: 0 }

/** For when the screen is opened anew, and not by going back from a workout. */
export function forgetHistoryView() {
  left = { view: CURRENT_MONTH, scroll: 0 }
}

const page = document.documentElement

export default function HistoryScreen() {
  const data = useLiveQuery(async () => ({
    workouts: await finishedWorkouts(),
    exercises: await db.exercises.toArray(),
  }))

  return (
    <>
      <h1 className="page-title">History</h1>
      {data?.workouts.length === 0 && (
        <p className="muted">No finished workouts yet. Finish a workout and it shows up here.</p>
      )}
      {data && data.workouts.length > 0 && <Progress {...data} />}
    </>
  )
}

/** More than fit on a screen. */
const FIRST_ROWS = 20
/** Of .list-item, so that enough rows are there at once to scroll back to where the user was. */
const LEAST_ROW_HEIGHT = 56

function Progress({ workouts, exercises }: { workouts: Workout[]; exercises: Exercise[] }) {
  const today = useToday()
  const firstDay = firstWeekday()
  const done = useMemo(() => doneWorkouts(workouts), [workouts])
  const [view, setView] = useState(left.view)
  const [scrollAtStart] = useState(left.scroll)
  const now = useRef(left)
  useLayoutEffect(() => {
    now.current = { ...now.current, view }
  }, [view])

  useLayoutEffect(() => {
    if (scrollAtStart > 0) page.scrollTop = scrollAtStart
    const onScroll = () => {
      now.current = { ...now.current, scroll: page.scrollTop }
    }
    window.addEventListener('scroll', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (window.location.hash.startsWith('#/history/')) left = now.current
      else forgetHistoryView()
    }
  }, [scrollAtStart])

  return (
    <div className="history">
      {done.length > 0 && (
        <>
          <MonthCalendar workouts={done} today={today} firstDay={firstDay} view={view} onView={setView} />
          <MuscleSets workouts={done} exercises={exercises} today={today} firstDay={firstDay} />
        </>
      )}
      <WorkoutList
        workouts={workouts}
        exercises={exercises}
        today={today}
        firstRows={FIRST_ROWS + Math.ceil(scrollAtStart / LEAST_ROW_HEIGHT)}
      />
    </div>
  )
}

/** Every finished workout by month, newest first. */
function WorkoutList({
  workouts,
  exercises,
  today,
  firstRows,
}: {
  workouts: Workout[]
  exercises: Exercise[]
  today: number
  firstRows: number
}) {
  const bests = useMemo(() => newBests(workouts, exercises), [workouts, exercises])
  const newestFirst = useMemo(() => [...workouts].sort((a, b) => b.startedAt - a.startedAt), [workouts])
  // The rest of a long list follows once the screen is there, without holding up a tap.
  const shown = useDeferredValue(newestFirst, newestFirst.slice(0, firstRows))
  // Again when today changes, as it does with the time zone.
  const months = useMemo(() => {
    const byMonth = new Map<number, Workout[]>()
    for (const workout of shown) {
      const month = monthStart(workout.startedAt)
      const ofMonth = byMonth.get(month)
      if (ofMonth) ofMonth.push(workout)
      else byMonth.set(month, [workout])
    }
    return [...byMonth]
  }, [shown, today])

  return (
    <section className="history-months" aria-labelledby="all-workouts">
      <h2 id="all-workouts" className="visually-hidden">
        All workouts
      </h2>
      {months.map(([month, ofMonth]) => (
        <div key={month} className="group">
          <h3 id={`month-${month}`} className="section-title">
            {monthLabel(month)}
          </h3>
          <ul className="list" aria-labelledby={`month-${month}`}>
            {ofMonth.map((w) => (
              <WorkoutRow key={w.id} workout={w} bests={bests.get(w.id) ?? 0} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function WorkoutRow({ workout, bests }: { workout: Workout; bests: number }) {
  const sets = workout.exercises.reduce((sum, e) => sum + e.sets.length, 0)
  return (
    <li>
      <a className="list-item list-item-stack" href={`#/history/${workout.id}`}>
        <span className="list-title">{workout.name}</span>
        <span className="muted">{dateLabel(workout.startedAt)}</span>
        <span className="muted">
          {[workoutDuration(workout), plural(sets, 'set', 'sets')].filter(Boolean).join(' · ')}
          {bests > 0 && (
            <>
              {' · '}
              <span className="history-bests">{plural(bests, 'new best', 'new bests')}</span>
            </>
          )}
        </span>
      </a>
    </li>
  )
}
