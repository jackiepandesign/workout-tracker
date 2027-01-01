import { useState, type ReactNode } from 'react'
import { plural } from '../domain/labels'
import { countSets } from '../domain/workout'
import type { StoredExercise } from '../types'
import { ignoreDoubleTap } from './doubleTap'
import Question from './Question'
import Sheet from './Sheet'

/** The workout's exercises with their progress, to jump to any, add and remove. */
export default function ExerciseList({
  title,
  exercises,
  labels,
  currentId,
  error,
  children,
  onJump,
  onAdd,
  onRemove,
  onClose,
}: {
  title: string
  exercises: StoredExercise[]
  labels: string[]
  currentId?: string
  /** A message about a failed change. The list covers the page, so it is shown here. */
  error: ReactNode
  /** Shown below the exercises. */
  children: ReactNode
  onJump: (id: string) => void
  onAdd: () => void
  /** The user has confirmed it if the exercise has done sets. Settles when it is saved. */
  onRemove: (id: string) => Promise<unknown> | void
  onClose: () => void
}) {
  const [confirmingId, setConfirmingId] = useState<string>()

  return (
    <Sheet title={title} onClose={onClose}>
      {error}
      {exercises.length > 0 && (
        <ol className="list" aria-label="Exercises">
          {exercises.map((exercise, i) => {
            const { id } = exercise
            const { done, notDone } = countSets([exercise])
            const isCurrent = id === currentId
            return (
              <li key={id}>
                <div className={isCurrent ? 'jump-row jump-row-current' : 'jump-row'}>
                  <button
                    type="button"
                    className="list-item list-item-stack"
                    aria-current={isCurrent || undefined}
                    onClick={(event) => {
                      ignoreDoubleTap(event)
                      onJump(id)
                    }}
                  >
                    <span className="list-title">{labels[i]}</span>{' '}
                    <span className={done > 0 && notDone === 0 ? 'jump-complete' : 'muted'}>
                      {done} of {plural(done + notDone, 'set', 'sets')} done
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon btn-ghost jump-remove"
                    aria-label={`Remove ${labels[i]}`}
                    onClick={(event) => (done > 0 ? setConfirmingId(id) : ignoreDoubleTap(event, onRemove(id)))}
                  >
                    ×
                  </button>
                </div>
                {confirmingId === id && (
                  <Question
                    text={`Remove ${labels[i]} and its ${plural(done, 'done set', 'done sets')}?`}
                    confirm="Yes, remove"
                    cancel="Keep exercise"
                    danger
                    onConfirm={() => {
                      setConfirmingId(undefined)
                      return onRemove(id)
                    }}
                    onCancel={() => setConfirmingId(undefined)}
                  />
                )}
              </li>
            )
          })}
        </ol>
      )}
      <button
        type="button"
        className="btn btn-block"
        onClick={(event) => {
          ignoreDoubleTap(event)
          onAdd()
        }}
      >
        Add exercise
      </button>
      {children}
    </Sheet>
  )
}
