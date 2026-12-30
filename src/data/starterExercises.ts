import type { Exercise } from '../types'

export const MUSCLE_GROUPS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const

type MuscleGroup = (typeof MUSCLE_GROUPS)[number]

// Ids are fixed so that seeding can be repeated. Never change one: logged workouts refer to it.
const LIFTS: Record<MuscleGroup, [id: string, name: string][]> = {
  Chest: [
    ['bench-press', 'Bench press'],
    ['incline-bench-press', 'Incline bench press'],
    ['dumbbell-bench-press', 'Dumbbell bench press'],
    ['incline-dumbbell-press', 'Incline dumbbell press'],
    ['chest-fly', 'Chest fly'],
    ['cable-crossover', 'Cable crossover'],
    ['push-up', 'Push-up'],
    ['dip', 'Dip'],
  ],
  Back: [
    ['deadlift', 'Deadlift'],
    ['pull-up', 'Pull-up'],
    ['chin-up', 'Chin-up'],
    ['barbell-row', 'Barbell row'],
    ['dumbbell-row', 'Dumbbell row'],
    ['lat-pulldown', 'Lat pulldown'],
    ['seated-cable-row', 'Seated cable row'],
    ['t-bar-row', 'T-bar row'],
  ],
  Shoulders: [
    ['overhead-press', 'Overhead press'],
    ['dumbbell-shoulder-press', 'Dumbbell shoulder press'],
    ['lateral-raise', 'Lateral raise'],
    ['rear-delt-fly', 'Rear delt fly'],
    ['face-pull', 'Face pull'],
    ['shrug', 'Shrug'],
  ],
  Arms: [
    ['barbell-curl', 'Barbell curl'],
    ['dumbbell-curl', 'Dumbbell curl'],
    ['hammer-curl', 'Hammer curl'],
    ['preacher-curl', 'Preacher curl'],
    ['triceps-pushdown', 'Triceps pushdown'],
    ['skull-crusher', 'Skull crusher'],
    ['close-grip-bench-press', 'Close-grip bench press'],
  ],
  Legs: [
    ['squat', 'Squat'],
    ['front-squat', 'Front squat'],
    ['romanian-deadlift', 'Romanian deadlift'],
    ['leg-press', 'Leg press'],
    ['lunge', 'Lunge'],
    ['leg-extension', 'Leg extension'],
    ['leg-curl', 'Leg curl'],
    ['hip-thrust', 'Hip thrust'],
    ['calf-raise', 'Calf raise'],
  ],
  Core: [
    ['crunch', 'Crunch'],
    ['cable-crunch', 'Cable crunch'],
    ['hanging-leg-raise', 'Hanging leg raise'],
    ['ab-wheel-rollout', 'Ab wheel rollout'],
    ['plank', 'Plank'],
    ['side-plank', 'Side plank'],
  ],
}

const TIMED = new Set(['plank', 'side-plank'])

export const STARTER_EXERCISES: Exercise[] = MUSCLE_GROUPS.flatMap((muscle) =>
  LIFTS[muscle].map(([id, name]) => ({
    id,
    name,
    muscle,
    custom: false,
    ...(TIMED.has(id) && { timed: true }),
  })),
)
