import type { SetEntry, StoredWorkout } from '../types'
import { db } from './db'
import { MUSCLE_GROUPS, STARTER_EXERCISES } from './starterExercises'
import {
  addExercise,
  addSet,
  completeSet,
  createExercise,
  deleteRoutine,
  deleteWorkout,
  ensureSeeded,
  finish,
  newId,
  previousSets,
  removeExercise,
  removeSet,
  saveFinishedWorkout,
  saveRoutine,
  saveSettings,
  setCurrent,
  setNote,
  setRest,
  startWorkout,
  swapExercise,
  updateSet,
  updateSetsLeft,
} from './store'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const workout = async (id: string) => (await db.workouts.get(id))!

const plain = ({ weight, unit, reps, done }: SetEntry): SetEntry => ({ weight, unit, reps, done })
const exerciseId = async (id: string, index: number) => (await workout(id)).exercises[index].id
const setId = async (id: string, exercise: number, index: number) =>
  (await workout(id)).exercises[exercise].sets[index].id

/** A finished bench press workout with one done set. */
async function logBench(weight: number, reps: number): Promise<string> {
  const id = await startWorkout()
  await addExercise(id, 'bench-press')
  await updateSet(id, await setId(id, 0, 0), { weight, reps, done: true })
  await finish(id)
  return id
}

describe('seeding', () => {
  it('leaves one copy of each lift and keeps a changed unit', async () => {
    await saveSettings({ unit: 'kg' })
    await ensureSeeded()
    await ensureSeeded()

    expect(await db.exercises.count()).toBe(STARTER_EXERCISES.length)
    expect(await db.settings.toArray()).toEqual([{ id: 'settings', unit: 'kg', restSeconds: 90 }])
  })

  it('adds a missing lift back', async () => {
    await db.exercises.delete('deadlift')
    await ensureSeeded()

    expect(await db.exercises.get('deadlift')).toEqual({
      id: 'deadlift',
      name: 'Deadlift',
      muscle: 'Back',
      custom: false,
    })
  })

  it('has timed planks, also for data from before they were added', async () => {
    await db.exercises.bulkDelete(['plank', 'side-plank'])
    await ensureSeeded()

    const core = { muscle: 'Core', custom: false, timed: true }
    expect(await db.exercises.get('plank')).toEqual({ id: 'plank', name: 'Plank', ...core })
    expect(await db.exercises.get('side-plank')).toEqual({ id: 'side-plank', name: 'Side plank', ...core })
    expect((await db.exercises.toArray()).filter((e) => e.timed)).toHaveLength(2)
  })

  it("leaves the user's own exercise alone instead of adding a second one with its name", async () => {
    await db.exercises.bulkDelete(['plank', 'side-plank'])
    const mine = { id: 'mine', name: 'PLANK', muscle: 'Legs', custom: true }
    await db.exercises.add(mine)
    await ensureSeeded()

    expect(await db.exercises.get('mine')).toEqual(mine)
    expect(await db.exercises.get('plank')).toBeUndefined()
    expect(await db.exercises.get('side-plank')).toBeDefined()
  })

  it('has about 40 lifts with unique ids and names in the listed muscle groups', () => {
    expect(STARTER_EXERCISES.length).toBeGreaterThanOrEqual(38)
    expect(new Set(STARTER_EXERCISES.map((e) => e.id)).size).toBe(STARTER_EXERCISES.length)
    expect(new Set(STARTER_EXERCISES.map((e) => e.name.toLowerCase())).size).toBe(STARTER_EXERCISES.length)
    expect(STARTER_EXERCISES.map((e) => e.name)).toEqual(
      expect.arrayContaining(['Bench press', 'Deadlift', 'Pull-up']),
    )
    expect(MUSCLE_GROUPS).toEqual(['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'])
    for (const e of STARTER_EXERCISES) expect(MUSCLE_GROUPS).toContain(e.muscle)
  })
})

