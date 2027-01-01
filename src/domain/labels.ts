import type { SetEntry, Unit, Workout } from '../types'
import type { Measure } from './stats'
import { convert } from './units'

/** One label per exercise, numbered from its second appearance so that button names stay unique. */
export function exerciseLabels(exerciseIds: string[], names: Map<string, string>): string[] {
  return exerciseIds.map((id, index) => {
    const name = names.get(id) ?? 'Unknown exercise'
    const nth = exerciseIds.slice(0, index + 1).filter((other) => other === id).length
    return nth > 1 ? `${name} (${nth})` : name
  })
}

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** A weight with its unit, reps or a time alone: "145 lb", "9 reps", "1:30". */
export const measureLabel = (value: number, measure: Measure, unit: Unit) => {
  if (measure === 'time') return clockLabel(value)
  return measure === 'weight' ? `${value} ${unit}` : plural(value, 'rep', 'reps')
}

/** "145 lb × 6", or "9 reps" without weight. The weight is already in the unit given. */
export const setLabel = (weight: number, reps: number, unit: Unit) =>
  weight > 0 ? `${weight} ${unit} × ${reps}` : plural(reps, 'rep', 'reps')

/**
 * One session in a line, with the unit after each weight: "145 lb × 5, 6", "135 lb × 8, 145 lb × 5" when weights
 * differ, "9, 7 reps" without weight, or "1:00, 0:45" for a timed exercise.
 */
export function sessionLabel(sets: SetEntry[], unit: Unit, timed = false): string {
  if (timed) return timesLabel(sets)
  const weights = sets.map((s) => convert(s.weight, s.unit, unit))
  if (weights.some((weight) => weight !== weights[0])) {
    return sets.map((s, i) => setLabel(weights[i], s.reps, unit)).join(', ')
  }
  const reps = sets.map((s) => s.reps)
  if (weights[0] > 0) return `${weights[0]} ${unit} × ${reps.join(', ')}`
  return reps.length === 1 ? plural(reps[0], 'rep', 'reps') : `${reps.join(', ')} reps`
}

// Dates and times follow the device's locale.
export const dateLabel = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

const LONG_AGO_MS = 300 * 24 * 60 * 60_000

/** "Dec 24", with the year once it is long enough ago to be unclear. */
export const shortDateLabel = (time: number) =>
  new Date(time).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(Date.now() - time > LONG_AGO_MS && { year: 'numeric' }),
  })

/** "Thursday, December 24". */
export const dayLabel = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

/** "December 2026". */
export const monthLabel = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

/** "Thu". */
export const weekdayLabel = (time: number) => new Date(time).toLocaleDateString(undefined, { weekday: 'short' })

export const timeLabel = (time: number) =>
  new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** "45 min" or "1 h 5 min". Never "0 min". */
export function durationLabel(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  const hours = Math.floor(minutes / 60)
  if (hours === 0) return `${minutes} min`
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`
}

const LONGEST_WORKOUT_MS = 6 * 60 * 60_000

/** How long a finished workout took; undefined if unknown, or so long that it must have been left open. */
export function workoutDuration({ startedAt, finishedAt }: Workout): string | undefined {
  if (finishedAt === undefined || finishedAt - startedAt > LONGEST_WORKOUT_MS) return undefined
  return durationLabel(finishedAt - startedAt)
}

/** Seconds as m:ss, such as "1:30". */
export const clockLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** The duration of a set of a timed exercise. */
export const timeOfSet = (set: SetEntry) => clockLabel(set.seconds ?? 0)

/** The durations of a timed exercise's sets: "1:00, 1:00, 0:45". */
export const timesLabel = (sets: SetEntry[]) => sets.map(timeOfSet).join(', ')
