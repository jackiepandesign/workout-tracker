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

/** "135 × 8, 8, 7", or "135 × 8, 145 × 5" when weights differ, or "8, 8, 7" when there is no weight. */
export function summarizeSets(sets: SetEntry[], unit: Unit): string {
  const weights = sets.map(s => convert(s.weight, s.unit, unit))
  if (weights.some(weight => weight !== weights[0])) {
    return sets.map((s, i) => `${weights[i]} × ${s.reps}`).join(', ')
  }
  const reps = sets.map(s => s.reps).join(', ')
  return weights[0] > 0 ? `${weights[0]} × ${reps}` : reps
}

export function finishWorkout<W extends Workout>(w: W, now: number): W | null {
  const exercises = w.exercises
    .map(e => ({ ...e, sets: e.sets.filter(s => s.done) }))
    .filter(e => e.sets.length > 0)
  if (exercises.length === 0) return null

  const { restEndsAt: _, ...rest } = w
  return { ...rest, status: 'finished', finishedAt: now, exercises } as W
}