describe('starting a workout', () => {
  it('returns the same id when started twice', async () => {
    const first = await startWorkout()

    expect(await startWorkout()).toBe(first)
    expect(await db.workouts.count()).toBe(1)
    expect(await workout(first)).toMatchObject({ name: 'Workout', status: 'active', exercises: [] })
  })

  it('creates one workout when started twice at the same moment', async () => {
    const [a, b] = await Promise.all([startWorkout(), startWorkout()])

    expect(a).toBe(b)
    expect(await db.workouts.count()).toBe(1)
  })

  it('takes the name, set counts and last numbers from a routine', async () => {
    await logBench(135, 8)
    await saveRoutine({
      id: 'push',
      name: 'Push day',
      items: [{ exerciseId: 'bench-press', targetSets: 4 }],
    })

    const w = await workout(await startWorkout('push'))

    expect(w.name).toBe('Push day')
    expect(w.exercises.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets.map(plain) }))).toEqual([
      { exerciseId: 'bench-press', sets: Array(4).fill({ weight: 135, unit: 'lb', reps: 8, done: false }) },
    ])
  })

  it('rejects a routine that was deleted', async () => {
    await saveRoutine({ id: 'push', name: 'Push day', items: [] })
    await deleteRoutine('push')

    await expect(startWorkout('push')).rejects.toThrow('Routine not found')
    expect(await db.workouts.count()).toBe(0)
  })
})

describe('logging', () => {
  it('keeps a done set and the rest end time after the database is reopened', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await updateSet(id, await setId(id, 0, 0), { done: true })
    const endsAt = Date.now() + 90_000
    await setRest(id, endsAt)

    db.close()
    await db.open()

    const w = await workout(id)
    expect(w.exercises[0].sets[0].done).toBe(true)
    expect(w.restEndsAt).toBe(endsAt)
  })

  it('clears the rest end time', async () => {
    const id = await startWorkout()
    await setRest(id, 1000)
    await setRest(id)

    expect(await workout(id)).not.toHaveProperty('restEndsAt')
  })

  it('adds three default sets in the chosen unit', async () => {
    await saveSettings({ unit: 'kg' })
    const id = await startWorkout()
    await addExercise(id, 'bench-press')

    expect((await workout(id)).exercises[0].sets.map(plain)).toEqual(
      Array(3).fill({ weight: 0, unit: 'kg', reps: 8, done: false }),
    )
  })

  it('persists two updates made at the same moment', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')

    const first = await setId(id, 0, 0)
    const second = await setId(id, 0, 1)

    await Promise.all([updateSet(id, first, { done: true }), updateSet(id, second, { reps: 5 })])

    const { sets } = (await workout(id)).exercises[0]
    expect(sets[0].done).toBe(true)
    expect(sets[1].reps).toBe(5)
  })

  it('copies the last set, not done', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await updateSet(id, await setId(id, 0, 2), { weight: 145, reps: 6, done: true })
    await addSet(id, await exerciseId(id, 0))

    expect(plain((await workout(id)).exercises[0].sets[3])).toEqual({ weight: 145, unit: 'lb', reps: 6, done: false })
  })

  it('adds a set from history when none are left', async () => {
    await logBench(135, 5)
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    for (let i = 0; i < 3; i++) await removeSet(id, await setId(id, 0, 0))
    await addSet(id, await exerciseId(id, 0))

    expect((await workout(id)).exercises[0].sets.map(plain)).toEqual([{ weight: 135, unit: 'lb', reps: 5, done: false }])
  })

  it('adds a default set when none are left and there is no history', async () => {
    const id = await startWorkout()
    await addExercise(id, 'deadlift')
    for (let i = 0; i < 3; i++) await removeSet(id, await setId(id, 0, 0))
    await addSet(id, await exerciseId(id, 0))

    expect((await workout(id)).exercises[0].sets.map(plain)).toEqual([{ weight: 0, unit: 'lb', reps: 8, done: false }])
  })

  it('removes the chosen set and exercise, and ignores ids that are gone', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await addExercise(id, 'deadlift')
    await updateSet(id, await setId(id, 0, 1), { reps: 5 })

    const gone = await setId(id, 0, 0)
    await removeSet(id, gone)
    await removeSet(id, gone)
    await updateSet(id, gone, { done: true })
    await removeExercise(id, 'gone')
    await addSet(id, 'gone')

    expect((await workout(id)).exercises.map((e) => e.sets.map((s) => s.reps))).toEqual([
      [5, 8],
      [8, 8, 8],
    ])

    await removeExercise(id, await exerciseId(id, 0))
    expect((await workout(id)).exercises.map((e) => e.exerciseId)).toEqual(['deadlift'])
  })
})

