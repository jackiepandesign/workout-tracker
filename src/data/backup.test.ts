import { STARTER_EXERCISES } from './starterExercises'
import { backupFileName, exportBackup, importBackup } from './backup'
import { db } from './db'
import { addExercise, ensureSeeded, finish, saveRoutine, saveSettings, setCurrent, setNote, setRest, startWorkout, updateSet } from './store'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const tables = () =>
  Promise.all([db.exercises.toArray(), db.routines.toArray(), db.workouts.toArray(), db.settings.toArray()])

async function clear() {
  await Promise.all(db.tables.map((t) => t.clear()))
}

/** A finished workout, an active one with a running rest, a routine and changed settings. */
async function fill() {
  await saveSettings({ unit: 'kg', restSeconds: 120 })
  await saveRoutine({ id: 'push', name: 'Push day', items: [{ exerciseId: 'bench-press', targetSets: 3 }] })
  const first = await startWorkout('push')
  const set = (await db.workouts.get(first))!.exercises[0].sets[0]
  await updateSet(first, set.id, { weight: 62.5, reps: 5, done: true })
  await finish(first)
  const active = await startWorkout()
  await addExercise(active, 'pull-up')
  await setRest(active, Date.now() + 60_000)
}

/** An active workout with one set of planks. */
async function fillTimed(seconds = 47) {
  const id = await startWorkout()
  await addExercise(id, 'plank')
  const [set] = (await db.workouts.get(id))!.exercises[0].sets
  await updateSet(id, set.id, { seconds, done: true })
}

/** An active workout from a routine, with every field that version 2 added. */
async function fillCoaching() {
  await saveSettings({ keepAwake: false })
  await saveRoutine({ id: 'push', name: 'Push day', items: [{ exerciseId: 'bench-press', targetSets: 3, targetReps: 12 }] })
  const id = await startWorkout('push')
  await setCurrent(id, (await db.workouts.get(id))!.exercises[0].id)
}

describe('export', () => {
  it('holds every table and the active workout', async () => {
    await fill()
    const file = JSON.parse(await exportBackup())

    expect(Object.keys(file)).toEqual(['app', 'version', 'exercises', 'routines', 'workouts', 'settings'])
    expect(file).toMatchObject({ app: 'workout-tracker', version: 1 })
    expect(file.exercises).toHaveLength(STARTER_EXERCISES.length)
    expect(file.routines).toEqual(await db.routines.toArray())
    expect(file.workouts).toEqual(await db.workouts.toArray())
    expect(file.workouts.map((w: { status: string }) => w.status).sort()).toEqual(['active', 'finished'])
    expect(file.settings).toEqual({ id: 'settings', unit: 'kg', restSeconds: 120 })
  })

  it('names the file after the local date', () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe('workout-backup-2026-01-05.json')
    expect(backupFileName(new Date(2026, 11, 30, 0, 1))).toBe('workout-backup-2026-12-30.json')
  })
})

