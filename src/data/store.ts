import type { Routine, SetEntry, Settings, StoredExercise, StoredSet, StoredWorkout } from '../types'
import {
  carryOn,
  cleanNote,
  countSets,
  finishWorkout,
  isTimed,
  nameKey,
  nextWithSetsLeft,
  numbersOf,
  prefillSets,
  setsOfEntry,
  takeBack,
} from '../domain/workout'
import { db } from './db'
import { STARTER_EXERCISES } from './starterExercises'

const DEFAULT_SETTINGS: Settings = { id: 'settings', unit: 'lb', restSeconds: 90 }
const DEFAULT_SET_COUNT = 3

// Not crypto.randomUUID, which is missing when the app is opened over plain http.
export function newId(): string {
  const random = crypto.getRandomValues(new Uint32Array(3))
  return Array.from(random, (n) => n.toString(36)).join('-')
}

export function ensureSeeded(): Promise<void> {
  return db.transaction('rw', db.exercises, db.settings, async () => {
    const existing = await db.exercises.toArray()
    const ids = new Set(existing.map((e) => e.id))
    // By name too, because the user may have made an exercise before it became a starter.
    const names = new Set(existing.map((e) => nameKey(e.name)))
    await db.exercises.bulkAdd(STARTER_EXERCISES.filter((e) => !ids.has(e.id) && !names.has(nameKey(e.name))))
    if (!(await db.settings.get('settings'))) await db.settings.add(DEFAULT_SETTINGS)
  })
}

export async function readSettings(): Promise<Settings> {
  return (await db.settings.get('settings')) ?? DEFAULT_SETTINGS
}

export function saveSettings(patch: Partial<Settings>): Promise<void> {
  return db.transaction('rw', db.settings, async () => {
    await db.settings.put({ ...(await readSettings()), ...patch, id: 'settings' })
  })
}

/** The exercise's sets in the latest finished workout that has it: of one of its entries there, or of all. */
export async function previousSets(exerciseId: string, entry?: number): Promise<SetEntry[] | undefined> {
  const last = await db.workouts
    .orderBy('startedAt')
    .reverse()
    .filter((w) => w.status === 'finished' && w.exercises.some((e) => e.exerciseId === exerciseId))
    .first()
  return last && setsOfEntry(last, exerciseId, entry).sets
}

export const finishedWorkouts = (): Promise<StoredWorkout[]> => db.workouts.where('status').equals('finished').toArray()

/** There is at most one. */
export function activeWorkout(): Promise<StoredWorkout | undefined> {
  return db.workouts.where('status').equals('active').first()
}

async function prefilled(exerciseId: string, count: number, lastEntry?: number): Promise<StoredSet[]> {
  const { unit } = await readSettings()
  const timed = isTimed(await db.exercises.get(exerciseId), [])
  return prefillSets(await previousSets(exerciseId, lastEntry), count, unit, timed).map((set) => ({ ...set, id: newId() }))
}

/** A new exercise for the workout. The ids are those of all its exercises, with the new one at index. */
async function newExercise(
  exerciseIds: string[],
  index: number,
  count: number,
  { note, targetReps }: Pick<StoredExercise, 'note' | 'targetReps'> = {},
): Promise<StoredExercise> {
  const exerciseId = exerciseIds[index]
  const isSame = (id: string) => id === exerciseId
  // An exercise that is there once takes all of last time's sets, however they were split up.
  const lastEntry = exerciseIds.filter(isSame).length > 1 ? exerciseIds.slice(0, index).filter(isSame).length : undefined
  return {
    id: newId(),
    exerciseId,
    ...(lastEntry !== undefined && { lastEntry }),
    ...(note && { note }),
    ...(targetReps !== undefined && { targetReps }),
    sets: await prefilled(exerciseId, count, lastEntry),
  }
}

export function startWorkout(routineId?: string): Promise<string> {
  // The check for an active workout and the insert share a transaction, so two calls cannot both insert.
  return db.transaction('rw', db.workouts, db.routines, db.exercises, db.settings, async () => {
    const active = await activeWorkout()
    if (active) return active.id

    let routine: Routine | undefined
    if (routineId !== undefined) {
      routine = await db.routines.get(routineId)
      if (!routine) throw new Error('Routine not found')
    }

    const items = routine?.items ?? []
    const ids = items.map((item) => item.exerciseId)
    const exercises: StoredExercise[] = []
    for (const [i, item] of items.entries()) {
      exercises.push(await newExercise(ids, i, item.targetSets, item))
    }

    const workout: StoredWorkout = {
      id: newId(),
      name: routine?.name ?? 'Workout',
      status: 'active',
      startedAt: Date.now(),
      ...(routine && { routineId: routine.id }),
      exercises,
    }
    await db.workouts.add(workout)
    return workout.id
  })
}

