import { describe, expect, it } from 'vitest'
import type { Exercise, SetEntry, Workout } from '../types'
import { summarizeWorkout } from './summary'

const exercises = new Map<string, Exercise>([
  ['bench', { id: 'bench', name: 'Bench press', muscle: 'Chest', custom: false }],
  ['pull', { id: 'pull', name: 'Pull-up', muscle: 'Back', custom: false }],
  ['plank', { id: 'plank', name: 'Plank', muscle: 'Core', custom: false, timed: true }],
])
const set = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({ weight, unit: 'lb', reps, done: true, ...extra })
const workout = (id: number, sets: Record<string, SetEntry[]>, parts: Partial<Workout> = {}): Workout => ({
  id: `w${id}`,
  name: 'Day 1',
  status: 'finished',
  startedAt: id * 1000,
  exercises: Object.entries(sets).map(([exerciseId, sets]) => ({ exerciseId, sets })),
  ...parts,
})
const sum = (now: Workout, before: Workout[] = [], unit: 'lb' | 'kg' = 'lb') =>
  summarizeWorkout(now, [...before, now], exercises, unit)
const changes = (now: Workout, before: Workout[]) => sum(now, before).exercises.map((e) => e.change)

describe('summarizeWorkout', () => {
  it('adds up the done sets', () => {
    const now = workout(1, { bench: [set(100, 10), set(50, 2), set(500, 9, { done: false })], pull: [set(0, 7)] })
    expect(sum(now)).toMatchObject({ sets: 3, reps: 19, volume: 1100, muscles: [['Chest', 2], ['Back', 1]] })
    expect(sum(now).last).toBeUndefined()
  })

  it('adds up the volume across units', () => {
    const now = workout(1, { bench: [set(100, 10, { unit: 'kg' }), set(100, 10)] })
    expect(sum(now).volume).toBe(3205)
    expect(sum(now, [], 'kg').volume).toBe(1454)
  })

  it('compares the best sets with the last time of each exercise', () => {
    const before = [
      workout(1, { bench: [set(200, 1)] }),
      workout(2, { bench: [set(100, 10)], pull: [set(0, 8)], plank: [set(0, 0, { seconds: 60 })] }),
    ]
    const now = { bench: [set(95, 12), set(105, 9)], pull: [set(0, 7)], plank: [set(0, 0, { seconds: 75 })] }
    expect(changes(workout(3, now), before)).toEqual(['+5 lb', '−1 rep', '+0:15'])
    // Only the plank beats everything before it.
    expect(sum(workout(3, now), before).exercises.map((e) => e.isBest)).toEqual([false, false, true])
    expect(changes(workout(3, { bench: [set(100, 10)] }), before)).toEqual(['Same'])
    expect(changes(workout(3, { bench: [set(100, 12)] }), before)).toEqual(['+2 reps'])
    expect(changes(workout(0, { bench: [set(100, 12)] }), before)).toEqual(['First time'])
  })

  it('takes the last time of the same routine, or else the same name, but never of empty workouts', () => {
    const one = { bench: [set(100, 1)] }
    const routine = { routineId: 'r' }
    expect(sum(workout(3, one, { ...routine, name: 'New' }), [workout(1, one, routine), workout(2, one, { name: 'B' })]).last?.date).toBe(1000)
    expect(sum(workout(3, one), [workout(2, one, { name: ' day 1' })]).last?.date).toBe(2000)
    expect(sum(workout(3, one, { name: 'Workout' }), [workout(2, one, { name: 'Workout' })]).last).toBeUndefined()
  })
})
