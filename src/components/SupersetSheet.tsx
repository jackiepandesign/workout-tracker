import { plural } from '../domain/labels'
import { countSets, supersetWith } from '../domain/workout'
import type { StoredExercise } from '../types'
import { ignoreDoubleTap } from './doubleTap'
import Sheet from './Sheet'

/** Which exercises of the workout to do in turn with one of them. Every choice closes it. */
export default function SupersetSheet({
  exercises,
  labels,
  id,
  onSet,
  onEnd,
  onClose,
}: {
  exercises: StoredExercise[]
  labels: string[]
  /** The exercise it is opened from. */
  id: string
  onSet: (otherId: string, together: boolean) => void
  onEnd: () => void
  onClose: () => void
}) {
  const index = exercises.findIndex((e) => e.id === id)
  const members = supersetWith(exercises, id)
  // The ones right after it first, as they are the likeliest.
  const others = [...exercises.slice(index + 1), ...exercises.slice(0, index)]

  return (
    <Sheet title="Superset" onClose={onClose}>
      <p className="muted">Do {labels[index]} in turn with:</p>
      <ul className="list">
        {others.map((other) => {
          const { done, notDone } = countSets([other])
          const isIn = members.includes(other)
          return (
            <li key={other.id}>
              <button
                type="button"
                className="list-item superset-choice"
                aria-pressed={isIn}
                onClick={(event) => {
                  ignoreDoubleTap(event)
                  onSet(other.id, !isIn)
                }}
              >
                <span>
                  <span className="list-title">{labels[exercises.indexOf(other)]}</span>{' '}
                  <span className="muted">
                    {done} of {plural(done + notDone, 'set', 'sets')} done
                  </span>
                </span>
                {isIn && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {members.length > 0 && (
        <button
          type="button"
          className="btn btn-block"
          onClick={(event) => {
            ignoreDoubleTap(event)
            onEnd()
          }}
        >
          End superset
        </button>
      )}
    </Sheet>
  )
}
