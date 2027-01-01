import type { Exercise, Routine, SetEntry, Unit, Workout } from '../types'
import { advise, beatsBest, nextRoutine, setsPerMuscle, weekStart } from './coach'

const DAY = 24 * 60 * 60_000
const NOW = new Date(2026, 5, 15, 18).getTime()

const set = (weight: number, reps: number, unit: Unit = 'lb'): SetEntry => ({ weight, unit, reps, done: true })
const hold = (seconds: number): SetEntry => ({ ...set(0, 0), seconds })
/** Sets at one weight. */
const at = (weight: number, reps: number[], unit: Unit = 'lb') => reps.map((r) => set(weight, r, unit))

const workout = (startedAt: number, name: string, more: Partial<Workout> = {}): Workout => ({
  id: `w${startedAt}`,
  name,
  status: 'finished',
  startedAt,
  exercises: [{ exerciseId: 'row', sets: [set(90, 10)] }],
  ...more,
})

describe('advise', () => {
  const after = (sets: SetEntry[], target?: number, unit: Unit = 'lb') =>
    advise({ date: NOW - 3 * DAY, sets }, target, false, unit, NOW)

  it('suggests one step more once two sets at the working weight reach the target', () => {
    expect(after(at(120, [12, 12, 12]), 12)).toEqual({ kind: 'heavier', weight: 125, unit: 'lb', reps: 12 })
    expect(after(at(100, [12, 12], 'kg'), 12, 'kg')).toEqual({ kind: 'heavier', weight: 102.5, unit: 'kg', reps: 12 })
  })

  it('looks at the heaviest weight only', () => {
    expect(after([set(90, 12), set(180, 12), ...at(270, [12, 12])], 12)).toMatchObject({ kind: 'heavier', weight: 275 })
    expect(after([set(90, 5), ...at(270, [12, 12])], 12)).toMatchObject({ kind: 'heavier', weight: 275 })
  })

  it('holds after one set at the working weight', () => {
    const sets = [set(100, 12), set(105, 12), set(100, 12), set(85, 12)]
    expect(after(sets, 12)).toEqual({ kind: 'hold', weight: 105, unit: 'lb', reps: 12 })
  })

  it('holds the weight at the target when a set fell short', () => {
    expect(after(at(120, [12, 12, 8]), 12)).toEqual({ kind: 'hold', weight: 120, unit: 'lb', reps: 12 })
    expect(after(at(15, [15, 18, 14]), 15)).toEqual({ kind: 'hold', weight: 15, unit: 'lb', reps: 15 })
  })

  it('takes the most frequent reps as the target when there is none, the lower on a tie', () => {
    expect(after(at(105, [12, 12, 15, 12]))).toEqual({ kind: 'heavier', weight: 110, unit: 'lb', reps: 12 })
    expect(after(at(120, [10, 8]))).toEqual({ kind: 'heavier', weight: 125, unit: 'lb', reps: 8 })
    // Counts every set of the session, not only those at the working weight.
    expect(after([...at(90, [10, 10, 10]), ...at(120, [6, 6])])).toEqual({ kind: 'hold', weight: 120, unit: 'lb', reps: 10 })
  })

  it('never aims for zero reps', () => {
    expect(after(at(120, [0, 0]))).toEqual({ kind: 'hold', weight: 120, unit: 'lb', reps: 1 })
  })

  it('asks for 3 more reps first when the step is more than 10%', () => {
    const more = { kind: 'reps', weight: 15, unit: 'lb', reps: 18 }
    expect(after(at(15, [15, 15, 15]))).toEqual(more)
    expect(after(at(15, [18, 18, 17]), 15)).toEqual(more)
    expect(after(at(15, [18, 18, 18]), 15)).toEqual({ kind: 'heavier', weight: 20, unit: 'lb', reps: 15 })
  })

  it('allows a step of exactly 10%', () => {
    expect(after(at(50, [12, 12]), 12)).toMatchObject({ kind: 'heavier', weight: 55 })
    expect(after(at(25, [12, 12], 'kg'), 12, 'kg')).toMatchObject({ kind: 'heavier', weight: 27.5 })
    expect(after(at(49.5, [12, 12]), 12)).toMatchObject({ kind: 'reps', weight: 49.5 })
  })

  it('compares real weights and answers in the current unit', () => {
    // 50 kg is 110.2 lb, so the two sets of 110 lb are not at the working weight.
    expect(after([set(50, 12, 'kg'), ...at(110, [12, 12])], 12)).toEqual({ kind: 'hold', weight: 110, unit: 'lb', reps: 12 })
    expect(after(at(100, [12, 12], 'kg'), 12)).toEqual({ kind: 'heavier', weight: 225.5, unit: 'lb', reps: 12 })
    // 22.6 kg shows as 50 lb but is 49.8 lb, so 5 lb is more than 10%.
    expect(after(at(22.6, [12, 12], 'kg'), 12)).toEqual({ kind: 'reps', weight: 50, unit: 'lb', reps: 15 })
    // 50 lb is 22.7 kg, so 2.5 kg is more than 10%.
    expect(after(at(50, [12, 12]), 12, 'kg')).toEqual({ kind: 'reps', weight: 22.5, unit: 'kg', reps: 15 })
  })

  it('asks for 2 more reps without weight, or the target until every set reaches it', () => {
    expect(after(at(0, [25, 25]))).toEqual({ kind: 'reps', weight: 0, unit: 'lb', reps: 27 })
    expect(after(at(0, [10]), 10)).toMatchObject({ kind: 'reps', reps: 12 })
    expect(after(at(0, [10, 8]), 10, 'kg')).toEqual({ kind: 'hold', weight: 0, unit: 'kg', reps: 10 })
  })

  it('asks for 5 more seconds once every set matches the longest', () => {
    const time = (...seconds: number[]) => advise({ date: NOW, sets: seconds.map(hold) }, 12, true, 'lb', NOW)
    expect(time(60, 60, 60)).toEqual({ kind: 'time', seconds: 65 })
    expect(time(60, 45)).toEqual({ kind: 'time', seconds: 60 })
    expect(time(3598, 3598)).toEqual({ kind: 'time', seconds: 3600 })
    expect(time(3600)).toEqual({ kind: 'time', seconds: 3600 })
  })

  it('says nothing without history or after more than 28 days', () => {
    const sets = at(120, [12, 12])
    const daysAgo = (days: number) => advise({ date: NOW - days * DAY, sets }, 12, false, 'lb', NOW)
    expect(daysAgo(28)).not.toBeNull()
    expect(daysAgo(29)).toBeNull()
    expect(advise(undefined, 12, false, 'lb', NOW)).toBeNull()
    expect(advise({ date: NOW, sets: [] }, 12, false, 'lb', NOW)).toBeNull()
  })
})

