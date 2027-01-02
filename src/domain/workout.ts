import type { Exercise, SetEntry, SetNumbers, StoredExercise, StoredSet, Unit, Workout, WorkoutExercise } from '../types'
import { timesLabel } from './labels'
import { convert } from './units'

const DEFAULT_REPS = 8
const DEFAULT_SECONDS = 30
export const MIN_SECONDS = 5
export const MAX_SECONDS = 3600
export const NOTE_MAX = 200
export const MAX_TARGET_REPS = 100

/** Names that differ only in case or outer spaces count as the same. */
export const nameKey = (name: string) => name.trim().toLowerCase()

/** The note as it is stored; '' when it is blank. */
export const cleanNote = (note: string) => note.trim().slice(0, NOTE_MAX).trimEnd()

/** The different notes, such as "wide grip, paused"; '' when there are none. */
export const joinNotes = (exercises: WorkoutExercise[]) =>
  [...new Set(exercises.flatMap(e => e.note || []))].join(', ')

export function countSets(exercises: WorkoutExercise[]): { done: number; notDone: number } {
  const sets = exercises.flatMap(e => e.sets)
  const done = sets.filter(s => s.done).length
  return { done, notDone: sets.length - done }
}

/** The next exercise with sets left after the given one, starting over at the top. Without one, the first. */
export function nextWithSetsLeft<E extends WorkoutExercise & { id: string }>(exercises: E[], id?: string): E | undefined {
  const start = exercises.findIndex(e => e.id === id) + 1
  return [...exercises.slice(start), ...exercises.slice(0, start)].find(e => countSets([e]).notDone > 0)
}

/**
 * The exercise's sets and different notes in a workout: of one of its entries there, counted from 0, or of all when
 * none is given or there are not that many.
 */
export function setsOfEntry(workout: Workout, exerciseId: string, entry?: number): { sets: SetEntry[]; notes: string } {
  const all = workout.exercises.filter(e => e.exerciseId === exerciseId)
  const exercises = entry !== undefined && all[entry] ? [all[entry]] : all
  return { sets: exercises.flatMap(e => e.sets), notes: joinNotes(exercises) }
}

/** Whether sets are durations. The exercise says so; only when it is missing do its sets have to tell. */
export const isTimed = (exercise: Exercise | undefined, sets: SetEntry[]): boolean =>
  exercise ? exercise.timed === true : sets.some(s => s.seconds !== undefined)

/** A weight below this part of the one before is a warmup or a one-off, and not the weight to go on with. */
const WARMUP_BELOW = 0.75

/** The other exercises of its superset in the order they come after it, round and round. Empty without one. */
export function supersetWith(exercises: StoredExercise[], id: string): StoredExercise[] {
  const index = exercises.findIndex((e) => e.id === id)
  const superset = exercises[index]?.superset
  if (superset === undefined) return []
  return [...exercises.slice(index + 1), ...exercises.slice(0, index)].filter((e) => e.superset === superset)
}

/** How long a timed set has been held, within what can be logged. */
export const heldSeconds = (since: number, now: number): number =>
  Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.floor((now - since) / 1000)))

/** Long enough that a stray tap must not lose it. */
export const isLongHold = (since: number, now: number): boolean => now - since > 10_000

/** Where to go on after a set: the next one of its superset with sets left, or else of the workout. */
export const nextInTurn = (exercises: StoredExercise[], id: string): StoredExercise | undefined =>
  supersetWith(exercises, id).find((e) => countSets([e]).notDone > 0) ?? nextWithSetsLeft(exercises, id)

export const numbersOf = ({ weight, unit, reps, seconds }: SetEntry): SetNumbers => ({
  weight,
  unit,
  reps,
  ...(seconds !== undefined && { seconds }),
})

/**
 * Lets the sets after a done one go on with its numbers, where it was changed by hand. Only those not done and that
 * had the same number: a warmup or a pyramid stays as it is. Without a plan, as in an exercise done for the first time,
 * this goes for reps and time too. With one, a set that came out shorter does not lower the aim of the next.
 */
