import type { SetEntry, Workout } from '../types'
import { finishWorkout, prefillSets } from './workout'

const set = (weight: number, reps: number, done = true): SetEntry => ({ weight, unit: 'lb', reps, done })

const workout = (date: number, exerciseId: string, sets: SetEntry[]): Workout => ({
  id: `w${date}`,
  name: 'Workout',
  status: 'active',
  startedAt: date,
  exercises: [{ exerciseId, sets }],
})

describe('prefillSets', () => {
  it('repeats the last previous set when more are needed, all not done', () => {
    expect(prefillSets([set(135, 8), set(135, 7)], 3, 'lb').map(s => [s.reps, s.done]))
      .toEqual([[8, false], [7, false], [7, false]])
  })

  it('takes only as many previous sets as asked for', () => {
    expect(prefillSets([set(135, 8), set(135, 7)], 1, 'lb')).toEqual([set(135, 8, false)])
  })

  it('converts previous weights to the current unit', () => {
    expect(prefillSets([set(135, 8)], 1, 'kg')).toEqual([{ weight: 61, unit: 'kg', reps: 8, done: false }])
  })

  it('starts at zero weight and 8 reps without previous sets', () => {
    const blank = [{ weight: 0, unit: 'kg', reps: 8, done: false }]
    expect(prefillSets(undefined, 1, 'kg')).toEqual(blank)
    expect(prefillSets([], 1, 'kg')).toEqual(blank)
  })
})

describe('finishWorkout', () => {
  it('keeps done sets only, drops empty exercises and clears the rest timer', () => {
    const w: Workout = { ...workout(1, 'bench', [set(135, 8), set(135, 8, false)]), restEndsAt: 5 }
    w.exercises.push({ exerciseId: 'squat', sets: [set(225, 5, false)] })
    const before = structuredClone(w)

    expect(finishWorkout(w, 9)).toStrictEqual({
      id: 'w1',
      name: 'Workout',
      status: 'finished',
      startedAt: 1,
      finishedAt: 9,
      exercises: [{ exerciseId: 'bench', sets: [set(135, 8)] }],
    })
    expect(w).toEqual(before)
  })

  it('returns null when no set is done', () => {
    expect(finishWorkout(workout(1, 'bench', [set(135, 8, false)]), 9)).toBeNull()
  })
})