describe('nextRoutine', () => {
  const routine = (name: string): Routine => ({ id: `id ${name}`, name, items: [] })
  const days = ['Day 3', 'Day 1', 'Day 4', 'Day 2'].map(routine)
  const next = (routines: Routine[], ...workouts: Workout[]) => nextRoutine(routines, workouts)?.name

  it('follows the latest workout and starts over after the last routine', () => {
    expect(next(days, workout(1, 'Day 2'))).toBe('Day 3')
    expect(next(days, workout(1, 'Day 4'))).toBe('Day 1')
    expect(next(days, workout(5, 'Day 1'), workout(9, 'Day 3'), workout(7, 'Day 2'))).toBe('Day 4')
  })

  it('sorts numbers in names by value', () => {
    const many = ['Day 10', 'Day 2', 'Day 1'].map(routine)
    expect(next(many, workout(1, 'Day 1'))).toBe('Day 2')
    expect(next(many, workout(1, 'Day 2'))).toBe('Day 10')
  })

  it('matches names that go on after the name of the routine', () => {
    expect(next(days, workout(1, 'Day 4: Back, arms & abs'))).toBe('Day 1')
    expect(next(days, workout(1, '  day 2 - legs '))).toBe('Day 3')
    expect(next(days, workout(1, 'Day 2'), workout(2, 'Day 10'), workout(3, 'Day 1b'), workout(4, 'Day 1é'))).toBe('Day 3')
  })

  it('prefers the longest name that matches', () => {
    const push = ['Push', 'Push - heavy', 'Rest'].map(routine)
    expect(next(push, workout(1, 'Push - heavy (gym)'))).toBe('Rest')
    expect(next(push, workout(1, 'Push - light'))).toBe('Push - heavy')
  })

  it('goes by the routine id before the name, and by the name when that routine is gone', () => {
    expect(next(days, workout(1, 'Day 1', { routineId: 'id Day 3' }))).toBe('Day 4')
    expect(next(days, workout(1, 'Day 1', { routineId: 'deleted' }))).toBe('Day 2')
  })

  it('skips empty, unmatched and unfinished workouts', () => {
    expect(
      next(
        days,
        workout(1, 'Day 2'),
        workout(2, 'Workout'),
        workout(3, 'Day 3', { exercises: [] }),
        workout(4, 'Day 3', { status: 'active' }),
      ),
    ).toBe('Day 3')
  })

  it('is the first routine when nothing matches, and null without routines', () => {
    expect(next(days)).toBe('Day 1')
    expect(next(days, workout(1, 'Workout'))).toBe('Day 1')
    expect(next([routine(' ')], workout(1, ': legs'))).toBe(' ')
    expect(nextRoutine([], [workout(1, 'Day 1')])).toBeNull()
  })

  it('leaves the given lists in order', () => {
    const before = structuredClone(days)
    next(days, workout(1, 'Day 2'))
    expect(days).toEqual(before)
  })
})