describe('import', () => {
  it('gives identical data after export, clear, import, export', async () => {
    await fill()
    const before = await exportBackup()
    await clear()
    await importBackup(before)

    expect(await exportBackup()).toBe(before)
  })

  it('keeps notes', async () => {
    await db.routines.put({ id: 'push', name: 'Push', items: [{ exerciseId: 'dip', targetSets: 1, note: 'x'.repeat(200) }] })
    const id = await startWorkout('push')
    await setNote(id, (await db.workouts.get(id))!.exercises[0].id, 'wide grip')
    const before = await exportBackup()
    await clear()
    await importBackup(before)

    expect((await db.routines.get('push'))!.items[0].note).toBe('x'.repeat(200))
    expect((await db.workouts.get(id))!.exercises[0].note).toBe('wide grip')
  })

  it('restores a version 1 file unchanged', async () => {
    // As version 1 wrote it, with a workout in progress and none of the fields added later.
    const set = { weight: 95, unit: 'lb', reps: 10 }
    const file = {
      app: 'workout-tracker',
      version: 1,
      exercises: STARTER_EXERCISES,
      routines: [{ id: 'push', name: 'Push day', items: [{ exerciseId: 'bench-press', targetSets: 2, note: 'wide grip' }] }],
      workouts: [
        {
          id: 'a',
          name: 'Push day',
          status: 'finished',
          startedAt: 1000,
          finishedAt: 2000,
          exercises: [{ id: 'a1', exerciseId: 'bench-press', note: 'wide grip', sets: [{ ...set, done: true, id: 'a1s' }] }],
        },
        {
          id: 'b',
          name: 'Workout',
          status: 'active',
          startedAt: 3000,
          exercises: [{ id: 'b1', exerciseId: 'bench-press', sets: [{ ...set, done: false, id: 'b1s' }] }],
          restEndsAt: 4000,
        },
      ],
      settings: { id: 'settings', unit: 'lb', restSeconds: 90 },
    }
    await importBackup(JSON.stringify(file))

    const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)
    expect(JSON.parse(await exportBackup())).toEqual({ ...file, exercises: [...STARTER_EXERCISES].sort(byId) })
  })

  it('keeps rep targets, the routine and current exercise of a workout, and the screen setting', async () => {
    await fillCoaching()
    const before = await exportBackup()
    await clear()
    await importBackup(before)

    expect(await exportBackup()).toBe(before)
    const [workout] = await db.workouts.toArray()
    expect(workout).toMatchObject({ routineId: 'push', currentId: workout.exercises[0].id })
    expect(workout.exercises[0].targetReps).toBe(12)
    expect((await db.routines.get('push'))!.items[0].targetReps).toBe(12)
    expect((await db.settings.get('settings'))!.keepAwake).toBe(false)
  })

  it('accepts a workout whose routine was deleted, and targets of 1 and 100 reps', async () => {
    await fillCoaching()
    const file = JSON.parse(await exportBackup())
    file.routines = []
    file.workouts[0].exercises[0].targetReps = 1
    await expect(importBackup(JSON.stringify(file))).resolves.toBeUndefined()
    file.workouts[0].exercises[0].targetReps = 100
    await expect(importBackup(JSON.stringify(file))).resolves.toBeUndefined()
  })

  it('leaves out a current exercise that is not in the workout', async () => {
    await fillCoaching()
    const before = (await db.workouts.toArray())[0]
    const file = JSON.parse(await exportBackup())
    file.workouts[0].currentId = 'gone'
    await importBackup(JSON.stringify(file))

    const { currentId: _, ...rest } = before
    expect(await db.workouts.toArray()).toStrictEqual([rest])
  })

  it('restores a finished workout without a finish time', async () => {
    await fill()
    const file = JSON.parse(await exportBackup())
    const workout = file.workouts.find((w: { status: string }) => w.status === 'finished')
    delete workout.finishedAt
    await importBackup(JSON.stringify(file))

    expect(await db.workouts.get(workout.id)).toEqual(workout)
  })

  it('keeps durations', async () => {
    await fillTimed()
    const before = await exportBackup()
    await clear()
    await importBackup(before)

    expect(await exportBackup()).toBe(before)
    expect((await db.workouts.toArray())[0].exercises[0].sets[0]).toMatchObject({ weight: 0, reps: 0, seconds: 47 })
  })

  it.each([5, 3600])('accepts a set of %d seconds', async (seconds) => {
    await fillTimed(seconds)
    await expect(importBackup(await exportBackup())).resolves.toBeUndefined()
  })

  it("adds no second plank beside the user's own", async () => {
    const file = JSON.parse(await exportBackup())
    file.exercises = [{ id: 'mine', name: 'plank', muscle: 'Core', custom: true }]
    await importBackup(JSON.stringify(file))

    expect(await db.exercises.get('plank')).toBeUndefined()
    expect(await db.exercises.get('mine')).toEqual(file.exercises[0])
  })

  it('replaces what was there', async () => {
    const empty = await exportBackup()
    await fill()
    await importBackup(empty)

    expect(await exportBackup()).toBe(empty)
    expect(await db.workouts.count()).toBe(0)
    expect(await db.routines.count()).toBe(0)
  })

  it('adds back starter exercises that the file lacks', async () => {
    const file = JSON.parse(await exportBackup())
    file.exercises = [{ id: 'mine', name: 'Sled push', muscle: 'Legs', custom: true }]
    await importBackup(JSON.stringify(file))

    expect(await db.exercises.count()).toBe(STARTER_EXERCISES.length + 1)
    expect(await db.exercises.get('squat')).toBeDefined()
    expect(await db.exercises.get('mine')).toBeDefined()
  })

  it('accepts an empty exercise, an empty set list and zero weight and reps', async () => {
    await fill()
    const file = JSON.parse(await exportBackup())
    const active = file.workouts.find((w: { status: string }) => w.status === 'active')
    active.exercises[0].sets = []
    active.exercises.push({ id: 'e', exerciseId: 'dip', sets: [{ id: 's', weight: 0, unit: 'lb', reps: 0, done: false }] })

    await expect(importBackup(JSON.stringify(file))).resolves.toBeUndefined()
  })

  it('keeps the old data when a write fails midway', async () => {
    const empty = await exportBackup()
    await fill()
    const before = await tables()
    vi.spyOn(db.workouts, 'bulkAdd').mockRejectedValue(new Error('disk full'))

    await expect(importBackup(empty)).rejects.toThrow('disk full')
    expect(await tables()).toEqual(before)
  })
})

