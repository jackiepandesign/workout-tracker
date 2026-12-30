import type { SetEntry, Unit, Workout } from '../types'
import { convert } from './units'

const DEFAULT_REPS = 8

export function prefillSets(previous: SetEntry[] | undefined, count: number, unit: Unit): SetEntry[] {
  return Array.from({ length: count }, (_, i) => {
    const source = previous?.[i] ?? previous?.at(-1)
    return {
      weight: source ? convert(source.weight, source.unit, unit) : 0,
      unit,
      reps: source?.reps ?? DEFAULT_REPS,
      done: false,
    }
  })
}

export function finishWorkout(w: Workout, now: number): Workout | null {
  const exercises = w.exercises
    .map(e => ({ ...e, sets: e.sets.filter(s => s.done) }))
    .filter(e => e.sets.length > 0)
  if (exercises.length === 0) return null

  const { restEndsAt: _, ...rest } = w
  return { ...rest, status: 'finished', finishedAt: now, exercises }
}
