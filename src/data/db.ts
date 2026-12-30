import Dexie, { type EntityTable } from 'dexie'
import type { Exercise, Routine, Settings, StoredWorkout } from '../types'

export const db = new Dexie('workout-tracker') as Dexie & {
  exercises: EntityTable<Exercise, 'id'>
  routines: EntityTable<Routine, 'id'>
  workouts: EntityTable<StoredWorkout, 'id'>
  settings: EntityTable<Settings, 'id'>
}

db.version(1).stores({
  exercises: 'id',
  routines: 'id',
  workouts: 'id, status, startedAt',
  settings: 'id',
})
