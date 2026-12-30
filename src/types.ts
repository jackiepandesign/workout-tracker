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
  sets: SetEntry[]
}

export interface Workout {
  id: string
  name: string
  status: 'active' | 'finished'
  startedAt: number
  finishedAt?: number
  restEndsAt?: number
  exercises: WorkoutExercise[]
}

/** Workouts as saved. The ids are unique and never reused, so an edit cannot reach the wrong set. */
export interface StoredSet extends SetEntry {
  id: string
}

export interface StoredExercise extends WorkoutExercise {
  id: string
  /**
   * Only in the active workout, for an exercise that is in it more than once: which of last time's entries of the
   * exercise it was filled in from, from 0. Missing means all of them.
   */
  lastEntry?: number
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
  items: { exerciseId: string; targetSets: number; note?: string }[]
}

export interface Settings {
  id: 'settings'
  unit: Unit
  restSeconds: number
}
