import { useLayoutEffect, useRef } from 'react'
import { countSets } from '../domain/workout'
import type { StoredExercise } from '../types'
import { ignoreDoubleTap } from './doubleTap'

/** Every exercise of the workout in a row, each one tap away: for supersets, and to skip ahead and come back. */
export default function ExerciseTabs({
  exercises,
  labels,
  currentId,
  onGo,
}: {
  exercises: StoredExercise[]
  labels: string[]
  currentId?: string
  onGo: (id: string) => void
}) {
  const row = useRef<HTMLElement>(null)

  // In the middle, so that the ones before and after it are in view too. Not scrollIntoView, which can move the page.
  useLayoutEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[aria-current]')
    if (tab) row.current!.scrollLeft = tab.offsetLeft - (row.current!.clientWidth - tab.offsetWidth) / 2
  }, [currentId, exercises.length])

  return (
    <nav className="exercise-tabs" aria-label="Exercises" ref={row}>
      {exercises.map((exercise, i) => {
        const { done, notDone } = countSets([exercise])
        const total = done + notDone
        const isCurrent = exercise.id === currentId
        return (
          <button
            key={exercise.id}
            type="button"
            className="exercise-tab"
            aria-current={isCurrent || undefined}
            aria-label={`Go to ${labels[i]}, ${done} of ${total} sets done`}
            onClick={(event) => {
              if (isCurrent) return
              ignoreDoubleTap(event)
              onGo(exercise.id)
            }}
          >
            <span className="exercise-tab-name">{labels[i]}</span>
            {total > 0 && notDone === 0 && (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
          </button>
        )
      })}
    </nav>
  )
}

/** Where you are in the workout: a step for each exercise, filled as its sets are done. The button under it says it. */
export function WorkoutSteps({ exercises, currentId }: { exercises: StoredExercise[]; currentId?: string }) {
  return (
    <div className="workout-steps" aria-hidden="true">
      {exercises.map((exercise) => {
        const { done, notDone } = countSets([exercise])
        return (
          <span
            key={exercise.id}
            className={exercise.id === currentId ? 'workout-step workout-step-current' : 'workout-step'}
          >
            <span style={{ transform: `scaleX(${done + notDone === 0 ? 0 : done / (done + notDone)})` }} />
          </span>
        )
      })}
    </div>
  )
}