describe('finishing', () => {
  it('returns false and stays active with nothing done', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')

    expect(await finish(id)).toBe(false)
    expect((await workout(id)).status).toBe('active')
    expect((await workout(id)).exercises[0].sets).toHaveLength(3)
  })

  it('keeps only done sets and drops the rest timer', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await updateSet(id, await setId(id, 0, 0), { done: true })
    await setRest(id, 1000)

    expect(await finish(id)).toBe(true)

    const w = await workout(id)
    expect(w.status).toBe('finished')
    expect(w.exercises[0].sets).toHaveLength(1)
    expect(w).not.toHaveProperty('restEndsAt')
  })

  it('leaves a finished workout unchanged', async () => {
    const id = await logBench(135, 8)
    const before = await workout(id)

    await addExercise(id, 'deadlift')
    await updateSet(id, await setId(id, 0, 0), { weight: 1 })
    await addSet(id, await exerciseId(id, 0))
    await removeSet(id, await setId(id, 0, 0))
    await removeExercise(id, await exerciseId(id, 0))
    await setRest(id, 1000)
    expect(await finish(id)).toBe(true)

    expect(await workout(id)).toEqual(before)
  })

  it('deletes a workout', async () => {
    const id = await logBench(135, 8)
    await deleteWorkout(id)

    expect(await db.workouts.count()).toBe(0)
  })
})

describe('previous sets', () => {
  it('come from the most recent finished workout with that exercise', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(1000)
    await logBench(135, 8)
    now.mockReturnValue(2000)
    await logBench(145, 6)
    now.mockReturnValue(3000)
    const active = await startWorkout()
    await addExercise(active, 'bench-press')
    await updateSet(active, await setId(active, 0, 0), { weight: 200, done: true })

    expect((await previousSets('bench-press'))?.map(plain)).toEqual([{ weight: 145, unit: 'lb', reps: 6, done: true }])
    expect(await previousSets('deadlift')).toBeUndefined()
  })
})

describe('an exercise that appeared more than once last time', () => {
  const lift = (id: string, exerciseId: string, ...weights: number[]) => ({
    id,
    exerciseId,
    sets: weights.map((weight, i) => ({ id: `${id}-${i}`, weight, unit: 'lb' as const, reps: 8, done: true })),
  })
  const weights = async (id: string) => (await workout(id)).exercises.map((e) => e.sets.map((s) => s.weight))
  const bench = { exerciseId: 'bench-press', targetSets: 2 }
  const start = async (...items: { exerciseId: string; targetSets: number }[]) => {
    await saveRoutine({ id: 'push', name: 'Push day', items })
    return startWorkout('push')
  }

  beforeEach(async () => {
    await db.workouts.add({
      id: 'last',
      name: 'Old',
      status: 'finished',
      startedAt: 1000,
      finishedAt: 2000,
      exercises: [lift('a', 'bench-press', 135, 145), lift('b', 'dip', 0), lift('c', 'bench-press', 95)],
    })
  })

  it('fills each entry in from the same entry last time, and a further one from all sets', async () => {
    const id = await start(bench, { exerciseId: 'dip', targetSets: 1 }, bench, { ...bench, targetSets: 3 })
    expect(await weights(id)).toEqual([[135, 145], [0], [95, 95], [135, 145, 95]])
  })

  it('fills a single entry in from all sets', async () => {
    expect(await weights(await start({ ...bench, targetSets: 3 }))).toEqual([[135, 145, 95]])
  })

  it('counts entries added or swapped in during the workout', async () => {
    const id = await start({ ...bench, targetSets: 1 }, { exerciseId: 'dip', targetSets: 2 })
    await swapExercise(id, await exerciseId(id, 1), 'bench-press')
    expect(await weights(id)).toEqual([[135], [95, 95]])
    await removeExercise(id, await exerciseId(id, 1))
    await addExercise(id, 'bench-press')
    expect(await weights(id)).toEqual([[135], [95, 95, 95]])
  })

  it('leaves no trace of this in the finished workout', async () => {
    const id = await start(bench, bench)
    await updateSet(id, await setId(id, 1, 0), { done: true })
    await finish(id)
    expect(Object.keys((await workout(id)).exercises[0]).sort()).toEqual(['exerciseId', 'id', 'sets'])
  })
})

