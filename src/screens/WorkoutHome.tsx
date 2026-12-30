import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import SaveError from '../components/SaveError'
import { db } from '../data/db'
import { startWorkout } from '../data/store'
import { navigate } from '../router'

export default function WorkoutHome() {
  const [failed, setFailed] = useState(false)
  const data = useLiveQuery(async () => ({
    active: await db.workouts.where('status').equals('active').first(),
    routines: (await db.routines.toArray()).sort((a, b) => a.name.localeCompare(b.name)),
    names: new Map((await db.exercises.toArray()).map((e) => [e.id, e.name])),
  }))

  async function start(routineId?: string) {
    try {
      await startWorkout(routineId)
      navigate('/workout/active')
    } catch (e) {
      console.error(e)
      setFailed(true)
    }
  }

  return (
    <>
      <h1 className="page-title">Workout</h1>
      {failed && (
        <SaveError text="The workout could not be started. Try again." onDismiss={() => setFailed(false)} />
      )}
      {/* Nothing until loaded, so that Start never flashes up during an active workout. */}
      {data && (
        <>
          {data.active ? (
            <a className="btn btn-primary btn-block" href="#/workout/active">
              Resume workout
            </a>
          ) : (
            <button type="button" className="btn btn-primary btn-block" onClick={() => start()}>
              Start empty workout
            </button>
          )}
          <h2 className="section-title">Routines</h2>
          {data.routines.length === 0 && (
            <p className="muted">No routines yet. Save the exercises you do together and start them in one tap.</p>
          )}
          {data.routines.map((routine) => (
            <article key={routine.id} className="card" aria-labelledby={`routine-${routine.id}`}>
              <h3 id={`routine-${routine.id}`} className="card-title">
                {routine.name}
              </h3>
              <ul className="summary muted">
                {routine.items.map(({ exerciseId, targetSets }, i) => (
                  <li key={i}>
                    {data.names.get(exerciseId) ?? 'Unknown exercise'} · {targetSets} {targetSets === 1 ? 'set' : 'sets'}
                  </li>
                ))}
              </ul>
              <div className="actions">
                <a className="btn" href={`#/routine/${routine.id}`} aria-label={`Edit ${routine.name}`}>
                  Edit
                </a>
                {!data.active && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    aria-label={`Start ${routine.name}`}
                    onClick={() => start(routine.id)}
                  >
                    Start
                  </button>
                )}
              </div>
            </article>
          ))}
          <a className="btn btn-block" href="#/routine/new">
            New routine
          </a>
        </>
      )}
    </>
  )
}
