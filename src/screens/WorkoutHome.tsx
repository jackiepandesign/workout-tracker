import { useLiveQuery } from 'dexie-react-hooks'
import { useId, useState, type MouseEvent } from 'react'
import { ignoreDoubleTap } from '../components/doubleTap'
import SaveError from '../components/SaveError'
import WeekStrip from '../components/WeekStrip'
import { db } from '../data/db'
import { startWorkout } from '../data/store'
import { doneWorkouts, firstWeekday, isBehind, lastDone, nextRoutine, sortRoutines, targetOf } from '../domain/coach'
import { clockLabel, exerciseLabels, plural, shortDateLabel } from '../domain/labels'
import { sessions } from '../domain/stats'
import { countSets, isTimed, setsOfEntry } from '../domain/workout'
import { navigate } from '../router'
import type { Exercise, Routine, Workout } from '../types'
import { useToday } from '../useToday'

export default function WorkoutHome() {
  const [failed, setFailed] = useState(false)
  const today = useToday()
  const data = useLiveQuery(async () => {
    // Read together, so that a workout being finished is never missing from both.
    const workouts = await db.workouts.toArray()
    return {
      active: workouts.find((w) => w.status === 'active'),
      done: doneWorkouts(workouts),
      routines: sortRoutines(await db.routines.toArray()),
      exercises: new Map((await db.exercises.toArray()).map((e) => [e.id, e])),
    }
  })

  async function start(routineId?: string) {
    try {
      await startWorkout(routineId)
      navigate('/workout/active')
    } catch (e) {
      console.error(e)
      setFailed(true)
    }
  }

  /** The second tap of a double tap would land on the logging screen. */
  const tapStart = (event: MouseEvent, routineId?: string) => ignoreDoubleTap(event, start(routineId))

  function content({ active, done, routines, exercises }: NonNullable<typeof data>) {
    const next = active ? null : nextRoutine(routines, done)
    const others = routines.filter((r) => r !== next)
    const details = (routine: Routine) => ({
      items: itemLabels(routine, exercises, done),
      lastDoneAt: lastDone(routine, routines, done),
    })

    const newRoutine = (primary = false) => (
      <a className={primary ? 'btn btn-primary btn-block btn-large' : 'btn btn-block'} href="#/routine/new">
        New routine
      </a>
    )
    const startEmpty = (
      <button type="button" className="btn btn-block" onClick={(event) => tapStart(event)}>
        Start empty workout
      </button>
    )
    const noRoutines = routines.length === 0 && (
      <p className="muted">No routines yet. Save the exercises you do together and start them in one tap.</p>
    )

    return (
      <>
        {active && <ActiveCard workout={active} />}
        {next && (
          <NextCard key={next.id} routine={next} {...details(next)} onStart={(event) => tapStart(event, next.id)} />
        )}
        {!active && !next && (
          <div className="card">
            {noRoutines}
            {newRoutine(true)}
            {startEmpty}
          </div>
        )}

        <WeekStrip workouts={done} today={today} firstDay={firstWeekday()} />

        {others.length > 0 && (
          <section className="group" aria-labelledby="routines-title">
            <h2 id="routines-title" className="section-title">
              {active ? 'Routines' : 'Other routines'}
            </h2>
            <ul className="list">
              {others.map((routine) => (
                <RoutineRow
                  key={routine.id}
                  routine={routine}
                  details={() => details(routine)}
                  onStart={active ? undefined : (event) => tapStart(event, routine.id)}
                />
              ))}
            </ul>
          </section>
        )}

        {(active || next) && (
          <div className="group">
            {noRoutines}
            {!active && startEmpty}
            {newRoutine()}
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <h1 className="page-title page-title-quiet">Workout</h1>
      {failed && (
        <SaveError text="The workout could not be started. Try again." onDismiss={() => setFailed(false)} />
      )}
      {/* Nothing until loaded, so that Start never flashes up during an active workout. */}
      {data && content(data)}
    </>
  )
}

interface Item {
  name: string
  /** "4 × 12", "3 × 0:45", or "3 sets" when no target is known. */
  amount: string
}

function itemLabels({ items }: Routine, exercises: Map<string, Exercise>, done: Workout[]): Item[] {
  const names = exerciseLabels(
    items.map((item) => item.exerciseId),
    new Map(Array.from(exercises.values(), (e) => [e.id, e.name])),
  )
  return items.map(({ exerciseId, targetSets, targetReps }, i) => {
    const history = sessions(done, exerciseId)
    const timed = isTimed(exercises.get(exerciseId), history.flatMap((session) => session.sets))
    const last = history.at(-1)
    const lastWorkout = done.find((w) => w.id === last?.id)
    const isSame = (item: Routine['items'][number]) => item.exerciseId === exerciseId
    // Done twice in a workout, the target found in it can be that of the other entry.
    const isOfOther =
      (timed || targetReps === undefined) &&
      last !== undefined &&
      lastWorkout !== undefined &&
      items.filter(isSame).length > 1 &&
      isBehind(setsOfEntry(lastWorkout, exerciseId, items.slice(0, i).filter(isSame).length).sets, last.sets, timed)
    const target = isOfOther ? null : targetOf(history, targetReps, timed, Date.now())
    return {
      name: names[i],
      amount:
        target === null ? plural(targetSets, 'set', 'sets') : `${targetSets} × ${timed ? clockLabel(target) : target}`,
    }
  })
}

function ActiveCard({ workout: { name, routineId, exercises } }: { workout: Workout }) {
  const { done, notDone } = countSets(exercises)
  const total = done + notDone
  return (
    <section className="card" aria-label="Workout in progress">
      <a className="btn btn-primary btn-block btn-large" href="#/workout/active" onClick={ignoreDoubleTap}>
        {/* An empty workout is just called "Workout". */}
        Resume {routineId === undefined && name === 'Workout' ? 'workout' : name}
      </a>
      <p className="active-progress">
        {total === 0 ? 'No sets yet' : `${done} of ${plural(total, 'set', 'sets')} done`}
      </p>
      <p className="muted">Finish or discard it to start another.</p>
    </section>
  )
}

interface Details {
  items: Item[]
  lastDoneAt?: number
}

function NextCard({
  routine: { id, name },
  items,
  lastDoneAt,
  onStart,
}: Details & { routine: Routine; onStart: (event: MouseEvent) => void }) {
  return (
    <section className="next" aria-labelledby="next-title">
      <div className="next-head">
        <div className="next-heading">
          <h2 id="next-title" className="next-title">
            <span className="next-kicker">Next up:</span> {name}
          </h2>
          <LastDone at={lastDoneAt} />
        </div>
        <a className="btn btn-ghost next-edit" href={`#/routine/${id}`} aria-label={`Edit ${name}`}>
          Edit
        </a>
      </div>
      {/* Above the exercises, so that it is in view however many there are. */}
      <button
        type="button"
        className="btn btn-primary btn-block btn-large"
        aria-label={`Start ${name}`}
        onClick={onStart}
      >
        Start
      </button>
      <ItemList items={items} />
    </section>
  )
}

function RoutineRow({
  routine: { id, name },
  details,
  onStart,
}: {
  routine: Routine
  /** Worked out only when the row is open. */
  details: () => Details
  /** Missing when it cannot be started. */
  onStart?: (event: MouseEvent) => void
}) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const { items, lastDoneAt } = open ? details() : { items: [] }

  return (
    <li>
      <h3 className="routine-heading">
        <button
          type="button"
          className="list-item"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          onClick={(event) => {
            ignoreDoubleTap(event)
            setOpen(!open)
          }}
        >
          <span className="list-title">{name}</span>
          <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </h3>
      {open && (
        <div id={detailsId} className="routine-details">
          <LastDone at={lastDoneAt} />
          <ItemList items={items} />
          <div className="actions">
            {onStart && (
              <button type="button" className="btn" aria-label={`Start ${name}`} onClick={onStart}>
                Start
              </button>
            )}
            <a className="btn" href={`#/routine/${id}`} aria-label={`Edit ${name}`}>
              Edit
            </a>
          </div>
        </div>
      )}
    </li>
  )
}

const LastDone = ({ at }: { at?: number }) =>
  at === undefined ? null : <p className="muted">Last done {shortDateLabel(at)}</p>

const ItemList = ({ items }: { items: Item[] }) => (
  <ul className="items">
    {items.map(({ name, amount }, i) => (
      <li key={i}>
        <span className="item-name">{name}</span>
        <span className="item-amount">{amount}</span>
      </li>
    ))}
  </ul>
)