/** Reads, changes and saves the active workout in one step. Finished workouts are left alone. */
function editActive(workoutId: string, edit: (w: StoredWorkout) => void | Promise<void>): Promise<void> {
  return db.transaction('rw', db.workouts, db.exercises, db.settings, async () => {
    const workout = await db.workouts.get(workoutId)
    if (workout?.status !== 'active') return
    await edit(workout)
    await db.workouts.put(workout)
  })
}

export function addExercise(workoutId: string, exerciseId: string): Promise<void> {
  return editActive(workoutId, async (w) => {
    const ids = [...w.exercises.map((e) => e.exerciseId), exerciseId]
    w.exercises.push(await newExercise(ids, ids.length - 1, DEFAULT_SET_COUNT))
  })
}

/**
 * Puts another exercise in place of one in the workout, with as many sets as were left to do. Sets already done
 * stay with the old exercise, and the new one comes right after it. The routine is not touched.
 */
export function swapExercise(workoutId: string, workoutExerciseId: string, exerciseId: string): Promise<void> {
  return editActive(workoutId, async (w) => {
    const index = w.exercises.findIndex((e) => e.id === workoutExerciseId)
    const old = w.exercises[index]
    if (!old || old.exerciseId === exerciseId) return
    const { done, notDone } = countSets([old])
    const ids = w.exercises.map((e, i) => (i === index ? exerciseId : e.exerciseId))
    const next = await newExercise(ids, index, Math.max(notDone, 1))
    const kept = done > 0 ? [{ ...old, sets: old.sets.filter((s) => s.done) }] : []
    w.exercises.splice(index, 1, ...kept, next)
    if (w.currentId === old.id) w.currentId = next.id
  })
}

/** Blank removes the note. */
export function setNote(workoutId: string, workoutExerciseId: string, note: string): Promise<void> {
  return editActive(workoutId, (w) => {
    const exercise = w.exercises.find((e) => e.id === workoutExerciseId)
    if (!exercise) return
    const cleaned = cleanNote(note)
    if (cleaned) exercise.note = cleaned
    else delete exercise.note
  })
}

/** Correcting a done set also corrects those that went on with its numbers, or a typing mistake would live on in them. */
export function updateSet(workoutId: string, setId: string, patch: Partial<SetEntry>): Promise<void> {
  return editActive(workoutId, async (w) => {
    const exercise = w.exercises.find((e) => e.sets.some((s) => s.id === setId))
    const set = exercise?.sets.find((s) => s.id === setId)
    if (!exercise || !set) return
    if ('done' in patch) return void Object.assign(set, patch)
    set.before ??= numbersOf(set)
    if (set.from && 'weight' in patch) delete set.from
    else if (set.from) Object.assign(set.from.had, patch)
    Object.assign(set, patch)
    if (set.done && takeBack(exercise.sets, setId)) await passOn(exercise, set)
  })
}

async function passOn(exercise: StoredExercise, set: StoredSet): Promise<void> {
  const hasPlan = exercise.targetReps !== undefined || (await previousSets(exercise.exerciseId)) !== undefined
  carryOn(exercise.sets, set, hasPlan, (await readSettings()).unit)
}

/** Changes those of the sets that are not done. */
export function updateSetsLeft(workoutId: string, setIds: string[], patch: Partial<SetEntry>): Promise<void> {
  return editActive(workoutId, (w) => {
    for (const set of w.exercises.flatMap((e) => e.sets)) {
      if (set.done || !setIds.includes(set.id)) continue
      Object.assign(set, patch)
      delete set.before
      delete set.from
    }
  })
}

/**
 * Marks a set done, lets the next ones go on with its numbers, starts the rest and, when it was the exercise's last
 * one, moves on to the next exercise with sets left. All in one step, so that the screen changes once. A set that is
 * already done changes nothing.
 */
export function completeSet(workoutId: string, setId: string, restEndsAt: number): Promise<void> {
  return editActive(workoutId, async (w) => {
    const exercise = w.exercises.find((e) => e.sets.some((s) => s.id === setId))
    const set = exercise?.sets.find((s) => s.id === setId)
    if (!exercise || !set || set.done) return
    set.done = true
    const { from } = set
    delete set.from
    const others = exercise.sets.filter((s) => !s.done && s.from)
    if (from && !set.before) {
      // Done with the numbers it was given, so the others that were given them now go by this one.
      set.before = from.had
      for (const other of others) if (other.from!.id === from.id) other.from!.id = setId
    } else if (set.before) {
      takeBack(exercise.sets, setId)
      for (const other of others) delete other.from
      await passOn(exercise, set)
    }
    w.restEndsAt = restEndsAt
    const isOver = countSets([exercise]).notDone === 0
    w.currentId = ((isOver && nextWithSetsLeft(w.exercises, exercise.id)) || exercise).id
  })
}