describe('exercises and settings', () => {
  it('creates a custom exercise with a trimmed name', async () => {
    const id = await createExercise('  Sled push ', 'Legs')

    expect(await db.exercises.get(id)).toEqual({ id, name: 'Sled push', muscle: 'Legs', custom: true })
  })

  it('rejects a blank or duplicate name, ignoring case', async () => {
    await expect(createExercise('bench press', 'Chest')).rejects.toThrow('already exists')
    await expect(createExercise('   ', 'Chest')).rejects.toThrow('name')
    expect(await db.exercises.count()).toBe(STARTER_EXERCISES.length)
  })

  it('changes only the given setting', async () => {
    await saveSettings({ restSeconds: 120 })

    expect(await db.settings.get('settings')).toEqual({ id: 'settings', unit: 'lb', restSeconds: 120 })
  })
})

describe('notes', () => {
  const pushDay = {
    id: 'push',
    name: 'Push day',
    items: [
      { exerciseId: 'bench-press', targetSets: 2, note: 'wide grip' },
      { exerciseId: 'dip', targetSets: 1 },
    ],
  }

  it('are copied from the routine, which stays as it was when they change', async () => {
    await saveRoutine(pushDay)
    const id = await startWorkout('push')
    const [bench, dip] = (await workout(id)).exercises
    expect(bench.note).toBe('wide grip')
    expect(dip).not.toHaveProperty('note')

    await setNote(id, bench.id, 'close grip')
    expect((await workout(id)).exercises[0].note).toBe('close grip')
    expect(await db.routines.get('push')).toEqual(pushDay)
  })

  it('are trimmed, cut at 200 characters and removed when blank', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    const bench = await exerciseId(id, 0)

    await setNote(id, bench, '  wide grip\n')
    expect((await workout(id)).exercises[0].note).toBe('wide grip')
    await setNote(id, bench, 'x'.repeat(201))
    expect((await workout(id)).exercises[0].note).toBe('x'.repeat(200))
    await setNote(id, bench, '  ')
    expect((await workout(id)).exercises[0]).not.toHaveProperty('note')
  })

  it('stay with the exercise when the workout is finished', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await setNote(id, await exerciseId(id, 0), 'wide grip')
    await updateSet(id, await setId(id, 0, 0), { done: true })
    await finish(id)
    expect((await workout(id)).exercises[0].note).toBe('wide grip')
  })
})