describe('rejected files', () => {
  const NOT_OURS = "This file isn't a Workout Tracker backup."
  const NEWER = 'This backup was made by a newer version of the app.'
  const DAMAGED = "This backup file is damaged, so it can't be restored."

  async function expectRejected(json: string, message: string) {
    const before = await tables()
    await expect(importBackup(json)).rejects.toThrow(new Error(message))
    expect(await tables()).toEqual(before)
  }

  it.each([
    ['text that is not JSON', 'not json', NOT_OURS],
    ['an empty file', '', NOT_OURS],
    ['an empty object', '{}', NOT_OURS],
    ['null', 'null', NOT_OURS],
    ['a list', '[]', NOT_OURS],
    ["another app's file", '{"app":"other","version":1}', NOT_OURS],
    ['version 2', '{"app":"workout-tracker","version":2}', NEWER],
    ['a version that is not a number', '{"app":"workout-tracker","version":"1"}', DAMAGED],
    ['no tables', '{"app":"workout-tracker","version":1}', DAMAGED],
  ])('rejects %s', async (_, json, message) => {
    await fill()
    await expectRejected(json, message)
  })

  // Each case damages one thing in a good file. JSON cannot hold Infinity, so 1e999 stands in for it.
  type File = any
  const finished = (f: File) => f.workouts.find((w: File) => w.status === 'finished')
  const active = (f: File) => f.workouts.find((w: File) => w.status === 'active')
  const exercise = (f: File) => finished(f).exercises[0]
  const set = (f: File) => exercise(f).sets[0]
  const item = (f: File) => f.routines[0].items[0]

  const damage: [string, (f: File) => unknown][] = [
    ['exercises that are not a list', (f) => (f.exercises = {})],
    ['routines that are missing', (f) => delete f.routines],
    ['workouts that are not a list', (f) => (f.workouts = 'none')],
    ['settings that are missing', (f) => delete f.settings],
    ['settings under another id', (f) => (f.settings.id = 'other')],
    ['an unknown unit in settings', (f) => (f.settings.unit = 'stone')],
    ['zero rest seconds', (f) => (f.settings.restSeconds = 0)],
    ['rest seconds as text', (f) => (f.settings.restSeconds = '90')],
    ['infinite rest seconds', (f) => (f.settings.restSeconds = '1e999')],
    ['an exercise that is null', (f) => f.exercises.push(null)],
    ['an exercise without an id', (f) => delete f.exercises[0].id],
    ['an exercise with a number for an id', (f) => (f.exercises[0].id = 7)],
    ['two exercises with one id', (f) => f.exercises.push({ ...f.exercises[0] })],
    ['an exercise name that is not text', (f) => (f.exercises[0].name = 5)],
    ['an exercise without a muscle', (f) => delete f.exercises[0].muscle],
    ['custom as text', (f) => (f.exercises[0].custom = 'no')],
    ['a routine without a name', (f) => delete f.routines[0].name],
    ['two routines with one id', (f) => f.routines.push({ ...f.routines[0] })],
    ['routine items that are not a list', (f) => (f.routines[0].items = null)],
    ['a routine exercise the file lacks', (f) => (item(f).exerciseId = 'nothing')],
    ['zero target sets', (f) => (item(f).targetSets = 0)],
    ['eleven target sets', (f) => (item(f).targetSets = 11)],
    ['half a target set', (f) => (item(f).targetSets = 2.5)],
    ['a routine note that is not text', (f) => (item(f).note = 5)],
    ['a routine note that is too long', (f) => (item(f).note = 'x'.repeat(201))],
    ['a workout note that is not text', (f) => (exercise(f).note = null)],
    ['a workout note that is too long', (f) => (exercise(f).note = 'x'.repeat(201))],
    ['a workout without a name', (f) => delete finished(f).name],
    ['two workouts with one id', (f) => (active(f).id = finished(f).id)],
    ['an unknown status', (f) => (finished(f).status = 'paused')],
    ['two active workouts', (f) => (finished(f).status = 'active')],
    ['a start time as text', (f) => (finished(f).startedAt = 'today')],
    ['no start time', (f) => delete finished(f).startedAt],
    ['a finish time that is null', (f) => (finished(f).finishedAt = null)],
    ['a rest end as text', (f) => (active(f).restEndsAt = 'soon')],
    ['workout exercises that are not a list', (f) => (finished(f).exercises = {})],
    ['a workout exercise without an id', (f) => delete exercise(f).id],
    ['a repeated workout exercise id', (f) => (active(f).exercises[0].id = exercise(f).id)],
    ['a workout exercise the file lacks', (f) => (exercise(f).exerciseId = 'nothing')],
    ['sets that are not a list', (f) => (exercise(f).sets = 3)],
    ['a set without an id', (f) => delete set(f).id],
    ['an empty set id', (f) => (set(f).id = '')],
    ['a repeated set id', (f) => (active(f).exercises[0].sets[0].id = set(f).id)],
    ['a weight of "abc"', (f) => (set(f).weight = 'abc')],
    ['a negative weight', (f) => (set(f).weight = -5)],
    ['a null weight', (f) => (set(f).weight = null)],
    ['an infinite weight', (f) => (set(f).weight = '1e999')],
    ['an unknown set unit', (f) => (set(f).unit = 'g')],
    ['negative reps', (f) => (set(f).reps = -1)],
    ['half a rep', (f) => (set(f).reps = 1.5)],
    ['reps as text', (f) => (set(f).reps = '5')],
    ['done as a number', (f) => (set(f).done = 1)],
    ['timed as text', (f) => (f.exercises[0].timed = 'yes')],
    ['zero target reps', (f) => (item(f).targetReps = 0)],
    ['101 target reps', (f) => (item(f).targetReps = 101)],
    ['half a target rep', (f) => (item(f).targetReps = 7.5)],
    ['target reps as text', (f) => (item(f).targetReps = '12')],
    ['zero target reps in a workout', (f) => (exercise(f).targetReps = 0)],
    ['101 target reps in a workout', (f) => (exercise(f).targetReps = 101)],
    ['target reps that are null in a workout', (f) => (exercise(f).targetReps = null)],
    ['a routine id that is not text', (f) => (finished(f).routineId = 7)],
    ['a current exercise that is not text', (f) => (active(f).currentId = null)],
    ['a screen setting as text', (f) => (f.settings.keepAwake = 'yes')],
    ['seconds on an untimed exercise', (f) => (set(f).seconds = 30)],
  ]

  it.each(damage)('rejects %s', async (_, spoil) => {
    await fill()
    const file = JSON.parse(await exportBackup())
    spoil(file)
    await expectRejected(JSON.stringify(file).replace('"1e999"', '1e999'), DAMAGED)
  })

  it.each<[string, object]>([
    ['no seconds', { seconds: undefined }],
    ['null seconds', { seconds: null }],
    ['zero seconds', { seconds: 0 }],
    ['negative seconds', { seconds: -30 }],
    ['4 seconds', { seconds: 4 }],
    ['3601 seconds', { seconds: 3601 }],
    ['half a second', { seconds: 30.5 }],
    ['seconds as text', { seconds: '30' }],
    ['weight', { weight: 10 }],
    ['reps', { reps: 8 }],
  ])('rejects a timed set with %s', async (_, spoiled) => {
    await fillTimed()
    const file = JSON.parse(await exportBackup())
    Object.assign(file.workouts[0].exercises[0].sets[0], spoiled)
    await expectRejected(JSON.stringify(file), DAMAGED)
  })
})