export function carryOn(sets: StoredSet[], done: StoredSet, hasPlan: boolean, unit: Unit): void {
  const { before } = done
  if (!before) return
  const weightOf = (s: SetNumbers) => convert(s.weight, s.unit, unit)
  if (weightOf(done) < weightOf(before) * WARMUP_BELOW) return
  for (const set of sets.slice(sets.indexOf(done) + 1)) {
    if (set.done || weightOf(set) !== weightOf(before)) continue
    const numbers: Partial<SetNumbers> = {}
    if (weightOf(done) !== weightOf(before)) Object.assign(numbers, { weight: done.weight, unit: done.unit })
    if (!hasPlan && set.reps === before.reps) numbers.reps = done.reps
    if (!hasPlan && set.seconds !== undefined && set.seconds === before.seconds) numbers.seconds = done.seconds
    if (Object.keys(numbers).length === 0) continue
    set.from = { id: done.id, had: numbersOf(set) }
    Object.assign(set, numbers)
    if (set.before) Object.assign(set.before, numbers)
  }
}

/** Gives the sets not done that went on with this one's numbers their own back. True if there were any. */
export function takeBack(sets: StoredSet[], id: string): boolean {
  const followers = sets.filter((s) => !s.done && s.from?.id === id)
  for (const set of followers) {
    const { had } = set.from!
    Object.assign(set, had)
    if (set.before) Object.assign(set.before, { weight: had.weight, unit: had.unit })
    delete set.from
  }
  return followers.length > 0
}

export function prefillSets(
  previous: SetEntry[] | undefined,
  count: number,
  unit: Unit,
  timed = false,
): SetEntry[] {
  return Array.from({ length: count }, (_, i) => {
    const source = previous?.[i] ?? previous?.at(-1)
    if (timed) return { weight: 0, unit, reps: 0, seconds: source?.seconds ?? DEFAULT_SECONDS, done: false }
    return {
      weight: source ? convert(source.weight, source.unit, unit) : 0,
      unit,
      reps: source?.reps ?? DEFAULT_REPS,
      done: false,
    }
  })
}

/** "135 × 8, 8, 7", or "135 × 8, 145 × 5" when weights differ, "8, 8, 7" without weight, or "1:00, 0:45" when timed. */
export function summarizeSets(sets: SetEntry[], unit: Unit, timed = false): string {
  if (timed) return timesLabel(sets)
  const weights = sets.map(s => convert(s.weight, s.unit, unit))
  if (weights.some(weight => weight !== weights[0])) {
    return sets.map((s, i) => `${weights[i]} × ${s.reps}`).join(', ')
  }
  const reps = sets.map(s => s.reps).join(', ')
  return weights[0] > 0 ? `${weights[0]} × ${reps}` : reps
}

/** The local day as a date field has it: "2026-12-08". */
export function dayValue(time: number): string {
  const date = new Date(time)
  const digits = (n: number, length: number) => String(n).padStart(length, '0')
  return `${digits(date.getFullYear(), 4)}-${digits(date.getMonth() + 1, 2)}-${digits(date.getDate(), 2)}`
}

/** The time on another local day, given as in dayValue, at the same time of day. */
export function onDay(time: number, day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(time).setFullYear(year, month - 1, date)
}

/**
 * Moves the workout to another day. It keeps its time of day and how long it took, also over a clock change. Today,
 * one from later in the day than now ends now instead, so that it does not start in the future.
 */
export function moveToDay<W extends Workout>(w: W, day: string, now: number): W {
  let startedAt = onDay(w.startedAt, day)
  if (startedAt > now) {
    const duration = w.finishedAt === undefined ? 0 : w.finishedAt - w.startedAt
    // Never on the day before.
    startedAt = Math.max(new Date(now).setHours(0, 0, 0, 0), now - duration)
  }
  return {
    ...w,
    startedAt,
    ...(w.finishedAt !== undefined && { finishedAt: startedAt + (w.finishedAt - w.startedAt) }),
  }
}

export function finishWorkout<W extends Workout>(w: W, now: number): W | null {
  const exercises = w.exercises
    .map(e => ({ ...e, sets: e.sets.filter(s => s.done) }))
    .filter(e => e.sets.length > 0)
  if (exercises.length === 0) return null

  const { restEndsAt: _, currentId: __, holding: ___, ...rest } = w
  return { ...rest, status: 'finished', finishedAt: now, exercises } as W
}