describe('swapping an exercise', () => {
  const routine = {
    id: 'pull',
    name: 'Pull day',
    items: [
      { exerciseId: 'deadlift', targetSets: 3, note: 'straps' },
      { exerciseId: 'pull-up', targetSets: 2 },
    ],
  }

  /** A workout from the routine, with this many sets of its first exercise done. */
  async function start(doneSets: number) {
    await logBench(135, 6)
    await saveRoutine(routine)
    const id = await startWorkout('pull')
    for (let i = 0; i < doneSets; i++) await updateSet(id, await setId(id, 0, i), { weight: 225, reps: 5, done: true })
    return id
  }

  const contents = async (id: string) =>
    (await workout(id)).exercises.map((e) => ({ exerciseId: e.exerciseId, note: e.note, sets: e.sets.map(plain) }))
  const lb = (weight: number, reps: number, done = false): SetEntry => ({ weight, unit: 'lb', reps, done })
  const pullUps = { exerciseId: 'pull-up', note: undefined, sets: [lb(0, 8), lb(0, 8)] }
  const bench = (count: number) => ({
    exerciseId: 'bench-press',
    note: undefined,
    sets: Array<SetEntry>(count).fill(lb(135, 6)),
  })
  const deadlift = (count: number) => ({
    exerciseId: 'deadlift',
    note: 'straps',
    sets: Array<SetEntry>(count).fill(lb(225, 5, true)),
  })

  afterEach(async () => {
    expect(await db.routines.get('pull')).toEqual(routine)
    const all = (await db.workouts.toArray()).flatMap((w) => w.exercises.flatMap((e) => [e.id, ...e.sets.map((s) => s.id)]))
    expect(all.every(Boolean)).toBe(true)
    expect(new Set(all).size).toBe(all.length)
  })

  it('replaces it in place, with as many sets, when none is done', async () => {
    const id = await start(0)
    await swapExercise(id, await exerciseId(id, 0), 'bench-press')
    expect(await contents(id)).toEqual([bench(3), pullUps])
    expect((await workout(id)).exercises[0]).not.toHaveProperty('note')
  })

  it('keeps the done sets and puts the new exercise after them with the rest', async () => {
    const id = await start(1)
    await swapExercise(id, await exerciseId(id, 0), 'bench-press')
    expect(await contents(id)).toEqual([deadlift(1), bench(2), pullUps])
  })

  it('adds the new exercise with one set when all are done', async () => {
    const id = await start(3)
    await swapExercise(id, await exerciseId(id, 0), 'bench-press')
    expect(await contents(id)).toEqual([deadlift(3), bench(1), pullUps])
  })

  it('gives the new exercise a set when the old one has none', async () => {
    const id = await start(0)
    for (let i = 0; i < 3; i++) await removeSet(id, await setId(id, 0, 0))
    await swapExercise(id, await exerciseId(id, 0), 'bench-press')
    expect(await contents(id)).toEqual([bench(1), pullUps])
  })

  it('changes nothing for the same exercise or one that is gone', async () => {
    const id = await start(1)
    const before = await workout(id)
    await swapExercise(id, await exerciseId(id, 0), 'deadlift')
    await swapExercise(id, 'gone', 'bench-press')
    expect(await workout(id)).toEqual(before)
  })
})

describe('rep targets and the routine', () => {
  const pushDay = {
    id: 'push',
    name: 'Push day',
    items: [
      { exerciseId: 'bench-press', targetSets: 2, targetReps: 12 },
      { exerciseId: 'dip', targetSets: 1 },
    ],
  }

  it('are copied when a routine is started, and kept when it is finished', async () => {
    await saveRoutine(pushDay)
    const id = await startWorkout('push')
    const started = await workout(id)
    expect(started.routineId).toBe('push')
    expect(started.exercises[0].targetReps).toBe(12)
    expect(started.exercises[1]).not.toHaveProperty('targetReps')

    await updateSet(id, await setId(id, 0, 0), { done: true })
    await finish(id)
    const finished = await workout(id)
    expect(finished.routineId).toBe('push')
    expect(finished.exercises[0].targetReps).toBe(12)
  })

  it('are missing in a workout without a routine', async () => {
    const id = await startWorkout()
    await addExercise(id, 'dip')
    expect(await workout(id)).not.toHaveProperty('routineId')
    expect((await workout(id)).exercises[0]).not.toHaveProperty('targetReps')
  })

  it('do not pass to the exercise swapped in', async () => {
    await saveRoutine(pushDay)
    const id = await startWorkout('push')
    await updateSet(id, await setId(id, 0, 0), { done: true })
    await swapExercise(id, await exerciseId(id, 0), 'pull-up')
    expect((await workout(id)).exercises.map((e) => [e.exerciseId, e.targetReps])).toEqual([
      ['bench-press', 12],
      ['pull-up', undefined],
      ['dip', undefined],
    ])
    expect((await workout(id)).exercises[1]).not.toHaveProperty('targetReps')
  })
})

it('changes several sets at once, but none that is done', async () => {
  const id = await startWorkout()
  await addExercise(id, 'bench-press')
  const [first, second, third] = (await workout(id)).exercises[0].sets
  await updateSet(id, first.id, { done: true })
  await updateSetsLeft(id, [first.id, second.id], { weight: 125, reps: 12 })
  expect((await workout(id)).exercises[0].sets).toEqual([
    { ...first, done: true },
    { ...second, weight: 125, reps: 12 },
    third,
  ])
})

