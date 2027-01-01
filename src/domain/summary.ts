import type { Exercise, SetEntry, Unit, Workout } from '../types'
import { beatsBest, doneWorkouts } from './coach'
import { clockLabel, plural, sessionLabel } from './labels'
import { compareSets, measureOf, sessions, topSet, type Measure } from './stats'
import { convert, LB_PER_KG, realWeight } from './units'
import { isTimed, nameKey } from './workout'

/** What an empty workout is called; two of them have nothing to do with each other. */
const EMPTY_NAME = 'workout'

interface Totals {
  sets: number
  reps: number
  /** Weight times reps of every set, as logged, in the unit asked for. */
  volume: number
}

export interface ExerciseSummary {
  id: string
  name: string
  /** "145 lb × 6, 6, 5". */
  sets: string
  /** The best set against the best set of the last time: "+5 lb", "−1 rep", "Same"; "First time" without one. */
  change: string
  /** The best set beat everything done before. */
  isBest: boolean
  /** The best set alone: "145 lb × 6". */
  top: string
}

export interface WorkoutSummary extends Totals {
  exercises: ExerciseSummary[]
  /** Sets per muscle, most first. */
  muscles: [muscle: string, sets: number][]
  /** The last time the same workout was done. */
  last?: Totals & { date: number; durationMs?: number }
}

function totals(workout: Workout, unit: Unit): Totals {
  const sets = workout.exercises.flatMap((e) => e.sets.filter((s) => s.done))
  const volume = sets.reduce((sum, s) => {
    const weight = s.unit === unit ? s.weight : unit === 'lb' ? realWeight(s) : s.weight / LB_PER_KG
    return sum + weight * s.reps
  }, 0)
  return { sets: sets.length, reps: sets.reduce((sum, s) => sum + s.reps, 0), volume: Math.round(volume) }
}

const signed = (value: number, label: (size: number) => string) =>
  `${value > 0 ? '+' : '−'}${label(Math.abs(value))}`

function changeSince(measure: Measure, top: SetEntry, before: SetEntry, unit: Unit): string {
  if (compareSets(measure, top, before) === 0) return 'Same'
  if (measure === 'time') return signed((top.seconds ?? 0) - (before.seconds ?? 0), clockLabel)
  if (measure === 'weight') {
    const difference = convert(top.weight, top.unit, unit) - convert(before.weight, before.unit, unit)
    // Rounded, because 72.6 − 70.1 is not quite 2.5.
    if (difference !== 0) return signed(Math.round(difference * 100) / 100, (size) => `${size} ${unit}`)
  }
  const reps = top.reps - before.reps
  return reps === 0 ? 'Same' : signed(reps, (size) => plural(size, 'rep', 'reps'))
}

/** What a finished workout came to, against what was done before it. Later workouts change nothing. */
export function summarizeWorkout(
  workout: Workout,
  workouts: Workout[],
  exercises: Map<string, Exercise>,
  unit: Unit,
): WorkoutSummary {
  const earlier = doneWorkouts(workouts).filter((w) => w.startedAt < workout.startedAt)
  const name = nameKey(workout.name)
  const last = earlier.find(
    (w) =>
      (workout.routineId !== undefined && w.routineId === workout.routineId) ||
      (name !== EMPTY_NAME && nameKey(w.name) === name),
  )

  const counts = new Map<string, number>()
  const ids = [...new Set(workout.exercises.map((e) => e.exerciseId))]
  const summaries = ids.flatMap((id): ExerciseSummary[] => {
    const exercise = exercises.get(id)
    const sets = workout.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.filter((s) => s.done))
    if (sets.length === 0) return []
    if (exercise) counts.set(exercise.muscle, (counts.get(exercise.muscle) ?? 0) + sets.length)

    const timed = isTimed(exercise, sets)
    const before = sessions(earlier, id).at(-1)?.sets
    const measure = measureOf([...sets, ...(before ?? [])], timed)
    const top = topSet(measure, sets)
    return [
      {
        id,
        name: exercise?.name ?? 'Unknown exercise',
        sets: sessionLabel(sets, unit, timed),
        change: before ? changeSince(measure, top, topSet(measure, before), unit) : 'First time',
        isBest: exercise !== undefined && beatsBest(top, earlier, id, timed),
        top: sessionLabel([top], unit, timed),
      },
    ]
  })

  return {
    ...totals(workout, unit),
    exercises: summaries,
    muscles: [...counts].sort((a, b) => b[1] - a[1]),
    ...(last && {
      last: {
        ...totals(last, unit),
        date: last.startedAt,
        ...(last.finishedAt !== undefined && { durationMs: last.finishedAt - last.startedAt }),
      },
    }),
  }
}
