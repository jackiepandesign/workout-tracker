import type { Exercise, Routine, SetEntry, Unit, Workout } from '../types'
import { canBeBest, compareSets, measureOf, topSet } from './stats'
import { compareWeights, convert, realWeight, roundingBetween, SECONDS_STEP, step, WEIGHT_STEP } from './units'
import { countSets, isTimed, MAX_SECONDS, nameKey } from './workout'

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

/**
 * The reps done most often, on a tie the ones done first. Sets with less than half the reps of the best one are left
 * out, as failed or only tried. Null when none has any reps.
 */
function usualReps(sets: SetEntry[]): number | null {
  const best = Math.max(...sets.map((s) => s.reps))
  if (best === 0) return null
  const counts = new Map<number, number>()
  for (const { reps } of sets) if (reps * 2 >= best) counts.set(reps, (counts.get(reps) ?? 0) + 1)
  // In the order done, which sorting keeps on a tie.
  return [...counts].sort(([, timesA], [, timesB]) => timesB - timesA)[0][0]
}

const heaviestSet = (sets: SetEntry[]) => sets.reduce((a, b) => (compareWeights(b, a) > 0 ? b : a))

/** The sets at the working weight, which is the heaviest of the session. */
function workingSets(sets: SetEntry[]): SetEntry[] {
  const heaviest = heaviestSet(sets)
  return sets.filter((s) => compareWeights(s, heaviest) === 0)
}

/** Whether the weight went up by no more than one step or 10% of the earlier one, whichever is larger. */
function isSmallRise(from: SetEntry, to: SetEntry): boolean {
  const rise = compareWeights(to, from)
  const oneStep = realWeight({ weight: WEIGHT_STEP[to.unit], unit: to.unit })
  // The small margin keeps rounding errors from tipping an exact step over.
  const margin = roundingBetween(from, to) + 1e-6
  return rise > 0 && rise <= Math.max(oneStep, realWeight(from) / 10) + margin
}

/**
 * The target when the routine has none: the usual reps in the first of the latest sessions in a row at one working
 * weight. Not in the last session, where following the advice to do more reps would raise the target each time. After
 * a small rise the target from before still holds if it is higher, so that falling reps never ask for more weight. Null
 * when no set that counts has any reps.
 */
function targetFromHistory(history: { sets: SetEntry[] }[]): number | null {
  let run: { top: SetEntry; target: number | null } | undefined
  for (const { sets } of history) {
    const working = workingSets(sets)
    const top = working[0]
    if (run && run.target !== null && compareWeights(top, run.top) === 0) continue
    const before = run && isSmallRise(run.top, top) ? run.target : null
    run = { top, target: Math.max(usualReps(working) ?? 0, before ?? 0) || null }
  }
  return run?.target ?? null
}

/** Whether one step is more than 10% of the weight. The margin keeps rounding errors from tipping exactly 10% over. */
const isLargeStep = (unit: Unit, heaviest: SetEntry) =>
  realWeight({ weight: WEIGHT_STEP[unit], unit }) * 10 > realWeight(heaviest) * (1 + 1e-9)

/**
 * Whether the sets of one entry fall short of the best in its session, when a workout has an exercise more than once.
 * The advice and target, which go by the best sets, are then about another entry. With weight, only that counts.
 */
export function isBehind(entry: SetEntry[], session: SetEntry[], timed: boolean): boolean {
  if (entry.length === 0 || session.length === 0) return false
  const measure = measureOf(session, timed)
  const [own, best] = [topSet(measure, entry), topSet(measure, session)]
  return (measure === 'weight' ? compareWeights(own, best) : compareSets(measure, own, best)) < 0
}

type DatedSets = { date: number; sets: SetEntry[] }

/** The sessions with sets. None when the last is too long ago to go by. */
function recentSessions(history: DatedSets[], now: number): DatedSets[] {
  const logged = history.filter((session) => session.sets.length > 0)
  const last = logged.at(-1)
  return last && now - last.date <= LONGEST_BREAK_MS ? logged : []
}

const longestTime = (sets: SetEntry[]) => Math.max(...sets.map((s) => s.seconds ?? 0))

/**
 * The reps to do in each set, or the seconds of a timed exercise: the routine's target, else the one that advise
 * goes by. Null when there is neither. The history is oldest first.
 */
export function targetOf(
  history: DatedSets[],
  targetReps: number | undefined,
  timed: boolean,
  now: number,
): number | null {
  if (!timed && targetReps !== undefined) return targetReps
  const logged = recentSessions(history, now)
  const last = logged.at(-1)
  if (!last) return null
  return timed ? longestTime(last.sets) || null : targetFromHistory(logged)
}

/**
 * Advice from the sessions of an exercise, oldest first. Null without any, when the last is too long ago, when there
 * are no reps to go by, or when the weight is too small to show in the unit.
 */