describe('the current exercise', () => {
  /** A workout with bench press and dips, the first of them current. */
  async function start() {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await addExercise(id, 'dip')
    await setCurrent(id, await exerciseId(id, 0))
    return id
  }
  const current = async (id: string) => (await workout(id)).currentId

  it('is saved, and stays when the id given is not in the workout', async () => {
    const id = await start()
    const dip = await exerciseId(id, 1)
    await setCurrent(id, dip)
    expect(await current(id)).toBe(dip)
    await setCurrent(id, 'gone')
    await setCurrent('gone', dip)
    expect(await current(id)).toBe(dip)
  })

  it('is unset when it is removed, and stays when another is', async () => {
    const id = await start()
    const bench = await exerciseId(id, 0)
    await removeExercise(id, await exerciseId(id, 1))
    expect(await current(id)).toBe(bench)
    await removeExercise(id, bench)
    expect(await workout(id)).not.toHaveProperty('currentId')
  })

  it('passes to the exercise given when the one shown is removed, unless that is gone', async () => {
    const id = await start()
    const [bench, dip] = (await workout(id)).exercises
    await removeExercise(id, bench.id, dip.id)
    expect(await current(id)).toBe(dip.id)
    await removeExercise(id, dip.id, bench.id)
    expect(await workout(id)).not.toHaveProperty('currentId')
  })

  it.each([0, 1])('moves to the exercise swapped in for it, with %d sets done', async (done) => {
    const id = await start()
    if (done) await updateSet(id, await setId(id, 0, 0), { done: true })
    await swapExercise(id, await exerciseId(id, 0), 'pull-up')
    const added = (await workout(id)).exercises.find((e) => e.exerciseId === 'pull-up')!
    expect(await current(id)).toBe(added.id)
  })

  it('moves on with the last set done, also when none was stored, and a repeat changes nothing', async () => {
    const id = await startWorkout()
    await addExercise(id, 'bench-press')
    await addExercise(id, 'dip')
    const [bench, dip] = (await workout(id)).exercises
    const expected = [bench.id, bench.id, dip.id]
    for (const [i, set] of bench.sets.entries()) {
      await completeSet(id, set.id, 1000 + i)
      expect(await workout(id)).toMatchObject({ currentId: expected[i], restEndsAt: 1000 + i })
    }
    await setCurrent(id, bench.id)
    await completeSet(id, bench.sets[2].id, 9000)
    expect(await workout(id)).toMatchObject({ currentId: bench.id, restEndsAt: 1002 })

    for (const set of dip.sets) await completeSet(id, set.id, 1)
    expect(await current(id)).toBe(dip.id)
    expect((await workout(id)).exercises.flatMap((e) => e.sets).every((s) => s.done)).toBe(true)
  })

  it('stays when another exercise is swapped', async () => {
    const id = await start()
    await swapExercise(id, await exerciseId(id, 1), 'pull-up')
    expect(await current(id)).toBe(await exerciseId(id, 0))
  })

  it('is dropped on finishing and cannot be set afterwards', async () => {
    const id = await start()
    const bench = await exerciseId(id, 0)
    await updateSet(id, await setId(id, 0, 0), { done: true })
    await finish(id)
    await setCurrent(id, bench)
    expect(await workout(id)).not.toHaveProperty('currentId')
  })
})

