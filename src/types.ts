export type Unit = 'lb' | 'kg'

export interface SetEntry {
  weight: number
  unit: Unit
  reps: number
  /** Only on sets of timed exercises, whose weight and reps are 0. */
  seconds?: number
  done: boolean
}

export interface WorkoutExercise {
  exerciseId: string
  /** Such as the grip or machine. Missing when blank, at most NOTE_MAX characters. */
  note?: string
  /** Copied from the routine when the workout was started. */
  targetReps?: number
  sets: SetEntry[]
}

export interface Workout {
  id: string
  name: string
  status: 'active' | 'finished'
  startedAt: number
  finishedAt?: number
  restEndsAt?: number
  /** The routine it was started from, which may be gone by now. Missing in workouts from version 1. */
  routineId?: string
  /** Only in the active workout: the id of the exercise being shown, always one of its exercises. */
  currentId?: string
  /** Only in the active workout: the timed set being held, and since when. */
  holding?: { id: string; since: number }
  exercises: WorkoutExercise[]
}

export type SetNumbers = Pick<SetEntry, 'weight' | 'unit' | 'reps' | 'seconds'>

/** Workouts as saved. The ids are unique and never reused, so an edit cannot reach the wrong set. */
export interface StoredSet extends SetEntry {
  id: string
  /** Only in the active workout, on a set changed by hand: the numbers it had before. */
  before?: SetNumbers
  /** Only in the active workout, on a set that goes on with another's numbers: that set, and what this one had before. */
  from?: { id: string; had: SetNumbers }
}

export interface StoredExercise extends WorkoutExercise {
  id: string
  /**
   * Only in the active workout, for an exercise that is in it more than once: which of last time's entries of the
   * exercise it was filled in from, from 0. Missing means all of them.
   */
  lastEntry?: number
  /** The same in all exercises of a superset, which are done in turn. Kept when finished, to know it the next time. */
  superset?: string
  /** The exercise of the routine that this one was swapped in for, so that its superset is known the next time. */
  swappedFor?: string
  sets: StoredSet[]
}

export interface StoredWorkout extends Workout {
  exercises: StoredExercise[]
}

export interface Exercise {
  id: string
  name: string
  muscle: string
  custom: boolean
  /** Logged as a duration. Never changed, so that logged sets fit their exercise. */
  timed?: boolean
}

export interface Routine {
  id: string
  name: string
  /** The target reps are whole, from 1 to MAX_TARGET_REPS. */
  items: { exerciseId: string; targetSets: number; targetReps?: number; note?: string }[]
}

export interface Settings {
  id: 'settings'
  unit: Unit
  restSeconds: number
  /** Whether the screen stays on while logging. Missing means true. */
  keepAwake?: boolean
}
