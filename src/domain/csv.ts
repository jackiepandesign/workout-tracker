import type { Exercise, Workout } from '../types'
import { doneWorkouts } from './coach'
import { dayValue, isTimed } from './workout'

const HEADER = [
  'Date',
  'Start time',
  'Duration (min)',
  'Workout',
  'Exercise',
  'Muscle',
  'Set',
  'Weight',
  'Unit',
  'Reps',
  'Seconds',
  'Note',
]

/** Text from the user. A spreadsheet would run one that starts like a formula, so that one gets an apostrophe. */
function text(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

const clock = (time: number) => {
  const date = new Date(time)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** Every done set of the finished workouts, one in a row, oldest first. Weights are as they were logged. */
export function workoutsCsv(workouts: Workout[], exercises: Exercise[]): string {
  const known = new Map(exercises.map((e) => [e.id, e]))
  const rows = doneWorkouts(workouts)
    .reverse()
    .flatMap((workout) => {
      const { startedAt, finishedAt } = workout
      // Without a finish time it was logged by date alone, so its start time says nothing.
      const timing = finishedAt === undefined ? ['', ''] : [clock(startedAt), Math.round((finishedAt - startedAt) / 60_000)]
      // An exercise that is in the workout twice goes on counting.
      const counts = new Map<string, number>()
      return workout.exercises.flatMap(({ exerciseId, note = '', sets }) => {
        const exercise = known.get(exerciseId)
        const timed = isTimed(exercise, sets)
        return sets
          .filter((s) => s.done)
          .map((s) => {
            const number = (counts.get(exerciseId) ?? 0) + 1
            counts.set(exerciseId, number)
            return [
              dayValue(startedAt),
              ...timing,
              text(workout.name),
              text(exercise?.name ?? 'Unknown exercise'),
              text(exercise?.muscle ?? ''),
              number,
              ...(timed ? ['', '', '', s.seconds ?? 0] : [s.weight, s.unit, s.reps, '']),
              text(note),
            ].join(',')
          })
      })
    })
  // The mark at the start tells Excel that the text is UTF-8.
  return `\uFEFF${[HEADER.join(','), ...rows].join('\r\n')}\r\n`
}
