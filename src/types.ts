export type Unit = 'lb' | 'kg'

export interface SetEntry {
  weight: number
  unit: Unit
  reps: number
  done: boolean
}

export interface WorkoutExercise {
  exerciseId: string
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

export interface Exercise {
  id: string
  name: string
  muscle: string
  custom: boolean
}

export interface Routine {
  id: string
  name: string
  items: { exerciseId: string; targetSets: number }[]
}

export interface Settings {
  id: 'settings'
  unit: Unit
  restSeconds: number
}
