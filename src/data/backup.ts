import type { Exercise, Routine, Settings, StoredWorkout } from '../types'
import { dayValue, MAX_SECONDS, MAX_TARGET_REPS, MIN_SECONDS, NOTE_MAX } from '../domain/workout'
import { db } from './db'
import { ensureSeeded, readSettings } from './store'

const APP = 'workout-tracker'
const VERSION = 1

export interface Backup {
  app: typeof APP
  version: typeof VERSION
  exercises: Exercise[]
  routines: Routine[]
  workouts: StoredWorkout[]
  settings: Settings
}

// Shown to the user as they are.
const NOT_OURS = "This file isn't a Workout Tracker backup."
const NEWER = 'This backup was made by a newer version of the app.'
const DAMAGED = "This backup file is damaged, so it can't be restored."

export function exportBackup(): Promise<string> {
  return db.transaction('r', db.tables, async () => {
    const backup: Backup = {
      app: APP,
      version: VERSION,
      exercises: await db.exercises.toArray(),
      routines: await db.routines.toArray(),
      workouts: await db.workouts.toArray(),
      settings: await readSettings(),
    }
    return JSON.stringify(backup)
  })
}

/** workout-backup-YYYY-MM-DD.json, by the date on the device. */
export function backupFileName(now = new Date()): string {
  return `workout-backup-${dayValue(now.getTime())}.json`
}

/** Replaces all data with the file's. A file that cannot be read in full, or a failed write, changes nothing. */
export async function importBackup(json: string): Promise<void> {
  const backup = parseBackup(json)
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
    await db.exercises.bulkAdd(backup.exercises)
    await db.routines.bulkAdd(backup.routines)
    await db.workouts.bulkAdd(backup.workouts)
    await db.settings.add(backup.settings)
    // Puts back starter exercises that the file lacks.
    await ensureSeeded()
  })
}

/** The contents of a backup file. Throws an Error with a message for the user if anything in it is wrong. */
export function parseBackup(json: string): Backup {
  let file: unknown
  try {
    file = JSON.parse(json)
  } catch {
    throw new Error(NOT_OURS)
  }
  if (!isObject(file) || file.app !== APP) throw new Error(NOT_OURS)
  // Before the other checks, because a newer version may hold things this one would call damaged.
  if (typeof file.version === 'number' && file.version > VERSION) throw new Error(NEWER)
  check(file.version === VERSION)

  const exerciseIds = new Set<string>()
  const timedIds = new Set<unknown>()
  for (const exercise of list(file.exercises)) {
    addId(exerciseIds, exercise.id)
    check(isText(exercise.name) && isText(exercise.muscle) && typeof exercise.custom === 'boolean')
    check(exercise.timed === undefined || typeof exercise.timed === 'boolean')
    if (exercise.timed) timedIds.add(exercise.id)
  }
  const knownExercise = (id: unknown) => isText(id) && exerciseIds.has(id)

  const routineIds = new Set<string>()
  for (const routine of list(file.routines)) {
    addId(routineIds, routine.id)
    check(isText(routine.name))
    for (const item of list(routine.items)) {
      check(knownExercise(item.exerciseId))
      check(isWhole(item.targetSets) && item.targetSets >= 1 && item.targetSets <= 10)
      check(isTargetReps(item.targetReps))
      check(isNote(item.note))
    }
  }

  const workoutIds = new Set<string>()
  const entryIds = new Set<string>()
  const setIds = new Set<string>()
  let active = 0
  for (const workout of list(file.workouts)) {
    addId(workoutIds, workout.id)
    check(isText(workout.name))
    check(workout.status === 'active' || workout.status === 'finished')
    if (workout.status === 'active') active++
    check(isNumber(workout.startedAt))
    check(workout.finishedAt === undefined || isNumber(workout.finishedAt))
    check(workout.restEndsAt === undefined || isNumber(workout.restEndsAt))
    // The routine may have been deleted since.
    check(workout.routineId === undefined || isText(workout.routineId))
    // A clock from when the file was made says nothing now.
    delete workout.holding
    const entries = list(workout.exercises)
    check(workout.currentId === undefined || isText(workout.currentId))
    // It only says what to show, so a wrong one is no reason to refuse the data.
    if (!entries.some((entry) => entry.id === workout.currentId)) delete workout.currentId
    for (const entry of entries) {
      addId(entryIds, entry.id)
      check(knownExercise(entry.exerciseId))
      check(isTargetReps(entry.targetReps))
      check(isNote(entry.note))
      check(entry.lastEntry === undefined || (isWhole(entry.lastEntry) && entry.lastEntry >= 0))
      check(entry.superset === undefined || isText(entry.superset))
      check(entry.swappedFor === undefined || isText(entry.swappedFor))
      for (const set of list(entry.sets)) {
        addId(setIds, set.id)
        // Only help while logging, and not worth refusing the data for.
        delete set.before
        delete set.from
        check(isNumber(set.weight) && set.weight >= 0)
        check(isUnit(set.unit))
        check(isWhole(set.reps) && set.reps >= 0)
        check(typeof set.done === 'boolean')
        if (timedIds.has(entry.exerciseId)) check(isDuration(set.seconds) && set.weight === 0 && set.reps === 0)
        else check(set.seconds === undefined)
      }
    }
  }
  check(active <= 1)

  const { settings } = file
  check(isObject(settings) && settings.id === 'settings' && isUnit(settings.unit))
  check(isNumber(settings.restSeconds) && settings.restSeconds > 0)
  check(settings.keepAwake === undefined || typeof settings.keepAwake === 'boolean')

  // Every field the app reads has been checked above.
  return file as unknown as Backup
}

type Fields = Record<string, unknown>

function check(ok: boolean): asserts ok {
  if (!ok) throw new Error(DAMAGED)
}

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
// Number.isFinite, because JSON.parse turns a huge number such as 1e999 into Infinity.
const isNumber = (value: unknown): value is number => Number.isFinite(value)
const isWhole = (value: unknown): value is number => Number.isInteger(value)
const isDuration = (value: unknown) => isWhole(value) && value >= MIN_SECONDS && value <= MAX_SECONDS
const isTargetReps = (value: unknown) =>
  value === undefined || (isWhole(value) && value >= 1 && value <= MAX_TARGET_REPS)
const isNote = (value: unknown) => value === undefined || (isText(value) && value.length <= NOTE_MAX)
const isUnit = (value: unknown) => value === 'lb' || value === 'kg'

function list(value: unknown): Fields[] {
  check(Array.isArray(value) && value.every(isObject))
  return value as Fields[]
}

/** Records the id, which must be there and not seen before. */
function addId(seen: Set<string>, id: unknown): void {
  check(isText(id) && id !== '' && !seen.has(id))
  seen.add(id)
}
