import type { SetEntry, Unit, Workout } from '../types'
import { convert, LB_PER_KG } from './units'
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

function measureOf(history: Session[], timed: boolean): Measure {
  if (timed) return 'time'
  return history.some(session => session.sets.some(s => s.weight > 0)) ? 'weight' : 'reps'
}

// Unrounded, so sets logged in different units compare by their real weight.
const realWeight = (s: SetEntry) => (s.unit === 'kg' ? s.weight * LB_PER_KG : s.weight)

// Positive when a beats b.
function compare(measure: Measure, a: SetEntry, b: SetEntry): number {
  if (measure === 'time') return (a.seconds ?? 0) - (b.seconds ?? 0)
  const byWeight = measure === 'weight' ? realWeight(a) - realWeight(b) : 0
  return byWeight || a.reps - b.reps
}

// The first of equally good sets wins.
function topSet(measure: Measure, sets: SetEntry[]): SetEntry {
  return sets.reduce((best, s) => (compare(measure, s, best) > 0 ? s : best))
}

export function personalBest(
  workouts: Workout[],
  exerciseId: string,
  unit: Unit,
  timed = false,
): { measure: Measure; weight: number; reps: number; seconds?: number; date: number } | null {
  const history = sessions(workouts, exerciseId)
  if (history.length === 0) return null

  const measure = measureOf(history, timed)
  const tops = history.map(({ date, sets }) => ({ date, set: topSet(measure, sets) }))
  // History is oldest first, so a full tie keeps the earliest date.
  const best = tops.reduce((a, b) => (compare(measure, b.set, a.set) > 0 ? b : a))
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
  const measure = measureOf(history, timed)
  const points = history.map(({ date, sets }) => {
    const top = topSet(measure, sets)
    if (measure === 'time') return { date, value: top.seconds ?? 0 }
    return { date, value: measure === 'weight' ? convert(top.weight, top.unit, unit) : top.reps }
  })
  return { measure, points }
}