export function advise(
  history: DatedSets[],
  targetReps: number | undefined,
  timed: boolean,
  unit: Unit,
  now: number,
): Advice | null {
  const logged = recentSessions(history, now)
  const last = logged.at(-1)
  if (!last) return null
  const { sets } = last

  if (timed) {
    const longest = longestTime(sets)
    const allMatch = sets.every((s) => (s.seconds ?? 0) === longest)
    return { kind: 'time', seconds: allMatch ? Math.min(longest + SECONDS_STEP, MAX_SECONDS) : longest }
  }

  const target = targetReps ?? targetFromHistory(logged)
  if (target === null) return null
  const working = workingSets(sets)
  const heaviest = working[0]
  const weight = convert(heaviest.weight, heaviest.unit, unit)
  // Such as half a pound in kg.
  if (weight === 0 && heaviest.weight > 0) return null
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

/** The routines in the order of the rotation: by name, with numbers by their value. */
export const sortRoutines = (routines: Routine[]): Routine[] =>
  [...routines].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

/** The workouts that count: finished, with done sets. Latest first. */
export const doneWorkouts = <W extends Workout>(workouts: W[]): W[] =>
  workouts
    .filter((w) => w.status === 'finished' && countSets(w.exercises).done > 0)
    .sort((a, b) => b.startedAt - a.startedAt)

/** The routine a workout was started from or, when that is gone or unknown, the one with the longest matching name. */
function routineOf({ routineId, name }: Workout, routines: Routine[]): Routine | undefined {
  return (
    routines.find((r) => r.id === routineId) ??
    routines
      .filter((r) => matchesName(name, r.name))
      .sort((a, b) => nameKey(b.name).length - nameKey(a.name).length)[0]
  )
}

/** The routine after the one done last, starting over at the end. The first if none was done yet. */
export function nextRoutine(routines: Routine[], workouts: Workout[]): Routine | null {
  const sorted = sortRoutines(routines)
  for (const workout of doneWorkouts(workouts)) {
    const done = routineOf(workout, sorted)
    if (done) return sorted[(sorted.indexOf(done) + 1) % sorted.length]
  }
  return sorted[0] ?? null
}

/** When the latest workout of the routine was started, if it was ever done. Takes all routines, to tell them apart. */
export function lastDone(routine: Routine, routines: Routine[], workouts: Workout[]): number | undefined {
  const sorted = sortRoutines(routines)
  return doneWorkouts(workouts).find((w) => routineOf(w, sorted)?.id === routine.id)?.startedAt
}

/**
 * Whether the set is better than every done set of the exercise in the workouts given. False if there are none.
 * The caller passes the finished workouts and the one the set is in, whatever its status, with that set itself left
 * out. Otherwise an equal set later in the same workout would count as a new best again. Sets without reps or time are
 * never a best and never counted.
 */
export function beatsBest(set: SetEntry, earlier: Workout[], exerciseId: string, timed: boolean): boolean {
  const sets = earlier
    .flatMap((w) => w.exercises)
    .filter((e) => e.exerciseId === exerciseId)
    .flatMap((e) => e.sets.filter((s) => s.done && canBeBest(s, timed)))
  if (sets.length === 0 || !canBeBest(set, timed)) return false
  // The set counts too: the first one with weight beats any number of reps without.
  const measure = measureOf([...sets, set], timed)
  // Each of them, because with rounded conversions two sets can equal a third without equalling each other.
  return sets.every((s) => compareSets(measure, set, s) > 0)
}

/**
 * In how many exercises each finished workout beat everything done in the ones before it, by workout id. Workouts
 * without any are left out. In one pass over the history, where asking beatsBest for each set would take many.
 */
export function newBests(workouts: Workout[], exercises: Exercise[]): Map<string, number> {
  const known = new Map(exercises.map((e) => [e.id, e]))
  const counts = new Map<string, number>()
  const best = new Map<string, SetEntry>()
  // By weight also where there is none yet: equal weights, such as 0, go by reps.
  const beats = (timed: boolean, a: SetEntry, b: SetEntry) => compareSets(timed ? 'time' : 'weight', a, b) > 0

  const oldestFirst = workouts.filter((w) => w.status === 'finished').sort((a, b) => a.startedAt - b.startedAt)
  for (let i = 0; i < oldestFirst.length; ) {
    // Neither of two workouts at the same time is the earlier one.
    const { startedAt } = oldestFirst[i]
    const tops: [exerciseId: string, timed: boolean, top: SetEntry][] = []
    for (; oldestFirst[i]?.startedAt === startedAt; i++) {
      const { id, exercises } = oldestFirst[i]
      const beaten = new Set<string>()
      for (const { exerciseId, sets } of exercises) {
        const exercise = known.get(exerciseId)
        if (!exercise) continue
        const timed = isTimed(exercise, sets)
        const done = sets.filter((s) => s.done && canBeBest(s, timed))
        if (done.length === 0) continue
        const top = topSet(timed ? 'time' : 'weight', done)
        const before = best.get(exerciseId)
        if (before && beats(timed, top, before)) beaten.add(exerciseId)
        tops.push([exerciseId, timed, top])
      }
      if (beaten.size > 0) counts.set(id, beaten.size)
    }
    for (const [exerciseId, timed, top] of tops) {
      const before = best.get(exerciseId)
      if (!before || beats(timed, top, before)) best.set(exerciseId, top)
    }
  }
  return counts
}

/** The first day of the week where the user lives, 0 for Sunday to 6 for Saturday. Follows the locale of the dates. */
export function firstWeekday(tag = Intl.DateTimeFormat().resolvedOptions().locale): number {
  // Browsers have the one or the other, or neither.
  const locale = new Intl.Locale(tag).maximize() as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number }
    weekInfo?: { firstDay: number }
  }
  const info = locale.getWeekInfo?.() ?? locale.weekInfo
  if (info) return info.firstDay % 7
  return locale.language === 'en' && locale.region === 'US' ? 0 : 1
}

/** Local midnight, the given number of days later. By calendar day, because days are not always 24 hours long. */
export function midnight(time: number, daysLater = 0): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + daysLater).getTime()
}

/** Local midnight of the first day of the month, the given number of months later. */
export function monthStart(time: number, monthsLater = 0): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth() + monthsLater, 1).getTime()
}

/** Local midnight at the start of the week. The first day is 0 for Sunday to 6 for Saturday. */
export function weekStart(time: number, firstDay: number): number {
  const daysSince = (new Date(time).getDay() - firstDay + 7) % 7
  return midnight(time, -daysSince)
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
