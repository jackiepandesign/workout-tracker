import type { Exercise, Routine, SetEntry, Unit, Workout } from '../types'
import { compareSets, measureOf, topSet } from './stats'
import { convert, realWeight, SECONDS_STEP, step, WEIGHT_STEP } from './units'
import { countSets, MAX_SECONDS, nameKey } from './workout'

/** What to aim for next, with the weight in the unit asked for. */
export type Advice =
  | { kind: 'heavier'; weight: number; unit: Unit; reps: number }
  | { kind: 'reps'; weight: number; unit: Unit; reps: number }
  | { kind: 'time'; seconds: number }
  | { kind: 'hold'; weight: number; unit: Unit; reps: number }

const LONGEST_BREAK_MS = 28 * 24 * 60 * 60_000
/** More reps to reach before a step that is large for the weight. */
const REPS_BEFORE_STEP = 3
const REPS_WITHOUT_WEIGHT = 2

/** The reps done most often, the lower number on a tie. At least 1, so that there is something to aim for. */
function usualReps(sets: SetEntry[]): number {
  const counts = new Map<number, number>()
  for (const { reps } of sets) counts.set(reps, (counts.get(reps) ?? 0) + 1)
  const [[reps]] = [...counts].sort(([a, timesA], [b, timesB]) => timesB - timesA || a - b)
  return Math.max(1, reps)
}

const heaviestSet = (sets: SetEntry[]) => sets.reduce((a, b) => (realWeight(b) > realWeight(a) ? b : a))

/** The sets at the working weight, which is the heaviest of the session. */
function workingSets(sets: SetEntry[]): SetEntry[] {
  const weight = realWeight(heaviestSet(sets))
  return sets.filter((s) => realWeight(s) === weight)
}

/**
 * The target when the routine has none: the usual reps in the first of the latest sessions in a row at one working
 * weight. Not in the last session, where following the advice to do more reps would raise the target each time.
 */
function targetFromHistory(history: { sets: SetEntry[] }[]): number {
  const working = history.map(({ sets }) => workingSets(sets))
  const weight = realWeight(working[working.length - 1][0])
  const lastOther = working.findLastIndex(([set]) => realWeight(set) !== weight)
  return usualReps(working[lastOther + 1])
}

/** Whether one step is more than 10% of the weight. The margin keeps rounding errors from tipping exactly 10% over. */
const isLargeStep = (unit: Unit, heaviest: SetEntry) =>
  realWeight({ weight: WEIGHT_STEP[unit], unit }) * 10 > realWeight(heaviest) * (1 + 1e-9)

/** Advice from the sessions of an exercise, oldest first. Null without any, or when the last is too long ago. */
export function advise(
  history: { date: number; sets: SetEntry[] }[],
  targetReps: number | undefined,
  timed: boolean,
  unit: Unit,
  now: number,
): Advice | null {
  const logged = history.filter((session) => session.sets.length > 0)
  const last = logged.at(-1)
  if (!last || now - last.date > LONGEST_BREAK_MS) return null
  const { sets } = last

  if (timed) {
    const durations = sets.map((s) => s.seconds ?? 0)
    const longest = Math.max(...durations)
    const allMatch = durations.every((seconds) => seconds === longest)
    return { kind: 'time', seconds: allMatch ? Math.min(longest + SECONDS_STEP, MAX_SECONDS) : longest }
  }

  const target = targetReps ?? targetFromHistory(logged)
  const working = workingSets(sets)
  const heaviest = working[0]
  const weight = convert(heaviest.weight, heaviest.unit, unit)
  const allReach = (reps: number) => working.every((s) => s.reps >= reps)

  if (heaviest.weight === 0) {
    return allReach(target)
      ? { kind: 'reps', weight, unit, reps: Math.min(...working.map((s) => s.reps)) + REPS_WITHOUT_WEIGHT }
      : { kind: 'hold', weight, unit, reps: target }
  }
  if (working.length < 2 || !allReach(target)) return { kind: 'hold', weight, unit, reps: target }

  const moreReps = target + REPS_BEFORE_STEP
  if (isLargeStep(unit, heaviest) && !allReach(moreReps)) return { kind: 'reps', weight, unit, reps: moreReps }
  return { kind: 'heavier', weight: step(weight, WEIGHT_STEP[unit]), unit, reps: target }
}

/** Whether a workout's name is the routine's, or goes on after it, such as "Day 4: Back" but not "Day 42" for "Day 4". */
function matchesName(workoutName: string, routineName: string): boolean {
  const name = nameKey(workoutName)
  const start = nameKey(routineName)
  return start !== '' && name.startsWith(start) && !/^[\p{L}\p{N}]/u.test(name.slice(start.length))
}

/** The routine after the one done last, by name and starting over at the end. The first if none was done yet. */
export function nextRoutine(routines: Routine[], workouts: Workout[]): Routine | null {
  const sorted = [...routines].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  if (sorted.length === 0) return null
  // The longest matching name first.
  const byLength = [...sorted].sort((a, b) => nameKey(b.name).length - nameKey(a.name).length)

  const latestFirst = workouts
    .filter((w) => w.status === 'finished' && countSets(w.exercises).done > 0)
    .sort((a, b) => b.startedAt - a.startedAt)
  for (const { routineId, name } of latestFirst) {
    const done = sorted.find((r) => r.id === routineId) ?? byLength.find((r) => matchesName(name, r.name))
    if (done) return sorted[(sorted.indexOf(done) + 1) % sorted.length]
  }
  return sorted[0]
}

/**
 * Whether the set is better than every done set of the exercise in the workouts given. False if there are none.
 * The caller passes the finished workouts and the one the set is in, whatever its status, with that set itself left
 * out. Otherwise an equal set later in the same workout would count as a new best again.
 */
export function beatsBest(set: SetEntry, earlier: Workout[], exerciseId: string, timed: boolean): boolean {
  const sets = earlier
    .flatMap((w) => w.exercises)
    .filter((e) => e.exerciseId === exerciseId)
    .flatMap((e) => e.sets.filter((s) => s.done))
  if (sets.length === 0) return false
  // The set counts too: the first one with weight beats any number of reps without.
  const measure = measureOf([...sets, set], timed)
  return compareSets(measure, set, topSet(measure, sets)) > 0
}

/** Local midnight at the start of the week. The first day is 0 for Sunday to 6 for Saturday. */
export function weekStart(time: number, firstDay: number): number {
  const date = new Date(time)
  const daysSince = (date.getDay() - firstDay + 7) % 7
  // By calendar day, because days are not always 24 hours long.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSince).getTime()
}

/** Done sets per muscle in the finished workouts started from `from` up to, but not including, `to`. */
export function setsPerMuscle(
  workouts: Workout[],
  exercises: Exercise[],
  from: number,
  to: number,
): Record<string, number> {
  const muscles = new Map(exercises.map((e) => [e.id, e.muscle]))
  const counts: Record<string, number> = {}
  for (const w of workouts) {
    if (w.status !== 'finished' || w.startedAt < from || w.startedAt >= to) continue
    for (const exercise of w.exercises) {
      const muscle = muscles.get(exercise.exerciseId)
      const { done } = countSets([exercise])
      if (muscle !== undefined && done > 0) counts[muscle] = (counts[muscle] ?? 0) + done
    }
  }
  return counts
}
