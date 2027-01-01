import { describe, expect, it } from 'vitest'
import type { Exercise, SetEntry, Workout } from '../types'
import { workoutsCsv } from './csv'

const exercises: Exercise[] = [
  { id: 'bench', name: 'Bench press', muscle: 'Chest', custom: false },
  { id: 'plank', name: 'Plank', muscle: 'Core', custom: false, timed: true },
  { id: 'odd', name: '=SUM(A1), "wide"', muscle: 'Back', custom: true },
]
const set = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({ weight, unit: 'lb', reps, done: true, ...extra })
const workout = (day: number, parts: Partial<Workout>): Workout => {
  const startedAt = new Date(2026, 11, day, 17, 5).getTime()
  return { id: `w${day}`, name: 'Day 1', status: 'finished', startedAt, finishedAt: startedAt + 45 * 60_000, exercises: [], ...parts }
}
const rows = (workouts: Workout[]) => workoutsCsv(workouts, exercises).replace('\uFEFF', '').split('\r\n').slice(1, -1)

describe('workoutsCsv', () => {
  it('has a row for each done set, oldest first, and leaves out the active workout', () => {
    expect(
      rows([
        workout(8, { exercises: [{ exerciseId: 'bench', sets: [set(60, 8, { unit: 'kg' })] }] }),
        workout(1, {
          exercises: [
            { exerciseId: 'bench', note: 'close grip', sets: [set(135, 8), set(135, 7), set(135, 6, { done: false })] },
            { exerciseId: 'plank', sets: [set(0, 0, { seconds: 75 })] },
            { exerciseId: 'bench', sets: [set(95.5, 12)] },
          ],
        }),
        workout(9, { status: 'active', exercises: [{ exerciseId: 'bench', sets: [set(1, 1)] }] }),
      ]),
    ).toEqual([
      '2026-12-01,17:05,45,Day 1,Bench press,Chest,1,135,lb,8,,close grip',
      '2026-12-01,17:05,45,Day 1,Bench press,Chest,2,135,lb,7,,close grip',
      '2026-12-01,17:05,45,Day 1,Plank,Core,1,,,,75,',
      '2026-12-01,17:05,45,Day 1,Bench press,Chest,3,95.5,lb,12,,',
      '2026-12-08,17:05,45,Day 1,Bench press,Chest,1,60,kg,8,,',
    ])
  })

  it('quotes text, keeps a formula from running, and leaves out a time that is not known', () => {
    expect(
      rows([workout(1, { name: 'Push, heavy', finishedAt: undefined, exercises: [{ exerciseId: 'odd', note: 'a\nb', sets: [set(1, 2)] }] })]),
    ).toEqual(['2026-12-01,,,"Push, heavy","\'=SUM(A1), ""wide""",Back,1,1,lb,2,,"a\nb"'])
  })
})
