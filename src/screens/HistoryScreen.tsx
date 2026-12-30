import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import { dateLabel, durationLabel, plural } from '../domain/labels'

export default function HistoryScreen() {
  // Newest first.
  const workouts = useLiveQuery(() =>
    db.workouts
      .orderBy('startedAt')
      .reverse()
      .filter((w) => w.status === 'finished')
      .toArray(),
  )

  return (
    <>
      <h1 className="page-title">History</h1>
      {workouts?.length === 0 && (
        <p className="muted">No finished workouts yet. Finish a workout and it shows up here.</p>
      )}
      {workouts && workouts.length > 0 && (
        <ul className="list">
          {workouts.map((w) => (
            <li key={w.id}>
              <a className="list-item list-item-stack" href={`#/history/${w.id}`}>
                <span className="list-title">{w.name}</span>
                <span className="muted">{dateLabel(w.startedAt)}</span>
                <span className="muted">
                  {w.finishedAt !== undefined && `${durationLabel(w.finishedAt - w.startedAt)} · `}
                  {plural(w.exercises.flatMap((e) => e.sets).length, 'set', 'sets')}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
