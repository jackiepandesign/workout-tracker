import type { Exercise, Routine, SetEntry, Unit, Workout } from '../types'
import { advise, beatsBest, firstWeekday, lastDone, newBests, nextRoutine, setsPerMuscle, targetOf, weekStart } from './coach'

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
    advise([{ date: NOW - 3 * DAY, sets }], target, false, unit, NOW)
  /** Without a target, after several sessions, oldest first. */
  const afterAll = (...all: SetEntry[][]) =>
    advise(all.map((sets, i) => ({ date: NOW - (all.length - i) * 3 * DAY, sets })), undefined, false, 'lb', NOW)

  it('suggests one step more once two sets at the working weight reach the target', () => {
    expect(after(at(120, [12, 12, 12]), 12)).toEqual({ kind: 'heavier', weight: 125, unit: 'lb', reps: 12 })
    expect(after(at(100, [12, 12], 'kg'), 12, 'kg')).toEqual({ kind: 'heavier', weight: 102.5, unit: 'kg', reps: 12 })
  })

  it('looks at the heaviest weight only', () => {
    expect(after([set(90, 12), set(180, 12), ...at(270, [12, 12])], 12)).toMatchObject({ kind: 'heavier', weight: 275 })
    expect(after([set(90, 5), ...at(270, [12, 12])], 12)).toMatchObject({ kind: 'heavier', weight: 275 })
  })

  it('says nothing about a weight too small to show in the unit', () => {
    expect(after(at(0.5, [12, 12]), 12, 'kg')).toBeNull()
    expect(after(at(0.5, [8, 12]), 12, 'kg')).toBeNull()
    expect(after(at(0.5, [12, 12]), 12)).toMatchObject({ kind: 'reps', weight: 0.5 })
  })

  it('holds after one set at the working weight', () => {
    const sets = [set(100, 12), set(105, 12), set(100, 12), set(85, 12)]
    expect(after(sets, 12)).toEqual({ kind: 'hold', weight: 105, unit: 'lb', reps: 12 })
  })

  it('holds the weight at the target when a set fell short', () => {
    expect(after(at(120, [12, 12, 8]), 12)).toEqual({ kind: 'hold', weight: 120, unit: 'lb', reps: 12 })
    expect(after(at(15, [15, 18, 14]), 15)).toEqual({ kind: 'hold', weight: 15, unit: 'lb', reps: 15 })
  })

  it('takes the most frequent reps as the target when there is none, the ones done first on a tie', () => {
    expect(after(at(105, [12, 12, 15, 12]))).toEqual({ kind: 'heavier', weight: 110, unit: 'lb', reps: 12 })
    expect(after(at(120, [10, 8]))).toEqual({ kind: 'hold', weight: 120, unit: 'lb', reps: 10 })
    expect(after(at(135, [10, 8, 6]))).toEqual({ kind: 'hold', weight: 135, unit: 'lb', reps: 10 })
    // Doing more on the later sets is no reason to ask for more on all.
    expect(after(at(50, [12, 15, 20]))).toEqual({ kind: 'heavier', weight: 55, unit: 'lb', reps: 12 })
    expect(after(at(60, [12, 12, 20, 20]))).toEqual({ kind: 'heavier', weight: 65, unit: 'lb', reps: 12 })
    expect(after(at(60, [12, 20, 20]))).toEqual({ kind: 'hold', weight: 60, unit: 'lb', reps: 20 })
    // Warmups do not count.
    expect(after([set(45, 20), ...at(60, [12, 15])])).toMatchObject({ kind: 'heavier', reps: 12 })
    expect(after([set(45, 12), set(95, 12), set(135, 12), ...at(185, [5, 5])])).toEqual({
      kind: 'heavier',
      weight: 190,
      unit: 'lb',
      reps: 5,
    })
  })

  it.each<[number[], number, string]>([
    [[10, 8, 6], 10, 'hold'],
    [[12, 15, 20], 12, 'heavier'],
    [[15, 12, 12], 12, 'heavier'],
    [[12, 12, 12], 12, 'heavier'],
    // Most sets were pushed: errs toward staying.
    [[12, 15, 15], 15, 'hold'],
    // Less than half of the best: failed or only tried, but still a set that missed the target.
    [[5, 12, 12, 12], 12, 'hold'],
    [[5, 12, 10], 12, 'hold'],
    [[0, 12, 12], 12, 'hold'],
    [[0, 12], 12, 'hold'],
    [[5, 5, 12], 12, 'hold'],
    // Just half.
    [[6, 12], 6, 'heavier'],
  ])('finds the target in the sets: %j gives %d, %s', (reps, target, kind) => {
    const sets = [set(60, 5), ...at(120, reps)]
    expect(targetOf([{ date: NOW, sets }], undefined, false, NOW)).toBe(target)
    expect(after(sets)).toMatchObject({ kind, weight: kind === 'heavier' ? 125 : 120, reps: target })
  })

  it('is not thrown off by one poor set after a deload', () => {
    expect(afterAll(at(125, [12, 12, 12]), at(115, [6, 12, 12]))).toMatchObject({ kind: 'hold', weight: 115, reps: 12 })
  })

  it('keeps the target when its advice is followed, also at the next weight', () => {
    const done = [at(15, [15, 15, 15])]
    expect(afterAll(...done)).toEqual({ kind: 'reps', weight: 15, unit: 'lb', reps: 18 })
    done.push(at(15, [18, 18, 18]))
    expect(afterAll(...done)).toEqual({ kind: 'heavier', weight: 20, unit: 'lb', reps: 15 })
    done.push(at(20, [12, 12, 12]))
    expect(afterAll(...done)).toEqual({ kind: 'hold', weight: 20, unit: 'lb', reps: 15 })
    done.push(at(20, [15, 15, 15]))
    expect(afterAll(...done)).toEqual({ kind: 'reps', weight: 20, unit: 'lb', reps: 18 })
    done.push(at(20, [18, 18, 18]))
    expect(afterAll(...done)).toEqual({ kind: 'heavier', weight: 25, unit: 'lb', reps: 15 })
  })

  it('keeps a higher target after a small increase', () => {
    const at120 = at(120, [12, 12, 12])
    const stay = { kind: 'hold', weight: 125, reps: 12 }
    expect(afterAll(at120, at(125, [8, 8, 8]))).toMatchObject(stay)
    expect(afterAll(at120, at(125, [8, 8, 8]), at(125, [12, 12, 12]))).toMatchObject({ kind: 'heavier', weight: 130, reps: 12 })
    // Also through several, when the advice to stay is ignored.
    expect(afterAll(at120, at(125, [8, 8]), at(130, [6, 6]), at(135, [3, 3]))).toMatchObject({ ...stay, weight: 135 })
    expect(afterAll(at(50, [12, 15, 20]), at(55, [9, 8, 8]))).toMatchObject({ kind: 'hold', weight: 55, reps: 12 })
    // Not a lower one.
    expect(afterAll(at(120, [8, 8]), at(125, [12, 12]))).toMatchObject({ kind: 'heavier', weight: 130, reps: 12 })
  })

  it('sets a new target after a decrease, or an increase of more than one step and 10%', () => {
    expect(afterAll(at(125, [12, 12, 12]), at(120, [8, 8, 8]))).toMatchObject({ kind: 'heavier', weight: 125, reps: 8 })
    expect(afterAll(at(20, [20, 20, 20]), at(50, [12, 12, 12]))).toMatchObject({ kind: 'heavier', weight: 55, reps: 12 })
    expect(afterAll(at(200, [12, 12]), at(220, [8, 8]))).toMatchObject({ kind: 'hold', reps: 12 })
    expect(afterAll(at(200, [12, 12]), at(222.5, [8, 8]))).toMatchObject({ kind: 'heavier', reps: 8 })
    expect(afterAll(at(20, [12, 12]), at(25, [8, 8]))).toMatchObject({ kind: 'hold', reps: 12 })
    expect(afterAll(at(20, [12, 12]), at(27.5, [11, 11]))).toMatchObject({ kind: 'reps', reps: 14 })
    expect(afterAll(at(10, [12, 12], 'kg'), at(12.5, [8, 8], 'kg'))).toMatchObject({ kind: 'hold', reps: 12 })
  })

  describe('followed for many sessions', () => {
    interface Lifter {
      /** The most reps at a weight. */
      canDo: (weight: number, session: number) => number
      /** Reps done beyond the advice, for each set. */
      extra?: number[]
      /** The reps of a first set that went wrong, if it did. */
      poorFirstSet?: () => number | undefined
      /** Takes 10% off every so many sessions. */
      deloadEvery?: number
      sessions?: number
    }

    /** Does three sets as advised, as far as the lifter can. The target is 12 from the start. */
    function follow({ canDo, extra = [0, 0, 0], poorFirstSet, deloadEvery, sessions = 30 }: Lifter) {
      const all = [at(100, extra.map((more) => 12 + more))]
      const log: string[] = []
      const targets = new Set<number>()
      let aim = 12
      for (let session = 1; session <= sessions; session++) {
        const advice = afterAll(...all)
        if (!advice || advice.kind === 'time') throw new Error('No advice')
        const last = all.at(-1)!
        // The rule that matters, without asking the code what the target was.
        if (last.some((s) => s.reps < aim)) expect(advice.weight, log.at(-1)).toBe(last[0].weight)
        log.push(`${last[0].weight} × ${last.map((s) => s.reps)}: ${advice.kind} ${advice.weight} × ${advice.reps}`)
        targets.add(advice.reps)
        aim = advice.reps

        const deload = deloadEvery !== undefined && session % deloadEvery === 0
        const weight = deload ? Math.round((advice.weight * 0.9) / 5) * 5 : advice.weight
        const reps = extra.map((more) => Math.max(1, Math.min(aim + more, canDo(weight, session))))
        reps[0] = poorFirstSet?.() ?? reps[0]
        all.push(at(weight, reps))
      }
      return { log, targets, weights: all.map(([s]) => s.weight) }
    }

    it('stays at a weight the lifter cannot do for the target', () => {
      // 12 reps at 110, one less for each 2.5 lb more.
      const { weights, log } = follow({ canDo: (weight) => 12 - Math.ceil((weight - 110) / 2.5) })
      expect(log[3]).toBe('115 × 10,10,10: hold 115 × 12')
      expect(weights.slice(0, 4)).toEqual([100, 105, 110, 115])
      expect(new Set(weights.slice(3))).toEqual(new Set([115]))
    })

    it('goes on once the lifter gets stronger', () => {
      // One rep more every second or third session.
      const { weights } = follow({ canDo: (weight, session) => 12 - Math.ceil((weight - 110 - session) / 2.5) })
      expect(weights.at(-1)).toBeGreaterThan(125)
    })

    it('keeps rising for a lifter who keeps up', () => {
      const { weights } = follow({ canDo: () => 100 })
      expect(weights).toEqual(weights.map((_, i) => 100 + 5 * i))
    })

    it('does not raise the target for extra reps on one set, or different ones on each', () => {
      for (const extra of [[0, 0, 8], [0, 3, 8]]) {
        const { weights, targets } = follow({ canDo: () => 100, extra })
        expect(targets).toEqual(new Set([12]))
        expect(weights).toEqual(weights.map((_, i) => 100 + 5 * i))
      }
      // 12 reps at 130.
      const limited = follow({ canDo: (weight) => 20 - Math.ceil((weight - 110) / 2.5), extra: [0, 0, 8] })
      expect(limited.targets).toEqual(new Set([12]))
      expect(limited.weights.at(-1)).toBe(135)
    })

    it.each([[[0, 3, 3]], [[0, 3, 8]]])('never asks for more weight after a miss when most sets are pushed: %j', (extra) => {
      // The target may climb: 12, 15, 15, or 12, 14, 14 at 125 where 14 is the most. follow checks the weight.
      const { weights } = follow({ canDo: (weight) => 20 - Math.ceil((weight - 110) / 2.5), extra })
      expect(weights.at(-1)).toBeGreaterThan(100)
      if (extra[2] === 3) follow({ canDo: () => 1000, extra })
    })

    it('does not lose the target to poor first sets and deloads', () => {
      // A fixed seed, so that it is the same each time.
      let seed = 20270101
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
      let poorSets = 0
      const poorFirstSet = () => {
        if (random() >= 0.1) return undefined
        poorSets++
        return 4 + Math.floor(random() * 5)
      }
      const canDo = (weight: number, session: number) => 12 - Math.ceil((weight - 110 - session) / 2.5)
      const { weights, targets } = follow({ canDo, poorFirstSet, deloadEvery: 12, sessions: 100 })
      expect(poorSets).toBeGreaterThan(5)
      expect(Math.min(...targets)).toBe(12)
      expect(Math.max(...targets)).toBe(12)
      expect(weights.at(-1)).toBeGreaterThan(150)
    })
  })

  it('copes with a long history', () => {
    const all = Array.from({ length: 20_000 }, (_, i) => at(100 + 5 * i, [i === 0 ? 12 : 8, 8]))
    expect(afterAll(...all)).toMatchObject({ kind: 'hold', reps: 12 })
  })

  it('takes the target from the latest unbroken run at the working weight', () => {
    const last = at(120, [10, 10])
    expect(afterAll(at(120, [6, 6]), at(125, [5, 5]), at(120, [8, 8]), last)).toMatchObject({ kind: 'heavier', reps: 8 })
    // The warmup at 120 does not make the session at 130 part of the run.
    expect(afterAll([set(120, 6), ...at(130, [6, 6])], last)).toMatchObject({ kind: 'heavier', reps: 10 })
  })

  it('goes on after a change of unit, where the converted weight is rounded', () => {
    // 54.5 kg is 120.2 lb.
    expect(afterAll(at(120, [6, 6]), at(54.5, [10, 10], 'kg'))).toMatchObject({ kind: 'heavier', reps: 6 })
    // One step up from there, which is a little more than 5 lb. Ten percent would be less.
    expect(afterAll(at(25, [12, 12]), at(14, [8, 8], 'kg'))).toMatchObject({ kind: 'hold', reps: 12 })
  })

  it('has no target in sets without reps, unless there is one from before or after', () => {
    for (const weight of [0, 120]) {
      expect(after(at(weight, [0, 0]))).toBeNull()
      expect(targetOf([{ date: NOW, sets: at(weight, [0, 0]) }], undefined, false, NOW)).toBeNull()
      expect(after(at(weight, [0, 0]), 12)).toMatchObject({ kind: 'hold', weight, reps: 12 })
    }
    const stay = { kind: 'hold', weight: 120, reps: 12 }
    expect(afterAll(at(120, [12, 12]), at(120, [0, 0]))).toMatchObject(stay)
    expect(afterAll(at(115, [12, 12]), at(120, [0, 0]))).toMatchObject(stay)
    expect(afterAll(at(120, [0, 0]), at(120, [12, 12]))).toMatchObject({ kind: 'heavier', weight: 125, reps: 12 })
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
    // 51 kg is 112.4 lb, so the two sets of 110 lb are not at the working weight.
    expect(after([set(51, 12, 'kg'), ...at(110, [12, 12])], 12)).toEqual({ kind: 'hold', weight: 112.5, unit: 'lb', reps: 12 })
    expect(after([set(50, 12, 'kg'), set(110, 12)], 12)).toEqual({ kind: 'heavier', weight: 115, unit: 'lb', reps: 12 })
    expect(after(at(100, [12, 12], 'kg'), 12)).toEqual({ kind: 'heavier', weight: 225.5, unit: 'lb', reps: 12 })
    // 22.6 kg shows as 50 lb but is 49.8 lb, so 5 lb is more than 10%.
    expect(after(at(22.6, [12, 12], 'kg'), 12)).toEqual({ kind: 'reps', weight: 50, unit: 'lb', reps: 15 })
    // 50 lb is 22.7 kg, so 2.5 kg is more than 10%.
    expect(after(at(50, [12, 12]), 12, 'kg')).toEqual({ kind: 'reps', weight: 22.5, unit: 'kg', reps: 15 })
  })

  it('asks for 2 more than the lowest set without weight, once every set reaches the target', () => {
    expect(after(at(0, [15, 15, 15]), 10)).toMatchObject({ kind: 'reps', reps: 17 })
    expect(after(at(0, [12, 12]), 10)).toMatchObject({ kind: 'reps', reps: 14 })
    expect(after(at(0, [15, 11, 13]), 10)).toMatchObject({ kind: 'reps', reps: 13 })
    expect(afterAll(at(0, [25, 25]), at(0, [27, 27]))).toMatchObject({ kind: 'reps', reps: 29 })
    expect(afterAll(at(0, [25, 25]), at(0, [27, 24]))).toMatchObject({ kind: 'hold', weight: 0, reps: 25 })
    expect(after(at(0, [25, 25]))).toEqual({ kind: 'reps', weight: 0, unit: 'lb', reps: 27 })
    expect(after(at(0, [10]), 10)).toMatchObject({ kind: 'reps', reps: 12 })
    expect(after(at(0, [10, 8]), 10, 'kg')).toEqual({ kind: 'hold', weight: 0, unit: 'kg', reps: 10 })
  })

  it('asks for 5 more seconds once every set matches the longest', () => {
    const time = (...seconds: number[]) => advise([{ date: NOW, sets: seconds.map(hold) }], 12, true, 'lb', NOW)
    expect(time(60, 60, 60)).toEqual({ kind: 'time', seconds: 65 })
    expect(time(60, 45)).toEqual({ kind: 'time', seconds: 60 })
    expect(time(3598, 3598)).toEqual({ kind: 'time', seconds: 3600 })
    expect(time(3600)).toEqual({ kind: 'time', seconds: 3600 })
  })

  it('says nothing without history or after more than 28 days', () => {
    const sets = at(120, [12, 12])
    const daysAgo = (days: number) => advise([{ date: NOW - days * DAY, sets }], 12, false, 'lb', NOW)
    expect(daysAgo(28)).not.toBeNull()
    expect(daysAgo(29)).toBeNull()
    // Only the last session has to be recent.
    const old = { date: NOW - 60 * DAY, sets: at(120, [10, 10]) }
    expect(advise([old, { date: NOW, sets }], undefined, false, 'lb', NOW)).toMatchObject({ kind: 'heavier', reps: 10 })
    expect(advise([], 12, false, 'lb', NOW)).toBeNull()
    expect(advise([{ date: NOW, sets: [] }], 12, false, 'lb', NOW)).toBeNull()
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

describe('lastDone', () => {
  const routines = ['Push', 'Push - heavy'].map((name): Routine => ({ id: name, name, items: [] }))
  const last = (...workouts: Workout[]) => routines.map((r) => lastDone(r, routines, workouts))

  it('is the start of the latest workout that counts for the routine', () => {
    expect(last(workout(5, 'Push'), workout(9, 'push: chest'), workout(7, 'Push'))).toEqual([9, undefined])
    expect(last(workout(5, 'Push - heavy'), workout(4, 'Renamed', { routineId: 'Push' }))).toEqual([4, 5])
  })

  it('skips workouts without done sets', () => {
    expect(last(workout(5, 'Push', { exercises: [] }), workout(6, 'Push', { status: 'active' }))).toEqual([undefined, undefined])
  })
})

describe('targetOf', () => {
  const target = (sets: SetEntry[], targetReps?: number, timed = false, days = 3) =>
    targetOf([{ date: NOW - days * DAY, sets }], targetReps, timed, NOW)

  it('is the one of the routine, or the one the advice goes by', () => {
    expect(target(at(100, [8, 8, 6]), 12)).toBe(12)
    expect(target(at(100, [8, 8, 6]))).toBe(8)
    expect(target([hold(40), hold(45)], undefined, true)).toBe(45)
  })

  it('is unknown without recent history, unless the routine has one', () => {
    expect(target([])).toBeNull()
    expect(target(at(100, [8]), undefined, false, 29)).toBeNull()
    expect(target(at(100, [8]), 12, false, 29)).toBe(12)
    // The reps of a timed exercise mean nothing.
    expect(target([], 12, true)).toBeNull()
    expect(target([hold(0)], undefined, true)).toBeNull()
  })
})

describe('firstWeekday', () => {
  const withInfo = (info: object) =>
    vi.stubGlobal('Intl', { ...Intl, Locale: class { maximize = () => ({ language: 'en', region: 'US', ...info }) } })
  afterEach(() => vi.unstubAllGlobals())

  it('comes from the locale, where 7 is Sunday', () => {
    withInfo({ getWeekInfo: () => ({ firstDay: 7 }) })
    expect(firstWeekday('x')).toBe(0)
    withInfo({ weekInfo: { firstDay: 6 } })
    expect(firstWeekday('x')).toBe(6)
  })

  it('is Sunday for American English and Monday otherwise when the browser cannot tell', () => {
    for (const method of ['getWeekInfo', 'weekInfo'] as const) {
      const had = Object.getOwnPropertyDescriptor(Intl.Locale.prototype, method)
      if (had) Object.defineProperty(Intl.Locale.prototype, method, { value: undefined, configurable: true })
      onTestFinished(() => void (had && Object.defineProperty(Intl.Locale.prototype, method, had)))
    }
    expect(firstWeekday('en-US')).toBe(0)
    expect(firstWeekday('en-GB')).toBe(1)
    expect(firstWeekday('es-US')).toBe(1)
  })
})

describe('beatsBest', () => {
  const earlier = (...sets: SetEntry[]) => [workout(1, 'Old', { exercises: [{ exerciseId: 'row', sets }] })]
  const beats = (s: SetEntry, workouts: Workout[], timed = false) => beatsBest(s, workouts, 'row', timed)

  it('is false without earlier history of the exercise', () => {
    expect(beats(set(200, 5), [])).toBe(false)
    expect(beatsBest(set(200, 5), earlier(set(90, 10)), 'squat', false)).toBe(false)
    expect(beats(set(200, 5), earlier({ ...set(90, 10), done: false }))).toBe(false)
  })

  it('counts the done sets of a workout in progress', () => {
    const active = (...sets: SetEntry[]): Workout => ({ ...earlier(...sets)[0], id: 'now', status: 'active' })
    const old = earlier(set(90, 10))
    expect(beats(set(100, 5), [...old, active({ ...set(100, 5), done: false })])).toBe(true)
    expect(beats(set(100, 5), [...old, active(set(100, 5))])).toBe(false)
    expect(beats(set(100, 6), [...old, active(set(100, 5))])).toBe(true)
  })

  it('goes by weight, then reps', () => {
    const old = earlier(set(90, 10), set(100, 6))
    expect(beats(set(100, 6), old)).toBe(false)
    expect(beats(set(100, 7), old)).toBe(true)
    expect(beats(set(105, 1), old)).toBe(true)
    expect(beats(set(95, 20), old)).toBe(false)
  })

  it('compares mixed units by real weight, but for the rounding of a conversion', () => {
    expect(beats(set(20.5, 10, 'kg'), earlier(set(45, 10)))).toBe(false)
    expect(beats(set(20.5, 11, 'kg'), earlier(set(45, 10)))).toBe(true)
    expect(beats(set(21.5, 1, 'kg'), earlier(set(45, 10)))).toBe(true)
    expect(beats(set(47.5, 1), earlier(set(20.5, 10, 'kg')))).toBe(true)
    // Each of the sets, not only the first of those that are as good as each other.
    expect(beats(set(45.5, 10), earlier(set(20.5, 10, 'kg'), set(45, 10)))).toBe(false)
  })

  it('takes no account of sets without reps or time', () => {
    expect(beats(set(200, 0), earlier(set(90, 10)))).toBe(false)
    expect(beats(set(100, 5), earlier(set(90, 10), set(200, 0)))).toBe(true)
    expect(beats(set(100, 5), earlier(set(200, 0)))).toBe(false)
    expect(beats(hold(30), earlier(hold(0)), true)).toBe(false)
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

describe('newBests', () => {
  const exercises: Exercise[] = ['row', 'squat', 'plank'].map((id) => ({
    id,
    name: id,
    muscle: 'Back',
    custom: false,
    ...(id === 'plank' && { timed: true }),
  }))
  const did = (startedAt: number, sets: Record<string, SetEntry[]>, more: Partial<Workout> = {}) =>
    workout(startedAt, 'Day 1', {
      exercises: Object.entries(sets).map(([exerciseId, sets]) => ({ exerciseId, sets })),
      ...more,
    })
  const bests = (...workouts: Workout[]) => Object.fromEntries(newBests(workouts, exercises))

  it('counts each exercise once, and none for its first session', () => {
    expect(
      bests(
        did(1, { row: [set(90, 10)], squat: [set(100, 5)] }),
        did(2, { row: [set(95, 10), set(100, 10)], squat: [set(100, 6)], plank: [hold(60)] }),
        did(3, { row: [set(100, 10)], squat: [set(95, 12)], plank: [hold(61)] }),
      ),
    ).toEqual({ w2: 2, w3: 1 })
  })

  it('counts an exercise once that is in the workout twice', () => {
    const twice = workout(2, 'Day 1', {
      exercises: [
        { exerciseId: 'row', sets: [set(95, 10)] },
        { exerciseId: 'row', sets: [set(100, 10)] },
      ],
    })
    expect(bests(did(1, { row: [set(90, 10)] }), twice, did(3, { row: [set(97, 10)] }))).toEqual({ w2: 1 })
  })

  it('goes by date, whatever the order saved, and leaves the list given as it is', () => {
    const workouts = [did(3, { row: [set(95, 10)] }), did(1, { row: [set(90, 10)] }), did(2, { row: [set(100, 10)] })]
    expect(bests(...workouts)).toEqual({ w2: 1 })
    expect(workouts.map((w) => w.startedAt)).toEqual([3, 1, 2])
  })

  it('takes neither of two workouts at the same time as the earlier one', () => {
    const [a, b] = [did(2, { row: [set(95, 10)] }, { id: 'a' }), did(2, { row: [set(100, 10)] }, { id: 'b' })]
    const first = did(1, { row: [set(90, 10)] })
    expect(bests(first, a, b)).toEqual({ a: 1, b: 1 })
    expect(bests(b, a, first)).toEqual({ a: 1, b: 1 })
    expect(bests(a, b)).toEqual({})
  })

  it('compares weights across units, reps without weight, and the first weight as better', () => {
    expect(bests(did(1, { row: [set(45, 5)] }), did(2, { row: [set(20.5, 5, 'kg')] }))).toEqual({})
    expect(bests(did(1, { row: [set(45, 5)] }), did(2, { row: [set(21.5, 5, 'kg')] }))).toEqual({ w2: 1 })
    expect(bests(did(1, { row: [set(0, 9)] }), did(2, { row: [set(0, 10)] }))).toEqual({ w2: 1 })
    expect(bests(did(1, { row: [set(0, 20)] }), did(2, { row: [set(10, 3)] }), did(3, { row: [set(0, 30)] }))).toEqual({
      w2: 1,
    })
  })

  it('leaves out sets without reps', () => {
    const [failed, first, more] = [did(1, { row: [set(200, 0)] }), did(2, { row: [set(90, 5)] }), did(3, { row: [set(95, 5), set(200, 0)] })]
    expect(bests(failed, first, more)).toEqual({ w3: 1 })
    expect(bests(first, did(4, { row: [set(200, 0)] }))).toEqual({})
  })

  it('leaves out undone sets, unfinished workouts and unknown exercises', () => {
    expect(
      bests(
        did(1, { row: [set(90, 10)], gone: [set(10, 10)], squat: [{ ...set(50, 5), done: false }] }),
        did(2, { row: [{ ...set(200, 10), done: false }], squat: [set(60, 5)] }),
        did(3, { row: [set(150, 10)] }, { status: 'active' }),
        did(4, { row: [set(95, 10)], gone: [set(20, 10)] }),
      ),
    ).toEqual({ w4: 1 })
  })
})
