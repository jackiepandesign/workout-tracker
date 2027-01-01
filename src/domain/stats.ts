import type { SetEntry, Unit, Workout } from '../types'
import { compareWeights, convert } from './units'
import { joinNotes } from './workout'

export type Measure = 'weight' | 'reps' | 'time'

interface Session {
  /** The workout's id. */
  id: string
  date: number
  sets: SetEntry[]
  /** The different notes of those sets; '' when there are none. */
  notes: string
}

/** The done sets of one exercise in each finished workout that has any, oldest first. */
export function sessions(workouts: Workout[], exerciseId: string): Session[] {
  return workouts
    .filter(w => w.status === 'finished')
    .map(w => {
      const exercises = w.exercises.filter(e => e.exerciseId === exerciseId && e.sets.some(s => s.done))
      return {
        id: w.id,
        date: w.startedAt,
        sets: exercises.flatMap(e => e.sets.filter(s => s.done)),
        notes: joinNotes(exercises),
      }
    })
    .filter(session => session.sets.length > 0)
    .sort((a, b) => a.date - b.date)
}

export function measureOf(sets: SetEntry[], timed: boolean): Measure {
  if (timed) return 'time'
  return sets.some(s => s.weight > 0) ? 'weight' : 'reps'
}

/** Whether the set can be a best. One without a rep or a second was tried, not done. */
export const canBeBest = (s: SetEntry, timed: boolean): boolean => (timed ? (s.seconds ?? 0) : s.reps) > 0

/** Positive when a beats b. */
export function compareSets(measure: Measure, a: SetEntry, b: SetEntry): number {
  if (measure === 'time') return (a.seconds ?? 0) - (b.seconds ?? 0)
  const byWeight = measure === 'weight' ? compareWeights(a, b) : 0
  return byWeight || a.reps - b.reps
}

/** The first of equally good sets wins. */
export function topSet(measure: Measure, sets: SetEntry[]): SetEntry {
  return sets.reduce((best, s) => (compareSets(measure, s, best) > 0 ? s : best))
}

export function personalBest(
  workouts: Workout[],
  exerciseId: string,
  unit: Unit,
  timed = false,
): { measure: Measure; weight: number; reps: number; seconds?: number; date: number } | null {
  const history = sessions(workouts, exerciseId)
    .map(({ date, sets }) => ({ date, sets: sets.filter(s => canBeBest(s, timed)) }))
    .filter(({ sets }) => sets.length > 0)
  if (history.length === 0) return null

  const measure = measureOf(history.flatMap(session => session.sets), timed)
  const tops = history.map(({ date, sets }) => ({ date, set: topSet(measure, sets) }))
  // History is oldest first, so a full tie keeps the earliest date.
  const best = tops.reduce((a, b) => (compareSets(measure, b.set, a.set) > 0 ? b : a))
  const { weight, reps, seconds } = best.set
  return { measure, weight: convert(weight, best.set.unit, unit), reps, seconds, date: best.date }
}

export function progress(
  workouts: Workout[],
  exerciseId: string,
  unit: Unit,
  timed = false,
): { measure: Measure; points: { date: number; value: number }[] } {
  const history = sessions(workouts, exerciseId)
  const measure = measureOf(history.flatMap(session => session.sets), timed)
  const points = history.map(({ date, sets }) => {
    const top = topSet(measure, sets)
    if (measure === 'time') return { date, value: top.seconds ?? 0 }
    return { date, value: measure === 'weight' ? convert(top.weight, top.unit, unit) : top.reps }
  })
  return { measure, points }
}
