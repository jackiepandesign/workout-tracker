import type { SetEntry, Workout } from '../types'
import { dayValue, finishWorkout, isTimed, moveToDay, prefillSets, summarizeSets } from './workout'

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

describe('timed exercises', () => {
  const hold = (seconds: number, done = true): SetEntry => ({ ...set(0, 0, done), seconds })
  const plank = { id: 'plank', name: 'Plank', muscle: 'Core', custom: false, timed: true }

  it('start at 30 seconds, or at the durations of last time', () => {
    expect(prefillSets(undefined, 1, 'lb', true)).toEqual([hold(30, false)])
    expect(prefillSets([hold(60), hold(47)], 3, 'lb', true)).toEqual([hold(60, false), hold(47, false), hold(47, false)])
  })

  it('are summarised by their durations', () => {
    expect(summarizeSets([hold(60), hold(60), hold(45)], 'lb', true)).toBe('1:00, 1:00, 0:45')
  })

  it('are known by the exercise, or by the sets when the exercise is missing', () => {
    expect(isTimed(plank, [])).toBe(true)
    expect(isTimed({ ...plank, timed: undefined }, [hold(30)])).toBe(false)
    expect(isTimed(undefined, [hold(30)])).toBe(true)
    expect(isTimed(undefined, [set(135, 8)])).toBe(false)
  })
})

describe('finishWorkout', () => {
  it('keeps done sets only, drops empty exercises and clears the rest timer and current exercise', () => {
    const w: Workout = { ...workout(1, 'bench', [set(135, 8), set(135, 8, false)]), restEndsAt: 5, currentId: 'e1' }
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

describe('moveToDay', () => {
  const NOW = new Date(2027, 0, 1).getTime()
  const local = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute, 3, 4)
  const from = (start: Date, minutes: number): Workout => ({
    ...workout(start.getTime(), 'bench', [set(135, 8)]),
    finishedAt: start.getTime() + minutes * 60_000,
  })

  beforeEach(() => void vi.stubEnv('TZ', 'America/New_York'))
  afterEach(() => void vi.unstubAllEnvs())

  it.each([
    ['the clocks go forward', local(3, 1, 18, 5), '2026-03-10', [3, 10]],
    ['the clocks go back', local(11, 5, 7, 30), '2026-10-20', [10, 20]],
  ])('keeps the time of day and the duration when %s in between', (_, start, day, [month, date]) => {
    const before = from(start, 65)
    const after = moveToDay(before, day, NOW)
    const expected = local(month, date, start.getHours(), start.getMinutes()).getTime()
    expect(after).toStrictEqual({ ...before, startedAt: expected, finishedAt: expected + 65 * 60_000 })
    expect(moveToDay(after, dayValue(before.startedAt), NOW)).toStrictEqual(before)
  })

  it('keeps the duration of a workout over midnight and on the night of a clock change', () => {
    const { startedAt, finishedAt } = moveToDay(from(local(10, 20, 23, 30), 120), '2026-10-31', NOW)
    expect([startedAt, finishedAt! - startedAt]).toEqual([local(10, 31, 23, 30).getTime(), 120 * 60_000])
  })

  it('adds no finish time', () => {
    expect(moveToDay(workout(local(3, 1, 9).getTime(), 'bench', []), '2026-02-01', NOW)).not.toHaveProperty('finishedAt')
  })

  describe('to today', () => {
    let now: number
    // Here, where the time zone is set.
    beforeEach(() => void (now = local(12, 20, 12).getTime()))
    const moved = (start: Date, minutes: number) => moveToDay(from(start, minutes), '2026-12-20', now)

    it('keeps a time of day that has passed', () => {
      expect(moved(local(12, 8, 11, 30), 65).startedAt).toBe(local(12, 20, 11, 30).getTime())
    })

    it('ends a workout from later in the day now, with the same duration', () => {
      const before = from(local(12, 8, 18, 5), 65)
      expect(moveToDay(before, '2026-12-20', now)).toStrictEqual({ ...before, startedAt: now - 65 * 60_000, finishedAt: now })
    })

    it('stays on the day also when the workout took longer than the day has lasted', () => {
      const { startedAt, finishedAt } = moveToDay(from(local(12, 8, 18), 65), '2026-12-20', new Date(2026, 11, 20, 0, 30).getTime())
      expect(startedAt).toBe(new Date(2026, 11, 20).getTime())
      expect(finishedAt! - startedAt).toBe(65 * 60_000)
    })

    it('starts one without a finish time now', () => {
      const before = workout(local(12, 8, 18).getTime(), 'bench', [])
      expect(moveToDay(before, '2026-12-20', now)).toStrictEqual({ ...before, startedAt: now })
    })
  })
})