describe('timed exercises', () => {
  const sets = async (id: string) => (await workout(id)).exercises.map((e) => e.sets.map(({ id: _, ...s }) => s))
  const hold = (seconds: number, done = false): SetEntry => ({ weight: 0, unit: 'lb', reps: 0, seconds, done })
  const lift: SetEntry = { weight: 0, unit: 'lb', reps: 8, done: false }

  /** A finished workout with one set of planks. */
  async function logPlank(seconds: number) {
    const id = await startWorkout()
    await addExercise(id, 'plank')
    await updateSet(id, await setId(id, 0, 0), { seconds, done: true })
    await finish(id)
  }

  it('start at 30 seconds, and later at the duration of last time', async () => {
    const id = await startWorkout()
    await addExercise(id, 'plank')
    expect(await sets(id)).toEqual([[hold(30), hold(30), hold(30)]])
    await deleteWorkout(id)

    await logPlank(65)
    await saveRoutine({ id: 'core', name: 'Core', items: [{ exerciseId: 'plank', targetSets: 2 }] })
    expect(await sets(await startWorkout('core'))).toEqual([[hold(65), hold(65)]])
  })

  it('get another set of the same kind, also when none are left', async () => {
    const id = await startWorkout()
    await addExercise(id, 'plank')
    await updateSet(id, await setId(id, 0, 2), { seconds: 50, done: true })
    await addSet(id, await exerciseId(id, 0))
    expect((await sets(id))[0].slice(2)).toEqual([hold(50, true), hold(50)])

    for (let i = 0; i < 4; i++) await removeSet(id, await setId(id, 0, 0))
    await addSet(id, await exerciseId(id, 0))
    expect(await sets(id)).toEqual([[hold(30)]])
  })

  it('and others give sets of their own kind when swapped', async () => {
    const id = await startWorkout()
    await addExercise(id, 'dip')
    await swapExercise(id, await exerciseId(id, 0), 'plank')
    expect(await sets(id)).toEqual([[hold(30), hold(30), hold(30)]])

    await updateSet(id, await setId(id, 0, 0), { seconds: 40, done: true })
    await swapExercise(id, await exerciseId(id, 0), 'dip')
    expect(await sets(id)).toEqual([[hold(40, true)], [lift, lift]])
  })

  it('can be created', async () => {
    const id = await createExercise('Wall sit', 'Legs', true)
    expect(await db.exercises.get(id)).toEqual({ id, name: 'Wall sit', muscle: 'Legs', custom: true, timed: true })
    expect(await db.exercises.get(await createExercise('Sled push', 'Legs'))).not.toHaveProperty('timed')
  })
})

describe('ids', () => {
  it('are given to every exercise and set, and never copied', async () => {
    await logBench(135, 8)
    await saveRoutine({
      id: 'push',
      name: 'Push day',
      items: [
        { exerciseId: 'bench-press', targetSets: 3 },
        { exerciseId: 'bench-press', targetSets: 2 },
      ],
    })
    const id = await startWorkout('push')
    await addExercise(id, 'bench-press')
    await addSet(id, await exerciseId(id, 0))

    const all = (await db.workouts.toArray()).flatMap((w) => w.exercises.flatMap((e) => [e.id, ...e.sets.map((s) => s.id)]))
    // One exercise with one set in history, then three exercises with 4, 2 and 3 sets.
    expect(all).toHaveLength(2 + 3 + 9)
    expect(all.every(Boolean)).toBe(true)
    expect(new Set(all).size).toBe(all.length)
  })

  it('are unique without crypto.randomUUID, as on a plain http address', () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })

    expect(new Set(Array.from({ length: 100 }, newId)).size).toBe(100)
  })
})

describe('saving an edited workout', () => {
  const edited = (w: StoredWorkout, weight: number): StoredWorkout => ({
    ...w,
    exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, weight })) })),
  })

  it('replaces it as a whole', async () => {
    const opened = await workout(await logBench(135, 8))
    await saveFinishedWorkout(edited(opened, 145), opened)
    expect(await workout(opened.id)).toStrictEqual(edited(opened, 145))
  })

  it('refuses an active or missing workout, one changed since, and one without sets', async () => {
    const opened = await workout(await logBench(135, 8))
    const activeId = await startWorkout()
    await addExercise(activeId, 'squat')
    const active = await workout(activeId)
    const before = await db.workouts.toArray()
    await expect(saveFinishedWorkout(edited(active, 5), active)).rejects.toThrow(/no longer/)
    await expect(saveFinishedWorkout({ ...opened, id: 'gone' }, { ...opened, id: 'gone' })).rejects.toThrow(/no longer/)
    await expect(saveFinishedWorkout(edited(opened, 5), edited(opened, 6))).rejects.toThrow(/changed/)
    const empty = { ...opened, exercises: opened.exercises.map((e) => ({ ...e, sets: [] })) }
    await expect(saveFinishedWorkout(empty, opened)).rejects.toThrow()
    expect(await db.workouts.toArray()).toStrictEqual(before)
  })
})
