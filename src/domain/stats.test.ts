import type { SetEntry, Unit, Workout } from '../types'
import { personalBest, progress } from './stats'

const set = (weight: number, reps: number, done = true, unit: Unit = 'lb'): SetEntry => ({ weight, unit, reps, done })

const workout = (date: number, exerciseId: string, sets: SetEntry[]): Workout => ({
  id: `w${date}`,
  name: 'Workout',
  status: 'finished',
  startedAt: date,
  exercises: [{ exerciseId, sets }],
})

const lifts = [workout(1, 'bench', [set(135, 8)]), workout(2, 'bench', [set(145, 5), set(145, 6)])]

describe('personalBest', () => {
  it('is the heaviest set, ties broken by reps', () => {
    expect(personalBest(lifts, 'bench', 'lb')).toEqual({ measure: 'weight', weight: 145, reps: 6, date: 2 })
  })

  it('keeps the earliest date on a full tie, whatever the input order', () => {
    const tied = [workout(3, 'bench', [set(145, 6)]), workout(2, 'bench', [set(145, 6)])]
    expect(personalBest(tied, 'bench', 'lb')?.date).toBe(2)
  })

  it('uses reps while every set is at zero weight', () => {
    const pullups = [workout(1, 'pullup', [set(0, 9)]), workout(2, 'pullup', [set(0, 11)])]
    expect(personalBest(pullups, 'pullup', 'lb')).toEqual({ measure: 'reps', weight: 0, reps: 11, date: 2 })
  })

  it('switches to weight once any set has weight', () => {
    const dips = [workout(1, 'dip', [set(0, 15)]), workout(2, 'dip', [set(10, 5)])]
    expect(personalBest(dips, 'dip', 'lb')).toEqual({ measure: 'weight', weight: 10, reps: 5, date: 2 })
  })

  it('takes weights in different units as equal within the rounding of a conversion', () => {
    // 45 lb is filled in as 20.5 kg, which is 45.2 lb.
    const switched = [workout(1, 'bench', [set(45, 10)]), workout(2, 'bench', [set(20.5, 10, true, 'kg')])]
    expect(personalBest(switched, 'bench', 'kg')).toMatchObject({ reps: 10, date: 1 })
    const more = workout(3, 'bench', [set(21.5, 1, true, 'kg')])
    expect(personalBest([...switched, more], 'bench', 'kg')).toMatchObject({ weight: 21.5, date: 3 })
  })

  it('never takes a set without reps or time', () => {
    const failed = workout(3, 'bench', [set(200, 0)])
    expect(personalBest([...lifts, failed], 'bench', 'lb')).toMatchObject({ weight: 145, date: 2 })
    expect(personalBest([failed], 'bench', 'lb')).toBeNull()
    expect(personalBest([workout(1, 'plank', [{ ...set(0, 0), seconds: 0 }])], 'plank', 'lb', true)).toBeNull()
  })

  it('ignores unfinished workouts, undone sets and other exercises', () => {
    const noise: Workout[] = [
      { ...workout(3, 'bench', [set(300, 1)]), status: 'active' },
      workout(4, 'bench', [set(300, 1, false)]),
      workout(5, 'squat', [set(300, 1)]),
    ]
    expect(personalBest([...lifts, ...noise], 'bench', 'lb')?.weight).toBe(145)
    expect(progress([...lifts, ...noise], 'bench', 'lb').points.map(p => p.date)).toEqual([1, 2])
  })

  it('is null with nothing logged', () => {
    expect(personalBest([], 'bench', 'lb')).toBeNull()
  })
})

describe('progress', () => {
  it('has one top value per workout, oldest first', () => {
    expect(progress([...lifts].reverse(), 'bench', 'lb'))
      .toEqual({ measure: 'weight', points: [{ date: 1, value: 135 }, { date: 2, value: 145 }] })
  })

  it('uses reps for bodyweight exercises', () => {
    expect(progress([workout(1, 'pullup', [set(0, 9), set(0, 7)])], 'pullup', 'lb'))
      .toEqual({ measure: 'reps', points: [{ date: 1, value: 9 }] })
  })

  it('gives one point when a workout lists the exercise twice', () => {
    const w = workout(1, 'bench', [set(135, 8)])
    w.exercises.push({ exerciseId: 'bench', sets: [set(155, 3)] })
    expect(progress([w], 'bench', 'lb').points).toEqual([{ date: 1, value: 155 }])
  })

  it('is empty with nothing logged', () => {
    expect(progress([], 'bench', 'lb').points).toEqual([])
  })
})

describe('timed exercises', () => {
  const hold = (seconds: number): SetEntry => ({ ...set(0, 0), seconds })
  const planks = [workout(1, 'plank', [hold(60), hold(90)]), workout(2, 'plank', [hold(90), hold(75)]), workout(3, 'plank', [hold(45)])]

  it('have the longest duration as best, the earliest on a tie', () => {
    expect(personalBest(planks, 'plank', 'lb', true))
      .toEqual({ measure: 'time', weight: 0, reps: 0, seconds: 90, date: 1 })
  })

  it('have the longest duration of each workout as progress', () => {
    expect(progress(planks, 'plank', 'lb', true)).toEqual({
      measure: 'time',
      points: [{ date: 1, value: 90 }, { date: 2, value: 90 }, { date: 3, value: 45 }],
    })
  })
})

describe('switching unit', () => {
  it('converts for display without changing stored workouts', () => {
    const stored = [...lifts].reverse()
    const before = structuredClone(stored)

    expect(personalBest(stored, 'bench', 'kg')?.weight).toBe(66)
    expect(progress(stored, 'bench', 'kg').points.map(p => p.value)).toEqual([61, 66])
    expect(stored).toEqual(before)
  })
})