/** Takes the id of the exercise within the workout, not its exerciseId. */
export function addSet(workoutId: string, id: string): Promise<void> {
  return editActive(workoutId, async (w) => {
    const exercise = w.exercises.find((e) => e.id === id)
    if (!exercise) return
    const last = exercise.sets.at(-1)
    const next = last
      ? [{ id: newId(), done: false, ...numbersOf(last), ...(last.from && { from: last.from }) }]
      : await prefilled(exercise.exerciseId, 1, exercise.lastEntry)
    exercise.sets.push(...next)
  })
}

export function removeSet(workoutId: string, setId: string): Promise<void> {
  return editActive(workoutId, (w) => {
    for (const exercise of w.exercises) exercise.sets = exercise.sets.filter((s) => s.id !== setId)
  })
}

/** Takes ids of exercises within the workout, not their exerciseIds: the one to remove and the one to show then. */
export function removeExercise(workoutId: string, id: string, nextId?: string): Promise<void> {
  return editActive(workoutId, (w) => {
    w.exercises = w.exercises.filter((e) => e.id !== id)
    if (w.exercises.some((e) => e.id === nextId)) w.currentId = nextId
    else if (w.currentId === id) delete w.currentId
  })
}

/** Saves which exercise is being shown. An id that is not in the workout changes nothing. */
export function setCurrent(workoutId: string, workoutExerciseId: string): Promise<void> {
  return editActive(workoutId, (w) => {
    if (w.exercises.some((e) => e.id === workoutExerciseId)) w.currentId = workoutExerciseId
  })
}

export function setRest(workoutId: string, endsAt?: number): Promise<void> {
  return editActive(workoutId, (w) => {
    if (endsAt === undefined) delete w.restEndsAt
    else w.restEndsAt = endsAt
  })
}

/** True once the workout is finished; false if no set is done or there is no such workout. */
export function finish(workoutId: string): Promise<boolean> {
  return db.transaction('rw', db.workouts, async () => {
    const workout = await db.workouts.get(workoutId)
    if (!workout) return false
    // A repeated tap on Finish must not look like "nothing done".
    if (workout.status === 'finished') return true
    const finished = finishWorkout(workout, Date.now())
    if (!finished) return false
    for (const exercise of finished.exercises) {
      delete exercise.lastEntry
      for (const set of exercise.sets) {
        delete set.before
        delete set.from
      }
    }
    await db.workouts.put(finished)
    return true
  })
}

export function deleteWorkout(id: string): Promise<void> {
  return db.workouts.delete(id)
}

/** Why an edited workout was not saved or deleted. The message is for the user. */
export class WorkoutChanged extends Error {}

/** Throws unless the finished workout is stored just as it was when it was opened. */
async function checkUnchanged(opened: StoredWorkout): Promise<void> {
  const stored = await db.workouts.get(opened.id)
  if (stored?.status !== 'finished') {
    throw new WorkoutChanged('Not saved: this workout is no longer in your history.')
  }
  if (JSON.stringify(stored) !== JSON.stringify(opened)) {
    throw new WorkoutChanged(
      'Not saved: this workout was changed somewhere else in the meantime. Go back and edit it again.',
    )
  }
}

/** Replaces a finished workout with its edited version, but only if it is still stored as it was opened. */
export function saveFinishedWorkout(workout: StoredWorkout, opened: StoredWorkout): Promise<void> {
  return db.transaction('rw', db.workouts, async () => {
    await checkUnchanged(opened)
    if (workout.id !== opened.id || workout.status !== 'finished' || workout.exercises.every((e) => e.sets.length === 0)) {
      throw new Error('Not a finished workout with sets')
    }
    if (JSON.stringify(workout) !== JSON.stringify(opened)) await db.workouts.put(workout)
  })
}

/** Deletes a finished workout, but only if it is still stored as it was opened. */
export function deleteFinishedWorkout(opened: StoredWorkout): Promise<void> {
  return db.transaction('rw', db.workouts, async () => {
    await checkUnchanged(opened)
    await db.workouts.delete(opened.id)
  })
}

export async function saveRoutine(routine: Routine): Promise<void> {
  await db.routines.put(routine)
}

export function deleteRoutine(id: string): Promise<void> {
  return db.routines.delete(id)
}

/** Whether it is timed cannot be changed later. */
export function createExercise(name: string, muscle: string, timed = false): Promise<string> {
  return db.transaction('rw', db.exercises, async () => {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Enter a name for the exercise.')
    const wanted = nameKey(trimmed)
    const duplicate = await db.exercises.filter((e) => nameKey(e.name) === wanted).first()
    if (duplicate) throw new Error(`"${duplicate.name}" already exists.`)

    const id = newId()
    await db.exercises.add({ id, name: trimmed, muscle, custom: true, ...(timed && { timed: true }) })
    return id
  })
}