describe('beatsBest', () => {
  const earlier = (...sets: SetEntry[]) => [workout(1, 'Old', { exercises: [{ exerciseId: 'row', sets }] })]
  const beats = (s: SetEntry, workouts: Workout[], timed = false) => beatsBest(s, workouts, 'row', timed)

  it('is false without earlier history of the exercise', () => {
    expect(beats(set(200, 5), [])).toBe(false)
    expect(beatsBest(set(200, 5), earlier(set(90, 10)), 'squat', false)).toBe(false)
    expect(beats(set(200, 5), [{ ...earlier(set(90, 10))[0], status: 'active' }])).toBe(false)
  })

  it('goes by weight, then reps', () => {
    const old = earlier(set(90, 10), set(100, 6))
    expect(beats(set(100, 6), old)).toBe(false)
    expect(beats(set(100, 7), old)).toBe(true)
    expect(beats(set(105, 1), old)).toBe(true)
    expect(beats(set(95, 20), old)).toBe(false)
  })

  it('compares mixed units by real weight', () => {
    expect(beats(set(135, 1), earlier(set(61.2, 10, 'kg')))).toBe(true)
    expect(beats(set(61.2, 10, 'kg'), earlier(set(135, 1)))).toBe(false)
  })

  it('goes by reps at zero weight, until a set has weight', () => {
    expect(beats(set(0, 12), earlier(set(0, 11)))).toBe(true)
    expect(beats(set(0, 11), earlier(set(0, 11)))).toBe(false)
    expect(beats(set(10, 5), earlier(set(0, 15)))).toBe(true)
    expect(beats(set(0, 20), earlier(set(10, 5)))).toBe(false)
  })

  it('goes by duration when timed', () => {
    expect(beats(hold(65), earlier(hold(60), hold(45)), true)).toBe(true)
    expect(beats(hold(60), earlier(hold(60)), true)).toBe(false)
  })
})

describe('weekStart', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is midnight of the first day of the week', () => {
    // June 15, 2026 is a Monday.
    const noon = (day: number) => new Date(2026, 5, day, 12).getTime()
    const midnight = (day: number) => new Date(2026, 5, day).getTime()
    expect(weekStart(noon(15), 0)).toBe(midnight(14))
    expect(weekStart(noon(15), 1)).toBe(midnight(15))
    expect(weekStart(noon(14), 1)).toBe(midnight(8))
    expect(weekStart(noon(14), 6)).toBe(midnight(13))
    expect(weekStart(midnight(15), 1)).toBe(midnight(15))
    expect(weekStart(midnight(15) - 1, 1)).toBe(midnight(8))
  })

  it('stays at local midnight across a daylight saving change', () => {
    vi.stubEnv('TZ', 'America/New_York')
    // Clocks go forward on Sunday, March 8 and back on Sunday, November 1, 2026.
    expect(weekStart(Date.parse('2026-03-11T12:00:00-04:00'), 0)).toBe(Date.parse('2026-03-08T00:00:00-05:00'))
    expect(weekStart(Date.parse('2026-11-04T12:00:00-05:00'), 0)).toBe(Date.parse('2026-11-01T00:00:00-04:00'))
  })
})

describe('setsPerMuscle', () => {
  const exercise = (id: string, muscle: string): Exercise => ({ id, name: id, muscle, custom: false })
  const exercises = [exercise('row', 'Back'), exercise('pulldown', 'Back'), exercise('squat', 'Legs')]
  const undone = { ...set(90, 10), done: false }

  it('counts the done sets of finished workouts in the period', () => {
    const counted = workout(100, 'Day 1', {
      exercises: [
        { exerciseId: 'row', sets: [set(90, 10), set(90, 10), undone] },
        { exerciseId: 'pulldown', sets: [set(80, 10)] },
        { exerciseId: 'squat', sets: [undone] },
        { exerciseId: 'gone', sets: [set(10, 10)] },
      ],
    })
    const active = workout(150, 'Day 2', { status: 'active' })
    expect(setsPerMuscle([counted, active], exercises, 100, 200)).toEqual({ Back: 3 })
  })

  it('includes the start of the period but not its end', () => {
    const workouts = [99, 100, 199, 200].map((time) => workout(time, 'Day 1'))
    expect(setsPerMuscle(workouts, exercises, 100, 200)).toEqual({ Back: 2 })
  })
})
