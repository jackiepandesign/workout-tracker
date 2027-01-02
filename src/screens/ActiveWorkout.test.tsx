import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { allSaved } from '../components/useSaved'
import { db } from '../data/db'
import {
  completeSet,
  endSuperset,
  ensureSeeded,
  finish,
  removeExercise as removeExerciseFromStore,
  saveRoutine,
  saveSettings,
  setSuperset,
  startWorkout,
  swapExercise,
} from '../data/store'
import { answerable } from '../test/answerable'
import type { SetEntry, Unit, WorkoutExercise } from '../types'

const NOW = new Date('2026-12-30T10:00:00Z').getTime()

const set = (weight: number, reps: number, done = false, unit: Unit = 'lb'): SetEntry => ({ weight, unit, reps, done })
const bench = (...sets: SetEntry[]): WorkoutExercise => ({ exerciseId: 'bench-press', sets })

beforeEach(async () => {
  // Only the clock is fake; IndexedDB and the timer's ticks need real timers.
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const withIds = (exercises: WorkoutExercise[]) =>
  exercises.map((e, i) => ({ ...e, id: `e${i}`, sets: e.sets.map((s, j) => ({ ...s, id: `e${i}s${j}` })) }))

async function putActive(exercises: WorkoutExercise[], extra: { restEndsAt?: number } = {}) {
  await db.workouts.put({ id: 'now', name: 'Push day', status: 'active', startedAt: NOW, ...extra, exercises: withIds(exercises) })
}

async function putFinished(id: string, startedAt: number, exercises: WorkoutExercise[]) {
  await db.workouts.put({ id, name: 'Old', status: 'finished', startedAt, finishedAt: startedAt, exercises: withIds(exercises) })
}

async function open(path = '/workout/active') {
  window.location.hash = path
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('heading', { level: 1 })
  return user
}

const stored = async () => (await db.workouts.get('now'))!
/** The exercises of the active workout, whatever its id. */
const storedActive = async () => (await db.workouts.where('status').equals('active').first())!.exercises
const plain = ({ weight, unit, reps, done }: SetEntry): SetEntry => ({ weight, unit, reps, done })
/** The stored sets of each exercise, without ids. */
const storedSets = async () => (await stored()).exercises.map((e) => e.sets.map(plain))
const storedSet = async (exercise = 0, index = 0) => (await storedSets())[exercise][index]
const button = (name: string | RegExp) => screen.findByRole('button', { name })
/** The set that is open, with its controls. */
const row = (name: string) => screen.findByRole('group', { name })
/** The one-line button of a set that is not open. */
const line = (number: number) => button(new RegExp(`^Set ${number}(, done)?: `))
const lines = () => screen.queryAllByRole('button', { name: /^Set \d/ }).map((b) => b.getAttribute('aria-label'))
const doneButton = (number = 1, exercise = 'Bench press') => button(`Done · set ${number}, ${exercise}`)
/** The list of the workout's exercises, which it opens. */
async function openList() {
  fireEvent.click(await button(/show all$/))
  return within(await screen.findByRole('dialog', { name: 'Push day' }))
}
const removeExercise = async (name: string) =>
  fireEvent.click((await openList()).getByRole('button', { name: `Remove ${name}` }))
/** Opens the set if it is not open yet. */
const benchRow = async (number = 1) => {
  await screen.findByRole('region', { name: 'Bench press' })
  if (!screen.queryByRole('group', { name: `Bench press set ${number}` })) fireEvent.click(await line(number))
  const group = await row(`Bench press set ${number}`)
  return {
    weight: within(group).getByRole('textbox', { name: /weight/i }),
    reps: within(group).getByRole('textbox', { name: /reps/i }),
    moreWeight: within(group).getByRole('button', { name: /increase weight/i }),
    lessWeight: within(group).getByRole('button', { name: /decrease weight/i }),
    moreReps: within(group).getByRole('button', { name: /increase reps/i }),
  }
}

// One for all tests, because the app keeps the first audio context it makes.
const start = vi.fn()

function stubAudio() {
  start.mockClear()
  const node = () => ({
    connect: (next: unknown) => next,
    frequency: {},
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    start,
    stop: vi.fn(),
  })
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0
      resume = async () => {}
      createOscillator = node
      createGain = node
    },
  )
  return start
}

function failNextSave() {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(db.workouts, 'put').mockRejectedValueOnce(new Error('full'))
}

function typeWithoutLeaving(input: HTMLElement, value: string) {
  input.focus()
  fireEvent.change(input, { target: { value } })
}

/** Long enough for ticks, live queries and useSaved to come to rest. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)))

describe('sets', () => {
  it('stores a stepped weight and done', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const { moreWeight } = await benchRow()
    await user.click(moreWeight)
    await user.click(await doneButton())

    await waitFor(async () => expect(await storedSet()).toEqual(set(140, 8, true)))
    await waitFor(() => expect(lines()).toEqual(['Set 1, done: 140 lb × 8']))
  })

  it('restores the old weight when the typed one is cleared', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const { weight } = await benchRow()
    await user.clear(weight)
    expect(weight).toHaveValue('')
    await user.tab()

    expect(weight).toHaveValue('135')
    expect(await storedSet()).toEqual(set(135, 8))
  })

  it.each(['8.5', '8,5', '-3', 'x', ''])('rejects %j as reps', async (text) => {
    await putActive([bench(set(135, 10))])
    await open()
    const { reps } = await benchRow()
    reps.focus()
    fireEvent.change(reps, { target: { value: text } })
    fireEvent.blur(reps)

    expect(reps).toHaveValue('10')
    await settle()
    expect((await storedSet()).reps).toBe(10)
  })

  it('accepts a decimal comma and Enter for weight', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const { weight } = await benchRow()
    await user.clear(weight)
    await user.type(weight, '62,5{Enter}')

    expect(weight).toHaveValue('62.5')
    await waitFor(async () => expect((await storedSet()).weight).toBe(62.5))
  })

  it('saves a typed weight when Done is tapped, even if the tap does not leave the field', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const { weight } = await benchRow()
    weight.focus()
    fireEvent.change(weight, { target: { value: '150' } })
    fireEvent.click(await doneButton())

    await waitFor(async () => expect(await storedSet()).toEqual(set(150, 8, true)))
  })

  it('saves a typed weight before finishing', async () => {
    await putActive([bench(set(135, 8, true))])
    await open()
    typeWithoutLeaving((await benchRow()).weight, '150')
    fireEvent.click((await openList()).getByRole('button', { name: 'Finish' }))

    await waitFor(async () => expect((await stored()).status).toBe('finished'))
    expect((await storedSet()).weight).toBe(150)
  })

  it('steps from the number being typed', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const { weight, moreWeight } = await benchRow()
    weight.focus()
    fireEvent.change(weight, { target: { value: '150' } })
    fireEvent.click(moreWeight)

    expect(weight).toHaveValue('155')
    await waitFor(async () => expect((await storedSet()).weight).toBe(155))
  })

  it('counts every rapid tap', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const { weight, moreWeight, lessWeight, reps, moreReps } = await benchRow()
    for (let i = 0; i < 10; i++) fireEvent.click(moreWeight)
    fireEvent.click(lessWeight)
    for (let i = 0; i < 4; i++) fireEvent.click(moreReps)

    expect(weight).toHaveValue('180')
    expect(reps).toHaveValue('12')
    await waitFor(async () => expect(await storedSet()).toEqual(set(180, 12)))
    await settle()
    expect(weight).toHaveValue('180')
  })

  it('never goes below zero', async () => {
    await putActive([bench(set(5, 8))])
    await open()
    const { weight, lessWeight } = await benchRow()
    for (let i = 0; i < 3; i++) fireEvent.click(lessWeight)
    expect(weight).toHaveValue('0')
    await waitFor(async () => expect((await storedSet()).weight).toBe(0))
  })

  it('makes a done set not done again and leaves the rest alone', async () => {
    await putActive([bench(set(135, 8, true))], { restEndsAt: NOW + 40_000 })
    const user = await open()
    await user.click(await line(1))
    await user.click(await button('Undo Bench press set 1'))

    await waitFor(async () => expect(await storedSet()).toEqual(set(135, 8, false)))
    expect((await stored()).restEndsAt).toBe(NOW + 40_000)
  })

  it('shows weights in the current unit and converts only a set whose weight is edited', async () => {
    await saveSettings({ unit: 'kg' })
    await putActive([bench(set(135, 8), set(135, 8))])
    const user = await open()
    const first = await benchRow(1)
    expect(first.weight).toHaveValue('61')
    expect(lines()).toEqual(['Set 2: 61 kg × 8'])

    await user.click(first.moreReps)
    await user.click(await doneButton(1))
    await waitFor(async () => expect(await storedSet(0, 0)).toEqual(set(135, 9, true)))

    await user.click((await benchRow(2)).moreWeight)
    await waitFor(async () => expect(await storedSet(0, 1)).toEqual(set(63.5, 9, false, 'kg')))
  })

  it('adds and removes sets', async () => {
    await putActive([bench(set(135, 8, true), set(145, 5))])
    const user = await open()
    await user.click(await button('Add set to Bench press'))
    await line(3)
    await user.click(await button('Remove Bench press set 2'))

    await waitFor(async () => expect((await storedSets())[0]).toEqual([set(135, 8, true), set(145, 5)]))
  })

  it('asks before removing a done set', async () => {
    await putActive([bench(set(135, 8, true), set(145, 5))])
    const user = await open()
    await user.click(await line(1))
    await user.click(await button('Remove Bench press set 1'))
    expect(await screen.findByText('Remove Bench press set 1? It is done.')).toBeVisible()
    await user.click(await answerable('Keep set'))
    await settle()
    expect((await storedSets())[0]).toHaveLength(2)

    await user.click(await button('Remove Bench press set 1'))
    await user.click(await answerable('Yes, remove'))
    await waitFor(async () => expect((await storedSets())[0]).toEqual([set(145, 5)]))
  })

  it('takes the question back when the set is no longer done', async () => {
    await putActive([bench(set(135, 8, true))])
    const user = await open()
    await user.click(await line(1))
    await user.click(await button('Remove Bench press set 1'))
    await user.click(await button('Undo Bench press set 1'))
    expect(screen.queryByText(/It is done/)).not.toBeInTheDocument()
  })
})

describe('the numbers of a done set go on to the next ones', () => {
  const lastTime = () => putFinished('old', NOW - 3 * 24 * 60 * 60_000, [bench(set(110, 10, true), set(110, 10, true))])
  const typeWeight = async (user: ReturnType<typeof userEvent.setup>, number: number, weight: string) =>
    user.type((await benchRow(number)).weight, `${weight}{Enter}`)
  const expectSets = (...sets: SetEntry[]) => waitFor(async () => expect((await storedSets())[0]).toEqual(sets))

  it('once it is done, to those after it that had the same weight, and no others', async () => {
    await lastTime()
    await putActive([
      bench(set(45, 10), set(110, 10, true), set(110, 10), set(110, 10), set(120, 8)),
      { exerciseId: 'squat', sets: [set(110, 10)] },
    ])
    const user = await open()
    await typeWeight(user, 3, '135')
    await expectSets(set(45, 10), set(110, 10, true), set(135, 10), set(110, 10), set(120, 8))
    await user.click(await answerable('Done · set 3, Bench press'))
    await expectSets(set(45, 10), set(110, 10, true), set(135, 10, true), set(135, 10), set(120, 8))
    expect((await storedSets())[1]).toEqual([set(110, 10)])
  })

  it('goes by the weight that was lifted, not by those tried on the way', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(120, 10), set(110, 10))])
    const user = await open()
    await typeWeight(user, 1, '120')
    await typeWeight(user, 1, '45')
    await typeWeight(user, 1, '115')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(115, 10, true), set(120, 10), set(115, 10))
  })

  it('not from a warmup, but to a set whose reps were changed', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(110, 10), set(110, 10), set(110, 10))])
    const user = await open()
    await typeWeight(user, 1, '45')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(45, 10, true), set(110, 10), set(110, 10), set(110, 10))
    fireEvent.click((await benchRow(3)).moreReps)
    await typeWeight(user, 2, '120')
    await user.click(await answerable('Done · set 2, Bench press'))
    await expectSets(set(45, 10, true), set(120, 10, true), set(120, 11), set(120, 10))
  })

  it('a correction reaches only the sets that got their number from it', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(110, 10), set(110, 10), set(110, 10))])
    const user = await open()
    // A typing mistake, seen after Done.
    await typeWeight(user, 1, '155')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(155, 10, true), set(155, 10), set(155, 10), set(155, 10))
    await typeWeight(user, 4, '90')
    await typeWeight(user, 1, '115')
    await expectSets(set(115, 10, true), set(115, 10), set(115, 10), set(90, 10))
    // From here on they go by set 2.
    await user.click(await answerable('Close set 1, Bench press'))
    await user.click(await answerable('Done · set 2, Bench press'))
    await typeWeight(user, 1, '100')
    await expectSets(set(100, 10, true), set(115, 10, true), set(115, 10), set(90, 10))
    await typeWeight(user, 2, '120')
    await expectSets(set(100, 10, true), set(120, 10, true), set(120, 10), set(90, 10))
  })

  it('a mistake is also repaired with Undo, and a warmup gives the sets their own number back', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(110, 10), set(110, 10))])
    const user = await open()
    await typeWeight(user, 1, '500')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(500, 10, true), set(500, 10), set(500, 10))
    await benchRow(1)
    await user.click(await answerable('Undo Bench press set 1'))
    await typeWeight(user, 1, '115')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(115, 10, true), set(115, 10), set(115, 10))
    await typeWeight(user, 1, '45')
    await expectSets(set(45, 10, true), set(110, 10), set(110, 10))
  })

  it('a correction leaves alone what Use has set', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(110, 10), set(110, 10))])
    const user = await open()
    await typeWeight(user, 1, '100')
    await user.click(await answerable('Done · set 1, Bench press'))
    await user.click(await answerable(/^Use 115/))
    await expectSets(set(100, 10, true), set(115, 10), set(115, 10))
    await typeWeight(user, 1, '105')
    await expectSets(set(105, 10, true), set(115, 10), set(115, 10))
  })

  it('leaves the reps alone when there is a last time or a target', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(110, 10))])
    const user = await open()
    fireEvent.click((await benchRow(1)).moreReps)
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(110, 11, true), set(110, 10))

    cleanup()
    await db.workouts.clear()
    await putActive([{ ...bench(set(0, 10), set(0, 10)), targetReps: 10 }])
    const again = await open()
    fireEvent.click((await benchRow(1)).moreReps)
    await again.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(0, 11, true), set(0, 10))
  })

  it('with the reps, for an exercise done for the first time', async () => {
    await putActive([bench(set(0, 8), set(0, 8), set(0, 8))])
    const user = await open()
    await typeWeight(user, 1, '50')
    await user.type((await benchRow(1)).reps, '12{Enter}')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(50, 12, true), set(50, 12), set(50, 12))
  })

  it('to a set added in the meantime, and leaves nothing behind in the finished workout', async () => {
    await lastTime()
    await putActive([bench(set(110, 10))])
    const user = await open()
    await typeWeight(user, 1, '115')
    await user.click(await button('Add set to Bench press'))
    await line(2)
    await typeWeight(user, 1, '120')
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(120, 10, true), set(115, 10))
    await user.click(await answerable('Done · set 2, Bench press'))
    await user.click(await answerable('Finish'))
    await waitFor(async () => expect((await stored()).status).toBe('finished'))
    expect(JSON.stringify(await stored())).not.toMatch(/before|from/)
  })

  it('keeps all as it was when it cannot be saved, and goes on with the next try', async () => {
    await lastTime()
    await putActive([bench(set(110, 10), set(110, 10))])
    const user = await open()
    await typeWeight(user, 1, '115')
    await expectSets(set(115, 10), set(110, 10))
    failNextSave()
    await user.click(await answerable('Done · set 1, Bench press'))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect((await storedSets())[0]).toEqual([set(115, 10), set(110, 10)])
    await user.click(await answerable('Done · set 1, Bench press'))
    await expectSets(set(115, 10, true), set(115, 10))
  })
})

describe('superset', () => {
  const one = (exerciseId: string, count = 2): WorkoutExercise => ({
    exerciseId,
    sets: Array.from({ length: count }, () => set(50, 10)),
  })
  const shown = () => screen.getByRole('heading', { level: 2 }).textContent
  const link = async (user: ReturnType<typeof userEvent.setup>, name: string, other: RegExp) => {
    await user.click(await answerable(`Superset ${name}`))
    await user.click(within(await screen.findByRole('dialog', { name: 'Superset' })).getByRole('button', { name: other }))
  }
  const done = async (user: ReturnType<typeof userEvent.setup>) => user.click(await answerable(/^Done · set/))
  const links = async () => (await storedActive()).map((e) => (e as { superset?: string }).superset)

  it('goes round after every set, then on to the next exercise', async () => {
    await putActive([one('bench-press', 3), one('squat'), one('deadlift')])
    const user = await open()
    await link(user, 'Bench press', /^Squat/)
    expect(await screen.findByText('Superset with Squat')).toBeVisible()
    for (const next of ['Squat', 'Bench press', 'Squat', 'Bench press', 'Deadlift']) {
      await done(user)
      await waitFor(() => expect(shown()).toBe(next))
    }
    expect(screen.queryByText(/^Superset with/)).toBeNull()
  })

  it('takes three, lets one out again, and ends', async () => {
    await putActive([one('bench-press'), one('squat'), one('deadlift')])
    const user = await open()
    await link(user, 'Bench press', /^Deadlift/)
    await screen.findByText('Superset with Deadlift')
    await link(user, 'Bench press', /^Squat/)
    await screen.findByText('Superset with Squat, Deadlift')
    await link(user, 'Bench press', /^Deadlift/)
    await screen.findByText('Superset with Squat')
    await link(user, 'Bench press', /^End superset/)
    await waitFor(() => expect(screen.queryByText(/^Superset with/)).toBeNull())
    expect(await links()).toEqual([undefined, undefined, undefined])
  })

  it('stays when an exercise is swapped, and is gone when only one is left', async () => {
    await putActive([one('bench-press'), one('squat')])
    const { id } = (await stored()).exercises[0]
    await setSuperset('now', id, 'e1', true)
    await swapExercise('now', id, 'deadlift')
    const [first, second] = await links()
    expect(first).toBeDefined()
    expect(first).toBe(second)
    await removeExerciseFromStore('now', 'e1')
    expect(await links()).toEqual([undefined])
  })

  it('is there again the next time the routine is started, unless it was ended', async () => {
    const items = ['bench-press', 'squat', 'deadlift'].map((exerciseId) => ({ exerciseId, targetSets: 1 }))
    const routineId = 'legs'
    await saveRoutine({ id: routineId, name: 'Legs', items })
    const run = async (change?: (ids: string[], workoutId: string) => Promise<void>) => {
      const workoutId = await startWorkout(routineId)
      const before = await links()
      const exercises = await storedActive()
      const ids = exercises.map((e) => (e as unknown as { id: string }).id)
      await change?.(ids, workoutId)
      for (const e of exercises) await completeSet(workoutId, (e.sets[0] as unknown as { id: string }).id, NOW)
      await finish(workoutId)
      vi.setSystemTime(Date.now() + 60_000)
      return before
    }
    await run((ids, workoutId) => setSuperset(workoutId, ids[0], ids[2], true))
    const [first, second, third] = await run()
    expect(first).toBeDefined()
    expect([second, third]).toEqual([undefined, first])
    await run((ids, workoutId) => endSuperset(workoutId, ids[0]))
    expect(await run()).toEqual([undefined, undefined, undefined])
  })

  it('is known the next time for an exercise that was swapped, also after some sets', async () => {
    const items = ['bench-press', 'squat', 'deadlift'].map((exerciseId) => ({ exerciseId, targetSets: 2 }))
    await saveRoutine({ id: 'legs', name: 'Legs', items })
    const workoutId = await startWorkout('legs')
    const ids = async () =>
      (await storedActive()).map((e) => e as unknown as { id: string; exerciseId: string; sets: { id: string }[] })
    const [first, second] = await ids()
    await setSuperset(workoutId, first.id, second.id, true)
    await completeSet(workoutId, first.sets[0].id, NOW)
    await swapExercise(workoutId, first.id, 'lat-pulldown')
    for (const e of await ids()) for (const s of e.sets) await completeSet(workoutId, s.id, NOW)
    await finish(workoutId)
    vi.setSystemTime(Date.now() + 60_000)

    await startWorkout('legs')
    const [a, b, c] = await links()
    expect(a).toBeDefined()
    expect([b, c]).toEqual([a, undefined])
  })

  it('keeps the turn after a correction, and stays when only this exercise has sets left', async () => {
    await putActive([one('bench-press', 3), one('deadlift'), one('squat', 1)])
    const user = await open()
    await link(user, 'Bench press', /^Squat/)
    await screen.findByText('Superset with Squat')
    await done(user)
    await waitFor(() => expect(shown()).toBe('Squat'))
    await user.click(await answerable(/^Go to Bench press/))
    await benchRow(1)
    await user.click(await answerable('Close set 1, Bench press'))
    await waitFor(() => expect(shown()).toBe('Squat'))
    await done(user)
    await waitFor(() => expect(shown()).toBe('Bench press'))
    await done(user)
    await settle()
    expect(shown()).toBe('Bench press')
  })

  it('"Next" goes to the superset first', async () => {
    await putActive([one('bench-press', 1), one('deadlift'), one('squat')])
    const user = await open()
    await link(user, 'Bench press', /^Squat/)
    await screen.findByText('Superset with Squat')
    await done(user)
    await waitFor(() => expect(shown()).toBe('Squat'))
    await user.click(await answerable(/^Go to Bench press/))
    expect(await button('Next: Squat')).toBeVisible()
  })

  it('is not offered with a single exercise', async () => {
    await putActive([one('bench-press')])
    await open()
    expect(screen.queryByRole('button', { name: /^Superset/ })).toBeNull()
  })

  it('says so when it cannot be saved', async () => {
    await putActive([one('bench-press'), one('squat')])
    const user = await open()
    await user.click(await answerable('Superset Bench press'))
    failNextSave()
    await user.click(await answerable(/^Squat/))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(await links()).toEqual([undefined, undefined])
  })
})

describe('the clock of a timed set', () => {
  const plank = (...seconds: number[]): WorkoutExercise => ({
    exerciseId: 'plank',
    sets: seconds.map((s) => ({ weight: 0, unit: 'lb', reps: 0, seconds: s, done: false })),
  })
  const times = async () => (await stored()).exercises[0].sets.map((s) => [s.seconds, s.done])
  const start = async (user: ReturnType<typeof userEvent.setup>, number = 1) =>
    user.click(await answerable(`Start the clock, Plank set ${number}`))
  const clock = (number = 1) => screen.findByRole('timer', { name: `Time held, Plank set ${number}` })
  const done = async (user: ReturnType<typeof userEvent.setup>, number = 1) =>
    user.click(await answerable(`Done · set ${number}, Plank`))
  /** To this long after the start, whatever time the test itself took. */
  const hold = async (seconds: number) => {
    const { since } = (await stored()).holding!
    act(() => {
      vi.setSystemTime(since + seconds * 1000)
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  const started = () => waitFor(async () => expect((await stored()).holding).toBeDefined())

  it('ends the rest, counts on past the planned time, and Done logs what was held', async () => {
    await putFinished('old', NOW - 3 * 24 * 60 * 60_000, [plank(55, 55)])
    await putActive([plank(55, 55)], { restEndsAt: NOW + 60_000 })
    const beeps = stubAudio()
    const user = await open()
    await start(user)
    await clock()
    await started()
    expect((await stored()).restEndsAt).toBeUndefined()
    await hold(40)
    expect(await clock()).toHaveTextContent('0:40')
    expect(screen.getByText('of 0:55')).toBeVisible()
    expect(beeps).not.toHaveBeenCalled()
    await hold(55.2)
    expect(await screen.findByText('0:55 reached')).toBeVisible()
    await waitFor(() => expect(beeps).toHaveBeenCalledTimes(1))
    await hold(62.4)
    await done(user)
    await waitFor(async () => expect(await times()).toEqual([[62, true], [55, false]]))
    expect((await stored()).holding).toBeUndefined()
    expect(beeps).toHaveBeenCalledTimes(1)
  })

  it('logs a shorter hold, and Cancel keeps the planned time', async () => {
    await putActive([{ ...plank(55, 55), targetReps: undefined }])
    await putFinished('old', NOW - 3 * 24 * 60 * 60_000, [plank(55, 55)])
    const user = await open()
    await start(user)
    await started()
    await hold(9)
    await user.click(await answerable('Cancel the clock, Plank set 1'))
    await waitFor(async () => expect((await stored()).holding).toBeUndefined())
    expect(await times()).toEqual([[55, false], [55, false]])
    await start(user)
    await started()
    await hold(31)
    await done(user)
    await waitFor(async () => expect(await times()).toEqual([[31, true], [55, false]]))
  })

  it('without Start, Done logs the planned time', async () => {
    await putActive([plank(55)])
    const user = await open()
    await done(user)
    await waitFor(async () => expect(await times()).toEqual([[55, true]]))
  })

  it('goes on when the app is opened again', async () => {
    await putActive([plank(55)])
    const user = await open()
    await start(user)
    await started()
    cleanup()
    await hold(25)
    await open()
    expect(await clock()).toHaveTextContent('0:25')
  })

  it('keeps the held time when it cannot be saved at once', async () => {
    await putActive([plank(55)])
    const user = await open()
    await start(user)
    await started()
    await hold(40)
    failNextSave()
    await done(user)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(await times()).toEqual([[55, false]])
    await hold(44)
    await done(user)
    await waitFor(async () => expect(await times()).toEqual([[44, true]]))
  })

  it('opens the set being held, also after opening the app again', async () => {
    await putActive([plank(55, 50)])
    const user = await open()
    await user.click(await line(2))
    await start(user, 2)
    await started()
    await hold(20)
    cleanup()
    await open()
    expect(await clock(2)).toBeVisible()
    await hold(30)
    await done(user, 2)
    await waitFor(async () => expect(await times()).toEqual([[55, false], [30, true]]))
  })

  it('goes back to the set being held after Undo or Close of another one, also in a superset', async () => {
    await putActive([plank(55, 55, 55), bench(set(50, 10), set(50, 10))])
    await setSuperset('now', 'e0', 'e1', true)
    const user = await open()
    await done(user)
    await user.click(await answerable(/^Go to Plank/))
    await start(user, 2)
    await started()
    await hold(30)
    await user.click(await line(1))
    await user.click(await answerable('Close set 1, Plank'))
    expect(await clock(2)).toBeVisible()
    await user.click(await line(1))
    await user.click(await answerable('Undo Plank set 1'))
    expect(await clock(2)).toBeVisible()
    await done(user, 2)
    await waitFor(async () => expect(await times()).toEqual([[55, false], [30, true], [30, false]]))
  })

  it('asks before Remove drops a longer hold', async () => {
    await putActive([plank(55, 55)])
    const user = await open()
    await start(user)
    await started()
    await hold(40)
    await user.click(await answerable('Remove Plank set 1'))
    await user.click(await answerable('Keep set'))
    expect(await clock()).toBeVisible()
    await user.click(await answerable('Remove Plank set 1'))
    await user.click(await answerable('Yes, remove'))
    await waitFor(async () => expect(await times()).toEqual([[55, false]]))
  })

  it('asks before a longer hold is dropped', async () => {
    await putActive([plank(55)])
    const user = await open()
    await start(user)
    await started()
    await hold(40)
    await user.click(await answerable('Cancel the clock, Plank set 1'))
    await user.click(await answerable('Keep going'))
    expect((await stored()).holding).toBeDefined()
    expect(await clock()).toBeVisible()
    await user.click(await answerable('Cancel the clock, Plank set 1'))
    await user.click(await answerable('Yes, drop it'))
    await waitFor(async () => expect((await stored()).holding).toBeUndefined())
    expect(await times()).toEqual([[55, false]])
  })

  it('ends with its set, and is not there for weights', async () => {
    await putActive([plank(55, 55), bench(set(50, 10))])
    const user = await open()
    await start(user)
    await started()
    await user.click(await answerable('Remove Plank set 1'))
    await waitFor(async () => expect((await stored()).holding).toBeUndefined())
    await user.click(await answerable(/^Go to Bench press/))
    await benchRow(1)
    expect(screen.queryByRole('button', { name: /^Start the clock/ })).toBeNull()
  })
})

describe('last time', () => {
  it.each<[string, Unit, SetEntry[], string]>([
    ['equal weights', 'lb', [set(135, 8, true), set(135, 8, true), set(135, 7, true)], 'Last time: 135 × 8, 8, 7'],
    ['different weights', 'lb', [set(135, 8, true), set(145, 5, true)], 'Last time: 135 × 8, 145 × 5'],
    ['no weight', 'lb', [set(0, 12, true), set(0, 10, true)], 'Last time: 12, 10'],
    ['another unit', 'kg', [set(135, 8, true), set(135, 7, true)], 'Last time: 61 × 8, 7'],
  ])('shows %s', async (_, unit, sets, text) => {
    await saveSettings({ unit })
    await putFinished('older', NOW - 2000, [bench(set(95, 5, true))])
    await putFinished('newer', NOW - 1000, [bench(...sets)])
    await putActive([bench(set(135, 8))])
    await open()
    expect(await screen.findByText(text)).toBeVisible()
  })

  it('includes the distinct notes of last time', async () => {
    await putFinished('older', NOW - 1000, [
      { ...bench(set(135, 8, true)), note: 'wide grip' },
      { ...bench(set(135, 7, true)), note: 'wide grip' },
      { ...bench(set(135, 6, true)), note: 'paused' },
      bench(set(135, 5, true)),
    ])
    await putActive([bench(set(135, 8))])
    await open()
    expect(await screen.findByText('Last time (wide grip, paused): 135 × 8, 7, 6, 5')).toBeVisible()
  })

  it('shows each entry of a repeated exercise the sets it was filled in from, also after a removal', async () => {
    await putFinished('older', NOW - 1000, [
      { ...bench(set(135, 8, true)), note: 'wide grip' },
      { ...bench(set(95, 12, true)), note: 'close grip' },
    ])
    const item = { exerciseId: 'bench-press', targetSets: 1 }
    await saveRoutine({ id: 'push', name: 'Push day', items: [item, item] })
    await startWorkout('push')
    const user = await open()
    expect(await screen.findByText('Last time (wide grip): 135 × 8')).toBeVisible()
    await user.click(await button(/^Go to Bench press \(2\),/))
    expect(await screen.findByText('Last time (close grip): 95 × 12')).toBeVisible()

    await removeExercise('Bench press')
    await waitFor(async () => expect(await storedActive()).toHaveLength(1))
    cleanup()
    await open()
    expect(await screen.findByText('Last time (close grip): 95 × 12')).toBeVisible()
    expect((await benchRow()).weight).toHaveValue('95')
  })

  it('shows nothing without history', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    await benchRow()
    await settle()
    expect(screen.queryByText(/last time/i)).not.toBeInTheDocument()
  })
})

describe('rest timer', () => {
  it('keeps its place across a remount and says when the rest is over', async () => {
    await putActive([bench(set(135, 8), set(135, 8))])
    const user = await open()
    await user.click(await doneButton())
    expect(await screen.findByText('1:30')).toBeVisible()

    cleanup()
    vi.setSystemTime(NOW + 30_000)
    const again = await open()
    expect(await screen.findByText('1:00')).toBeVisible()

    vi.setSystemTime(NOW + 95_000)
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Rest over')).toBeVisible()

    await again.click(await doneButton(2))
    expect(await screen.findByText('1:30')).toBeVisible()
  })

  it('uses the rest length from settings', async () => {
    await saveSettings({ restSeconds: 150 })
    await putActive([bench(set(135, 8))])
    const user = await open()
    await user.click(await doneButton())
    expect(await screen.findByText('2:30')).toBeVisible()
  })

  it('adjusts by 15 seconds, counting rapid taps, and skips', async () => {
    await putActive([bench(set(135, 8, true))], { restEndsAt: NOW + 60_000 })
    const user = await open()
    const more = await button(/15 seconds more/)
    for (let i = 0; i < 3; i++) fireEvent.click(more)
    expect(screen.getByText('1:45')).toBeVisible()
    fireEvent.click(await button(/15 seconds less/))
    await waitFor(async () => expect((await stored()).restEndsAt).toBe(NOW + 90_000))

    await user.click(await button('Skip rest'))
    expect(screen.queryByRole('region', { name: 'Rest timer' })).not.toBeInTheDocument()
    await waitFor(async () => expect(await stored()).not.toHaveProperty('restEndsAt'))
  })

  it.each([/15 seconds less/, /15 seconds more/, 'Skip rest'])('lets the beep sound after a tap on %s', async (name) => {
    const resume = vi.fn(async () => {})
    vi.stubGlobal('AudioContext', class { resume = resume })
    // Loaded afresh, because the app makes only one AudioContext.
    vi.resetModules()
    const { default: Timer } = await import('../components/RestTimer')
    render(<Timer endsAt={NOW + 60_000} onChange={async () => true} />)
    fireEvent.click(await button(name))
    await waitFor(() => expect(resume).toHaveBeenCalled())
  })

  it('beeps once when the rest ends, on any tab, and stays until dismissed', async () => {
    const start = stubAudio()
    await putActive([bench(set(135, 8, true))], { restEndsAt: NOW + 10_000 })
    const user = await open('/history')
    expect(await screen.findByText('0:10')).toBeVisible()
    expect(start).not.toHaveBeenCalled()

    vi.setSystemTime(NOW + 10_100)
    expect(await screen.findByText('Rest over')).toBeVisible()
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    await settle()
    expect(start).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Rest over')).toBeVisible()

    await user.click(await button('Dismiss rest timer'))
    expect(screen.queryByText('Rest over')).not.toBeInTheDocument()
  })

  it.each([
    ['the app is reopened just after the end', NOW - 100],
    ['the app is reopened long after the end', NOW - 60_000],
  ])('does not beep when %s', async (_, restEndsAt) => {
    const start = stubAudio()
    await putActive([bench(set(135, 8, true))], { restEndsAt })
    await open()
    expect(await screen.findByText('Rest over')).toBeVisible()
    await settle()
    expect(start).not.toHaveBeenCalled()
  })

  it('does not beep when the phone is unlocked long after the end', async () => {
    const start = stubAudio()
    await putActive([bench(set(135, 8, true))], { restEndsAt: NOW + 10_000 })
    await open()
    await screen.findByText('0:10')
    vi.setSystemTime(NOW + 60_000)
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Rest over')).toBeVisible()
    await settle()
    expect(start).not.toHaveBeenCalled()
  })
})

describe('one exercise at a time', () => {
  const deadlift = (...sets: SetEntry[]): WorkoutExercise => ({ exerciseId: 'deadlift', sets })
  const dip = (...sets: SetEntry[]): WorkoutExercise => ({ exerciseId: 'dip', sets })
  const shown = (name: string) => screen.findByRole('heading', { level: 2, name })

  it('shows only the current exercise, with the first set not done large and the others as lines', async () => {
    await putActive([bench(set(135, 8, true), set(140, 7), set(145, 6)), deadlift(set(225, 5))])
    await open()
    expect(await row('Bench press set 2')).toBeVisible()
    expect(lines()).toEqual(['Set 1, done: 135 lb × 8', 'Set 3: 145 lb × 6'])
    expect(await button('Exercise 1 of 2, show all')).toHaveTextContent('1 of 2')
    expect(screen.queryByRole('region', { name: 'Deadlift' })).not.toBeInTheDocument()
  })

  it('moves on after the last set to the next exercise with sets left, and wraps round to skipped ones', async () => {
    await putActive([bench(set(135, 8)), deadlift(set(225, 5)), dip(set(0, 10, true)), { exerciseId: 'squat', sets: [set(185, 5)] }])
    const user = await open()
    await user.click(await button(/^Go to Deadlift,/))
    const done = await doneButton(1, 'Deadlift')
    await settle()
    fireEvent.click(done)
    expect(await shown('Squat')).toBeVisible()
    await settle()
    await settle()
    fireEvent.click(done)
    expect(await shown('Bench press')).toBeVisible()
    await settle()
    await settle()
    fireEvent.click(done)
    expect(await button('Finish')).toBeVisible()
    expect(await shown('Bench press')).toBeVisible()
  })

  it('ignores every second tap of a double tap on the last Done', async () => {
    await putActive([bench(set(135, 8)), deadlift(set(225, 5))])
    await open()
    const done = await doneButton()
    fireEvent.click(done)
    await shown('Deadlift')
    fireEvent.click(done)
    fireEvent.click(await button('Increase weight, Deadlift set 1'))
    fireEvent.click(await button('Remove Deadlift set 1'))
    await settle()
    expect(await storedSets()).toEqual([[set(135, 8, true)], [set(225, 5)]])

    await settle()
    fireEvent.click(done)
    await waitFor(async () => expect((await storedSet(1)).done).toBe(true))
  })

  it('ignores Done on a set that has only just come up after a slow save', async () => {
    await putActive([bench(set(135, 8), set(145, 8))])
    await open()
    const done = await doneButton()
    const clock = performance.now.bind(performance)
    let later = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock() + later)
    fireEvent.click(done)
    later = 2000
    await doneButton(2)
    fireEvent.click(done)
    await settle()
    expect(await storedSets()).toEqual([[set(135, 8, true), set(145, 8)]])
  })

  it('stays when the last Done could not be saved', async () => {
    await putActive([bench(set(135, 8)), deadlift(set(225, 5))])
    await open()
    const done = await doneButton()
    failNextSave()
    fireEvent.click(done)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(await doneButton()).toBeVisible()
    expect(await storedSet()).toEqual(set(135, 8))
  })

  it('opens a done set to correct it, and closes it again', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8))])
    await open()
    fireEvent.click((await benchRow(1)).moreReps)
    await waitFor(async () => expect(await storedSet()).toEqual(set(135, 9, true)))
    fireEvent.click(await button('Close set 1, Bench press'))
    expect(await row('Bench press set 2')).toBeVisible()
    // The button is now Done for set 2, which a double tap must not reach.
    fireEvent.click(await doneButton(2))
    await settle()
    expect((await storedSet(0, 1)).done).toBe(false)
  })

  it('does a later set out of order, then goes back to the first one left', async () => {
    await putActive([bench(set(135, 8), set(140, 8), set(145, 8))])
    await open()
    fireEvent.click(await line(3))
    fireEvent.click(await doneButton(3))
    expect(await row('Bench press set 1')).toBeVisible()
    expect((await storedSets())[0].map((s) => s.done)).toEqual([false, false, true])
  })

  it('does not move when a set is undone', async () => {
    await putActive([bench(set(135, 8, true)), deadlift(set(225, 5))])
    const user = await open()
    expect(await shown('Deadlift')).toBeVisible()
    await user.click(await button(/^Go to Bench press,/))
    await user.click(await line(1))
    await user.click(await button('Undo Bench press set 1'))
    await doneButton()
    await settle()
    expect(await shown('Bench press')).toBeVisible()
  })

  it('offers the next exercise with sets left when the one shown has none', async () => {
    await putActive([bench(set(135, 8, true)), dip(set(0, 10, true)), deadlift(set(225, 5))])
    const user = await open()
    await user.click((await openList()).getByRole('button', { name: /^Bench press/ }))
    const next = await button('Next: Deadlift')
    await settle()
    await user.click(next)
    expect(await shown('Deadlift')).toBeVisible()
  })

  it('lists the progress of each exercise, jumps to any and remembers it', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8)), deadlift(set(225, 5)), dip(set(0, 10, true))])
    const user = await open()
    const list = await openList()
    const names = list.getAllByRole('button', { name: /done$/ }).map((b) => b.textContent)
    expect(names).toEqual(['Bench press 1 of 2 sets done', 'Deadlift 0 of 1 set done', 'Dip 1 of 1 set done'])
    expect(list.getByRole('button', { name: /^Bench press/ })).toHaveAttribute('aria-current', 'true')
    await user.click(list.getByRole('button', { name: /^Dip/ }))
    expect(await shown('Dip')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await waitFor(async () => expect((await stored()).currentId).toBe('e2'))
    cleanup()
    await open()
    expect(await shown('Dip')).toBeVisible()
  })

  it('adds an exercise from the list and stays there', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const list = await openList()
    await user.click(list.getByRole('button', { name: 'Add exercise' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Add exercise' })).getByRole('button', { name: 'Dip' }))
    expect(await list.findByRole('button', { name: 'Dip 0 of 3 sets done' })).toBeVisible()
    await user.click(list.getByRole('button', { name: 'Close' }))
    expect(await shown('Bench press')).toBeVisible()
  })

  it('goes on to the next exercise when the one shown is removed', async () => {
    await putActive([bench(set(135, 8)), dip(set(0, 10)), deadlift(set(225, 5))])
    const user = await open()
    await user.click(await button(/^Go to Dip,/))
    await shown('Dip')
    await removeExercise('Dip')
    expect(await shown('Deadlift')).toBeVisible()
  })

  it('goes back and forth between two exercises, each at its next set', async () => {
    await putActive([bench(set(135, 8), set(135, 8)), dip(set(0, 10)), deadlift(set(225, 5), set(225, 5))])
    const user = await open()
    await user.click(await button('Done · set 1, Bench press'))
    await user.click(await button('Go to Deadlift, 0 of 2 sets done'))
    await shown('Deadlift')
    await settle()
    await user.click(await button('Done · set 1, Deadlift'))
    await user.click(await button('Go to Bench press, 1 of 2 sets done'))
    await shown('Bench press')
    expect(await button('Done · set 2, Bench press')).toBeVisible()
    expect(await button('Go to Bench press, 1 of 2 sets done')).toHaveAttribute('aria-current', 'true')
    expect(await button('Go to Deadlift, 1 of 2 sets done')).toBeVisible()
  })

  it('moves once on a double tap in the row of exercises, and saves what was typed', async () => {
    await putActive([bench(set(135, 8)), dip(set(0, 10)), deadlift(set(225, 5))])
    await open()
    typeWithoutLeaving((await benchRow()).weight, '150')
    const place = { clientX: 300, clientY: 500 }
    fireEvent.click(await button(/^Go to Dip,/), place)
    await shown('Dip')
    // What the second tap would land on, if the row had moved.
    fireEvent.click(await button(/^Go to Deadlift,/), place)
    await settle()
    expect(await shown('Dip')).toBeVisible()
    expect((await storedSet()).weight).toBe(150)
  })

  it('shows the same exercise after a reload when the one shown was removed', async () => {
    await putActive([bench(set(135, 8)), dip(set(0, 10, true)), deadlift(set(225, 5)), { exerciseId: 'squat', sets: [set(185, 5)] }])
    const user = await open()
    await user.click(await button(/^Go to Dip,/))
    await user.click(await button(/^Go to Deadlift,/))
    await shown('Deadlift')
    await removeExercise('Deadlift')
    await shown('Squat')
    cleanup()
    await open()
    expect(await shown('Squat')).toBeVisible()
  })

  it('hides the tab bar, and Back keeps the workout and its rest timer', async () => {
    await putActive([bench(set(135, 8))], { restEndsAt: NOW + 60_000 })
    const user = await open()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByRole('link', { name: 'Resume Push day' })).toBeVisible()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Rest timer' })).toBeVisible()
  })

  it('shows how long the workout has been going, up to 6 hours', async () => {
    await putActive([bench(set(135, 8))])
    vi.setSystemTime(NOW + 14 * 60_000)
    await open()
    expect(screen.getByText('14 min')).toBeVisible()
    vi.setSystemTime(NOW + 361 * 60_000)
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.queryByText(/\d (min|h)/)).not.toBeInTheDocument()
  })
})

describe('advice', () => {
  const DAY = 86_400_000
  const lastTime = (...sets: SetEntry[]) => putFinished('old', NOW - 3 * DAY, [bench(...sets)])

  it('applies a heavier weight on request, only to sets not done and not to warmups', async () => {
    await lastTime(set(60, 12, true), set(120, 12, true), set(120, 13, true), set(120, 12, true))
    await putActive([bench(set(60, 12), set(120, 12, true), set(120, 13), set(120, 12))])
    await open()
    expect(await screen.findByText('Try 125')).toBeVisible()
    expect(screen.getByText('You hit 12+ on every set')).toBeVisible()
    fireEvent.click(await button('Use 125'))
    expect(await screen.findByText('Using 125')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Use 125' })).not.toBeInTheDocument()
    expect(await storedSets()).toEqual([[set(60, 12), set(120, 12, true), set(125, 12), set(125, 12)]])
  })

  it('shows the new numbers at once, also after typing others', async () => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12), set(120, 12))])
    await open()
    const { weight } = await benchRow()
    typeWithoutLeaving(weight, '130')
    fireEvent.click(await button('Use 125'))
    await screen.findByText('Using 125')
    expect((await benchRow()).weight).toHaveValue('125')
    await settle()
    expect(await storedSets()).toEqual([[set(125, 12), set(125, 12)]])
  })

  it.each([
    ['Done', () => doneButton()],
    ['another exercise', () => button(/^Go to Dip,/)],
    ['the list', () => button(/show all$/)],
  ])('holds back %s once when the suggested numbers were not saved', async (name, find) => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12), set(120, 12)), { exerciseId: 'dip', sets: [set(0, 8)] }])
    await open()
    const use = await button('Use 125')
    const next = await find()
    failNextSave()
    fireEvent.click(use)
    fireEvent.click(next)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    await settle()
    expect((await storedSets())[0]).toEqual([set(120, 12), set(120, 12)])
    expect(await screen.findByRole('heading', { level: 2, name: 'Bench press' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(next)
    if (name === 'Done') {
      await waitFor(async () => expect((await storedSets())[0]).toEqual([set(120, 12, true), set(120, 12)]))
      // Told once is enough, also for the other sets.
      await doneButton(2)
      await settle()
      await settle()
      fireEvent.click(next)
      await waitFor(async () => expect((await storedSet(0, 1)).done).toBe(true))
      await settle()
    }
  })

  it('does not hold back Done once the suggested numbers are saved after all', async () => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12))])
    await open()
    failNextSave()
    fireEvent.click(await button('Use 125'))
    await screen.findByRole('alert')
    fireEvent.click(await button('Use 125'))
    await screen.findByText('Using 125')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(await doneButton())
    await waitFor(async () => expect(await storedSet()).toEqual(set(125, 12, true)))
  })

  it('no longer says it is used once a set is changed by hand, and can be used again', async () => {
    await lastTime(set(60, 12, true), set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(60, 12, true), set(120, 12), set(120, 12))])
    await open()
    fireEvent.click(await button('Use 125'))
    await screen.findByText('Using 125')
    const { lessWeight } = await benchRow(2)
    for (let i = 0; i < 3; i++) fireEvent.click(lessWeight)
    expect(await screen.findByText('Try 125')).toBeVisible()
    fireEvent.click(await button('Use 125'))
    await screen.findByText('Using 125')
    expect(await storedSets()).toEqual([[set(60, 12, true), set(125, 12), set(125, 12)]])
  })

  it('leaves a warmup set that was changed by hand as it is', async () => {
    await lastTime(set(60, 12, true), set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(65, 12), set(120, 12), set(120, 12))])
    await open()
    fireEvent.click(await button('Use 125'))
    await waitFor(async () => expect(await storedSets()).toEqual([[set(65, 12), set(125, 12), set(125, 12)]]))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Use 125' })).not.toBeInTheDocument())
    // Heavier than any warmup of last time, so this does not claim that every set has the new weight.
    expect(screen.getByText('Try 125')).toBeVisible()
    fireEvent.click(await doneButton())
    expect(await screen.findByText('Using 125')).toBeVisible()
  })

  it('is not fooled by a warmup that was removed', async () => {
    await lastTime(set(60, 12, true), set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12), set(120, 12))])
    await open()
    fireEvent.click(await button('Use 125'))
    await screen.findByText('Using 125')
    const { lessWeight } = await benchRow()
    for (let i = 0; i < 2; i++) fireEvent.click(lessWeight)
    expect(await screen.findByText('Try 125')).toBeVisible()
    fireEvent.click(await button('Use 125'))
    await screen.findByText('Using 125')
    expect(await storedSets()).toEqual([[set(125, 12), set(125, 12)]])
  })

  it('does not hold back Done after the suggested weight was set by hand instead', async () => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12))])
    await open()
    failNextSave()
    fireEvent.click(await button('Use 125'))
    await screen.findByRole('alert')
    fireEvent.click((await benchRow()).moreWeight)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    fireEvent.click(await doneButton())
    await waitFor(async () => expect(await storedSet()).toEqual(set(125, 12, true)))
  })

  it('still holds back Done for the sets not put right by hand, and when only the reps were changed', async () => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12), set(120, 12))])
    await open()
    failNextSave()
    fireEvent.click(await button('Use 125'))
    await screen.findByRole('alert')
    fireEvent.click((await benchRow(2)).moreWeight)
    fireEvent.click((await benchRow(1)).moreReps)
    fireEvent.click(await doneButton(1))
    await settle()
    expect(screen.getByRole('alert')).toBeVisible()
    expect(await storedSets()).toEqual([[set(120, 13), set(125, 12)]])
  })

  it('goes away once a heavier weight is used, so that it never takes weight off', async () => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12), set(120, 12))])
    const user = await open()
    await button('Use 125')
    await user.type((await benchRow(1)).weight, '140{Enter}')
    await waitFor(() => expect(screen.queryByText('Try 125')).not.toBeInTheDocument())
  })

  it('logs the prefilled numbers when ignored', async () => {
    await lastTime(set(120, 12, true), set(120, 12, true))
    await putActive([bench(set(120, 12))])
    await open()
    await screen.findByText('Try 125')
    fireEvent.click(await doneButton())
    await waitFor(async () => expect(await storedSet()).toEqual(set(120, 12, true)))
  })

  it('asks for the same again when the target was missed, with the target of the routine', async () => {
    await lastTime(set(120, 12, true), set(120, 10, true))
    await putActive([{ ...bench(set(120, 12)), targetReps: 12 }])
    await open()
    expect(await screen.findByText('Aim for 12 on every set')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Use/ })).not.toBeInTheDocument()
  })

  it('is left out for the lighter entry of an exercise done twice, which it is not about', async () => {
    const entries = (done: boolean) => [
      { ...bench(set(185, 5, done), set(185, 5, done)), lastEntry: 0 },
      { ...bench(set(135, 12, done), set(135, 12, done)), lastEntry: 1 },
    ]
    await putFinished('old', NOW - 3 * DAY, entries(true))
    await putActive(entries(false))
    const user = await open()
    expect(await screen.findByText('Try 190')).toBeVisible()
    await user.click(await button(/^Go to Bench press \(2\),/))
    expect(await screen.findByText('Last time: 135 × 12, 12')).toBeVisible()
    expect(screen.queryByText(/^(Try|Using|Aim for)/)).not.toBeInTheDocument()

    await user.click(await button(/^Go to Bench press,/))
    await user.click(await button('Use 190'))
    expect(await screen.findByText('Using 190')).toBeVisible()
  })

  it('suggests reps without weight, and seconds for a timed exercise', async () => {
    const hold = (seconds: number, done = false): SetEntry => ({ ...set(0, 0, done), seconds })
    await putFinished('old', NOW - DAY, [
      { exerciseId: 'dip', sets: [set(0, 10, true)] },
      { exerciseId: 'plank', sets: [hold(60, true), hold(60, true)] },
    ])
    await putActive([
      { exerciseId: 'dip', sets: [set(0, 10)] },
      { exerciseId: 'plank', sets: [hold(60), hold(60)] },
    ])
    const user = await open()
    await user.click(await button('Use 12 reps'))
    await waitFor(async () => expect(await storedSet()).toEqual(set(0, 12)))
    await user.click(await button(/^Go to Plank,/))
    await user.click(await button('Use 1:05'))
    await waitFor(async () => expect((await stored()).exercises[1].sets.map((s) => s.seconds)).toEqual([65, 65]))
  })
})

describe('new best', () => {
  it('is announced for a set that beats the best, until it is undone', async () => {
    await putFinished('old', NOW - 1000, [bench(set(120, 12, true))])
    await putActive([bench(set(125, 12), set(125, 12))])
    await open()
    fireEvent.click(await doneButton())
    expect(await screen.findByText('New best: 125 lb × 12')).toHaveAttribute('role', 'status')
    fireEvent.click(await line(1))
    fireEvent.click(await button('Undo Bench press set 1'))
    await waitFor(() => expect(screen.queryByText(/New best/)).not.toBeInTheDocument())
  })

  it('names the exercise once the screen has moved on', async () => {
    await putFinished('old', NOW - 1000, [bench(set(120, 12, true))])
    await putActive([bench(set(125, 12)), { exerciseId: 'dip', sets: [set(0, 8)] }])
    await open()
    fireEvent.click(await doneButton())
    expect(await screen.findByText('New best: 125 lb × 12 · Bench press')).toBeVisible()
    await settle()
  })

  it.each([
    ['an exercise never done before', []],
    ['a set as good as the best', [set(125, 12, true)]],
    ['an exercise only done without reps', [set(200, 0, true)]],
  ])('is not claimed for %s', async (name, sets) => {
    if (sets.length > 0) await putFinished('old', NOW - 1000, [bench(...sets)])
    await putActive([bench(set(125, 12), set(125, 12))])
    await open()
    fireEvent.click(await doneButton())
    await doneButton(2)
    expect(screen.queryByText(/New best/)).not.toBeInTheDocument()
    await settle()
    fireEvent.click((await benchRow(2)).moreReps)
    fireEvent.click(await doneButton(2))
    await waitFor(async () => expect(await storedSet(0, 1)).toEqual(set(125, 13, true)))
    await settle()
    // Better than the first set, but without an earlier workout there is no best to beat.
    expect(screen.queryAllByText('New best: 125 lb × 13')).toHaveLength(name === 'a set as good as the best' ? 1 : 0)
  })
})

describe('keeping the screen on', () => {
  function stubWakeLock(request: () => Promise<unknown>) {
    const spy = vi.fn(request)
    Object.defineProperty(navigator, 'wakeLock', { value: { request: spy }, configurable: true })
    return spy
  }
  afterEach(() => delete (navigator as { wakeLock?: unknown }).wakeLock)

  it('asks while logging and after a return to the app, and stops on leaving', async () => {
    const release = vi.fn(async () => {})
    const locks: { released: boolean; release: () => Promise<void> }[] = []
    const request = stubWakeLock(async () => {
      locks.push({ released: false, release })
      return locks.at(-1)
    })
    await putActive([bench(set(135, 8))])
    const user = await open()
    await waitFor(() => expect(request).toHaveBeenCalledExactlyOnceWith('screen'))

    locks[0].released = true
    fireEvent(document, new Event('visibilitychange'))
    expect(request).toHaveBeenCalledTimes(2)
    await settle()
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await screen.findByRole('link', { name: 'Resume Push day' })
    expect(release).toHaveBeenCalledTimes(1)
    fireEvent(document, new Event('visibilitychange'))
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('releases a lock that is granted only after leaving', async () => {
    const release = vi.fn(async () => {})
    let grant = (_lock: unknown) => {}
    stubWakeLock(() => new Promise((done) => (grant = done)))
    await putActive([bench(set(135, 8))])
    await open()
    cleanup()
    grant({ released: false, release })
    await waitFor(() => expect(release).toHaveBeenCalled())
  })

  it('does not ask when it is turned off', async () => {
    const request = stubWakeLock(async () => {})
    await saveSettings({ keepAwake: false })
    await putActive([bench(set(135, 8))])
    await open()
    await benchRow()
    expect(request).not.toHaveBeenCalled()
  })

  it('is silent when refused', async () => {
    const log = vi.spyOn(console, 'error')
    stubWakeLock(async () => Promise.reject(new Error('refused')))
    await putActive([bench(set(135, 8))])
    await open()
    expect(await benchRow()).toBeTruthy()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(log).not.toHaveBeenCalled()
  })
})

describe('finishing', () => {
  const inList = async (name: string) => (await openList()).getByRole('button', { name })

  it('offers to discard or keep going when no set is done', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    await user.click(await inList('Finish'))
    await user.click(await answerable('Keep going'))
    expect((await stored()).status).toBe('active')

    await user.click(await button('Finish'))
    await user.click(await answerable('Discard workout'))
    await waitFor(async () => expect(await db.workouts.count()).toBe(0))
    expect(await button('Start empty workout')).toBeVisible()
  })

  it('asks before dropping sets that are not done', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8), set(135, 8))])
    const user = await open()
    await user.click(await inList('Finish'))
    expect(await screen.findByText('2 sets are not done and will be dropped.')).toBeVisible()
    expect((await stored()).status).toBe('active')

    await user.click(await answerable('Finish workout'))
    await waitFor(() => expect(window.location.hash).toBe('#/history/now/summary'))
    expect((await storedSets())[0]).toEqual([set(135, 8, true)])
  })

  it('takes the place of Done after the last set, but not for the second tap of a double tap', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    fireEvent.click(await doneButton())
    fireEvent.click(await button('Finish'))
    await settle()
    expect((await stored()).status).toBe('active')
    expect(window.location.hash).toBe('#/workout/active')

    fireEvent.click(await button('Finish'))
    await waitFor(() => expect(window.location.hash).toBe('#/history/now/summary'))
    expect((await stored()).status).toBe('finished')
    expect(await screen.findByRole('heading', { name: /^Workout complete/ })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Rest timer' })).not.toBeInTheDocument()
  })

  it('does not answer the question that comes up under a double tap', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8))])
    await open()
    const place = { clientX: 200, clientY: 500 }
    fireEvent.click(await inList('Finish'), place)
    fireEvent.click(await button('Finish workout'), place)
    await settle()
    expect((await stored()).status).toBe('active')
  })

  it('takes a double tap on Finish in the list as one, whatever comes under it', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8))])
    await open()
    const place = { clientX: 200, clientY: 500 }
    fireEvent.click(await inList('Finish'), place)
    // The question is taller than the buttons it replaces, and can move the others there.
    await button('Finish workout')
    fireEvent.click(await button('Add exercise'), place)
    await settle()
    expect(screen.queryByRole('dialog', { name: 'Add exercise' })).not.toBeInTheDocument()
    expect((await stored()).status).toBe('active')

    fireEvent.click(await button('Add exercise'), place)
    expect(await screen.findByRole('dialog', { name: 'Add exercise' })).toBeVisible()
  })

  it('finishes at once from the list right after the last Done', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const all = await button(/show all$/)
    fireEvent.click(await doneButton())
    fireEvent.click(all)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Finish' }))
    await waitFor(() => expect(window.location.hash).toBe('#/history/now/summary'))
    expect((await stored()).status).toBe('finished')
  })

  it('discards at any time after confirmation', async () => {
    await putActive([bench(set(135, 8, true))])
    const user = await open()
    await user.click(await inList('Discard workout'))
    await user.click(await answerable('Keep going'))
    expect(await db.workouts.count()).toBe(1)

    await user.click(await button('Discard workout'))
    await user.click(await answerable('Yes, discard'))
    await waitFor(async () => expect(await db.workouts.count()).toBe(0))
  })
})

describe('exercises', () => {
  it('adds an exercise from the picker', async () => {
    await putActive([])
    const user = await open()
    await user.click(await button('Add exercise'))
    await user.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Bench press' }))

    expect(await row('Bench press set 1')).toBeVisible()
    expect(lines()).toHaveLength(2)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks before removing an exercise only if it has done sets', async () => {
    await putActive([bench(set(135, 8, true)), bench(set(95, 8))])
    const user = await open()
    const list = await openList()
    await user.click(list.getByRole('button', { name: 'Remove Bench press (2)' }))
    await waitFor(async () => expect((await stored()).exercises).toHaveLength(1))

    await user.click(list.getByRole('button', { name: 'Remove Bench press' }))
    expect(await screen.findByText('Remove Bench press and its 1 done set?')).toBeVisible()
    expect((await stored()).exercises).toHaveLength(1)
    await user.click(await answerable('Yes, remove'))
    await waitFor(async () => expect((await stored()).exercises).toHaveLength(0))
  })

  it('names every button uniquely', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8)), bench(set(95, 8))], { restEndsAt: NOW + 60_000 })
    await open()
    await row('Bench press set 2')
    await button('Skip rest')
    const names = (buttons: HTMLElement[]) => buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)
    const onPage = names(screen.getAllByRole('button'))
    expect(new Set(onPage).size).toBe(onPage.length)
    const inList = names((await openList()).getAllByRole('button'))
    expect(new Set(inList).size).toBe(inList.length)
  })
})

describe('swapping', () => {
  const pick = async (name: string) =>
    within(await screen.findByRole('dialog', { name: 'Swap Bench press' })).findByRole('button', { name })
  const exerciseIds = async () => (await stored()).exercises.map((e) => e.exerciseId)

  it('puts the picked exercise in place of the old one', async () => {
    await putActive([bench(set(135, 8), set(135, 8)), { exerciseId: 'deadlift', sets: [set(225, 5)] }])
    const user = await open()
    await user.click(await button('Swap Bench press'))
    await user.click(await pick('Dip'))

    expect(await row('Dip set 1')).toBeVisible()
    expect(lines()).toHaveLength(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Bench press' })).not.toBeInTheDocument()
    expect(await exerciseIds()).toEqual(['dip', 'deadlift'])
  })

  it('first saves what was typed and marked done just before', async () => {
    await putActive([bench(set(135, 8), set(135, 8))])
    await open()
    const { weight } = await benchRow()
    const done = await doneButton()
    const swap = await button('Swap Bench press')
    fireEvent.click(done)
    typeWithoutLeaving(weight, '150')
    fireEvent.click(swap)
    fireEvent.click(await pick('Dip'))

    await row('Dip set 1')
    await settle()
    expect(await storedSets()).toEqual([[set(150, 8, true)], [set(0, 8)]])
  })

  it('swaps once when the row is tapped twice', async () => {
    await putActive([bench(set(135, 8, true))])
    await open()
    fireEvent.click(await button('Swap Bench press'))
    const dip = await pick('Dip')
    act(() => {
      dip.click()
      dip.click()
    })
    await settle()
    expect(await exerciseIds()).toEqual(['bench-press', 'dip'])
  })

  it('ignores the second tap of a double tap on what the picker opened over or uncovered', async () => {
    await putActive([bench(set(135, 8), set(145, 8))])
    await open()
    const place = { clientX: 200, clientY: 300 }
    fireEvent.click(await button('Swap Bench press'), place)
    const dip = await pick('Dip')
    fireEvent.click(dip, place)
    expect(screen.getByRole('dialog')).toBeVisible()

    await settle()
    fireEvent.click(dip, place)
    // False means prevented, so that a field there is not focused.
    expect(fireEvent.mouseDown(await screen.findByRole('textbox', { name: 'Weight, Dip set 1' }), place)).toBe(false)
    fireEvent.click(await doneButton(1, 'Dip'), { clientX: 205, clientY: 302 })
    await settle()
    expect(await exerciseIds()).toEqual(['dip'])
    expect((await storedSet()).done).toBe(false)

    await settle()
    fireEvent.click(await doneButton(1, 'Dip'), place)
    await waitFor(async () => expect((await storedSet()).done).toBe(true))
  })

  it('does not open the picker over the message that a typed weight was not saved', async () => {
    await putActive([bench(set(135, 8, true))])
    await open()
    typeWithoutLeaving((await benchRow()).weight, '150')
    failNextSave()
    fireEvent.click(await button('Swap Bench press'))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    await settle()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(await button('Swap Bench press'))
    expect(await screen.findByRole('dialog')).toBeVisible()
  })

  it('keeps the exercise when the swap could not be saved', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    fireEvent.click(await button('Swap Bench press'))
    const dip = await pick('Dip')
    failNextSave()
    fireEvent.click(dip)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(await row('Bench press set 1')).toBeVisible()
  })
})

describe('the swap list', () => {
  const dialog = async () => within(await screen.findByRole('dialog', { name: 'Swap Leg press' }))
  const groups = (list: Awaited<ReturnType<typeof dialog>>) =>
    list.queryAllByRole('region').map((region) => ({
      heading: region.getAttribute('aria-label'),
      names: within(region)
        .getAllByRole('button')
        .map((b) => b.textContent),
    }))
  const did = (exerciseId: string, done = true): WorkoutExercise => ({ exerciseId, sets: [set(100, 8, done)] })

  async function openSwap(inWorkout: WorkoutExercise[] = []) {
    await putActive([did('leg-press', false), ...inWorkout])
    const user = await open()
    await user.click(await button('Swap Leg press'))
    const list = await dialog()
    await list.findByRole('region', { name: 'Chest' })
    return { user, list }
  }

  it('puts the same muscle first, and in it what was done before, latest first', async () => {
    await putFinished('a', NOW - 3000, [did('squat'), did('leg-press'), did('bench-press'), did('lunge')])
    await putFinished('b', NOW - 2000, [did('leg-curl'), did('hip-thrust', false)])
    await putFinished('c', NOW - 1000, [did('squat')])
    const { list } = await openSwap()
    await list.findByRole('region', { name: "Legs you've done" })

    const [done, other, ...rest] = groups(list)
    expect(done).toEqual({ heading: "Legs you've done", names: ['Squat', 'Leg curl', 'Lunge'] })
    expect(other).toEqual({
      heading: 'Other legs',
      names: ['Calf raise', 'Front squat', 'Hip thrust', 'Leg extension', 'Romanian deadlift'],
    })
    expect(rest.map((g) => g.heading)).toEqual(['Chest', 'Back', 'Shoulders', 'Arms', 'Core'])
    // Other muscles are not split, and the one being swapped is nowhere.
    expect(rest[0].names).toContain('Bench press')
    expect(groups(list).flatMap((g) => g.names)).not.toContain('Leg press')
  })

  it('leaves out an empty group', async () => {
    const { list } = await openSwap()
    expect(groups(list)[0].heading).toBe('Other legs')
    expect(list.queryByRole('region', { name: "Legs you've done" })).not.toBeInTheDocument()
  })

  it('searches every muscle, in the same order', async () => {
    await putFinished('a', NOW - 1000, [did('romanian-deadlift'), did('leg-press')])
    const { user, list } = await openSwap()
    await user.type(list.getByRole('searchbox'), 'press')
    expect(groups(list).map((g) => g.heading)).toEqual(['Chest', 'Shoulders', 'Arms'])

    await user.clear(list.getByRole('searchbox'))
    await user.type(list.getByRole('searchbox'), 'dead')
    expect(groups(list)).toEqual([
      { heading: "Legs you've done", names: ['Romanian deadlift'] },
      { heading: 'Back', names: ['Deadlift'] },
    ])
  })

  it('marks what is already in the workout, which can still be chosen', async () => {
    const { user, list } = await openSwap([did('squat', false)])
    const squat = list.getByRole('button', { name: /^Squat\s*In this workout$/ })
    expect(list.getByRole('button', { name: 'Lunge' })).toBeVisible()
    expect(list.getAllByText('In this workout')).toHaveLength(1)

    await user.click(squat)
    await waitFor(async () =>
      expect((await stored()).exercises.map((e) => e.exerciseId)).toEqual(['squat', 'squat']),
    )
  })

  it('also marks it when adding', async () => {
    await putActive([did('squat', false)])
    const user = await open()
    const list = await openList()
    await user.click(list.getByRole('button', { name: 'Add exercise' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Add exercise' }))
    expect(await picker.findByRole('button', { name: /^Squat\s*In this workout$/ })).toBeVisible()
    expect(picker.queryByRole('region', { name: "Legs you've done" })).not.toBeInTheDocument()
  })

  it('says so when the exercise searched for is the one being swapped, and does not offer to create it', async () => {
    const { user, list } = await openSwap()
    const search = list.getByRole('searchbox')
    await user.type(search, 'leg pre')
    expect(list.getByText('"Leg press" is the one you\'re swapping.')).toBeVisible()
    expect(list.queryByText(/No exercises match/)).not.toBeInTheDocument()
    // It may be the start of another name.
    await user.click(list.getByRole('button', { name: 'New exercise' }))
    await user.type(list.getByRole('textbox', { name: 'Exercise name' }), 'SS')
    await user.click(list.getByRole('button', { name: 'Add exercise' }))
    expect(list.getByRole('alert')).toHaveTextContent('"Leg press" is the one you\'re swapping.')
    await user.click(list.getByRole('button', { name: 'Cancel' }))

    await user.type(search, 'ss ')
    expect(list.getByText('"Leg press" is the one you\'re swapping.')).toBeVisible()
    expect(list.queryByRole('button', { name: 'New exercise' })).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'press')
    expect(list.queryByText(/you're swapping/)).not.toBeInTheDocument()
    await user.type(search, 'x')
    expect(list.getByText('No exercises match "pressx".')).toBeVisible()
  })

  it('still lists the exercises when the history could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await putFinished('a', NOW - 1000, [did('squat')])
    await putActive([did('leg-press', false)])
    const user = await open()
    const swap = await button('Swap Leg press')
    const where = db.workouts.where.bind(db.workouts)
    vi.spyOn(db.workouts, 'where').mockImplementation(((index: string) => ({
      equals: (status: string) =>
        status === 'finished' ? { toArray: () => Promise.reject(new Error('gone')) } : where(index).equals(status),
    })) as never)
    await user.click(swap)
    const list = await dialog()
    expect(await list.findByText(/^Your past workouts could not be loaded/)).toBeVisible()
    expect(groups(list)[0]).toMatchObject({ heading: 'Legs', names: expect.arrayContaining(['Squat', 'Lunge']) })
    await user.click(list.getByRole('button', { name: 'Lunge' }))
    await waitFor(async () => expect((await stored()).exercises[0].exerciseId).toBe('lunge'))
  })

  it('can be closed or tried again when the exercises could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await putActive([did('leg-press', false)])
    const user = await open()
    const swap = await button('Swap Leg press')
    const read = vi.spyOn(db.exercises, 'toArray').mockRejectedValue(new Error('gone'))
    await user.click(swap)
    const list = await dialog()
    expect(await list.findByRole('alert')).toHaveTextContent('This could not be loaded.')
    expect(list.getByRole('button', { name: 'Close' })).toBeVisible()
    read.mockRestore()
    await user.click(list.getByRole('button', { name: 'Try again' }))
    expect(await list.findByRole('button', { name: 'Lunge' })).toBeVisible()
  })

  it('gives the exercise swapped in no rep target', async () => {
    await putActive([{ ...did('leg-press', false), targetReps: 8 }])
    const user = await open()
    await user.click(await button('Swap Leg press'))
    await user.click(await (await dialog()).findByRole('button', { name: 'Lunge' }))
    await waitFor(async () => expect((await stored()).exercises[0].exerciseId).toBe('lunge'))
    expect((await stored()).exercises[0]).not.toHaveProperty('targetReps')
  })
})

describe('double taps around the picker', () => {
  const place = { clientX: 200, clientY: 300 }

  it('do not pick the row that opens under Add exercise', async () => {
    await putActive([])
    await open()
    fireEvent.click(await button('Add exercise'), place)
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dip' }), place)
    await settle()
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(await storedSets()).toEqual([])
  })

  it.each(['Close', 'Add exercise'])('do not reach the card under %s', async (name) => {
    await putActive([bench(set(135, 8))])
    await open()
    fireEvent.click(await button('Swap Bench press'))
    const picker = within(await screen.findByRole('dialog'))
    if (name === 'Add exercise') {
      fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'Sled push' } })
      fireEvent.click(picker.getByRole('button', { name: 'New exercise' }))
    }
    const done = await doneButton()
    fireEvent.click(picker.getByRole('button', { name }), place)
    fireEvent.click(done, place)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await settle()
    expect((await storedSets()).flat().some((s) => s.done)).toBe(false)
  })
})

describe('timed exercises', () => {
  const hold = (seconds: number, done = false): SetEntry => ({ ...set(0, 0, done), seconds })
  const plank = (...sets: SetEntry[]): WorkoutExercise => ({ exerciseId: 'plank', sets })
  const storedHolds = async () => (await stored()).exercises.map((e) => e.sets.map((s) => s.seconds))
  const plankRow = async (label = 'Plank') => {
    const group = within(await row(`${label} set 1`))
    return {
      time: group.getByRole('textbox', { name: `Time, ${label} set 1` }),
      more: group.getByRole('button', { name: /increase time/i }),
      less: group.getByRole('button', { name: /decrease time/i }),
      done: await doneButton(1, label),
    }
  }

  it('show only a time, and what was done last time', async () => {
    await putFinished('old', NOW - 1000, [plank(hold(60, true), hold(60, true), hold(45, true))])
    await putActive([plank(hold(90))])
    await open()
    expect((await plankRow()).time).toHaveValue('1:30')
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /weight|reps/i })).not.toBeInTheDocument()
    expect(await screen.findByText('Last time: 1:00, 1:00, 0:45')).toBeVisible()
  })

  it('move in steps of 5 seconds, save and start the rest', async () => {
    await putActive([plank(hold(47))])
    await open()
    const { time, more, less, done } = await plankRow()
    for (let i = 0; i < 4; i++) fireEvent.click(more)
    fireEvent.click(less)
    expect(time).toHaveValue('1:02')
    fireEvent.click(done)
    await waitFor(async () => expect((await stored()).exercises[0].sets[0]).toMatchObject(hold(62, true)))
    await waitFor(async () => expect((await stored()).restEndsAt).toBe(NOW + 90_000))
  })

  it.each([
    ['decrease', 7, '0:05', 5],
    ['increase', 3598, '60:00', 3600],
  ] as const)('stop at the limit on %s', async (way, from, shown, seconds) => {
    await putActive([plank(hold(from))])
    await open()
    const { time, more, less } = await plankRow()
    for (let i = 0; i < 3; i++) fireEvent.click(way === 'increase' ? more : less)
    expect(time).toHaveValue(shown)
    await waitFor(async () => expect(await storedHolds()).toEqual([[seconds]]))
  })

  it.each([
    ['90', '1:30', 90],
    ['1:30', '1:30', 90],
    ['1.30', '1:30', 90],
    ['0:47', '0:47', 47],
    ['5', '0:05', 5],
    ['3600', '60:00', 3600],
  ])('accept %j typed', async (typed, shown, seconds) => {
    await putActive([plank(hold(30))])
    const user = await open()
    const { time } = await plankRow()
    await user.clear(time)
    await user.type(time, `${typed}{Enter}`)
    expect(time).toHaveValue(shown)
    await waitFor(async () => expect(await storedHolds()).toEqual([[seconds]]))
  })

  it.each(['1:75', '4', '0', '3601', '60:01', '-30', 'x', ''])('reject %j typed', async (typed) => {
    await putActive([plank(hold(30))])
    await open()
    const { time } = await plankRow()
    typeWithoutLeaving(time, typed)
    fireEvent.blur(time)
    expect(time).toHaveValue('0:30')
    await settle()
    expect(await storedHolds()).toEqual([[30]])
  })

  it('save what is typed when Done is tapped', async () => {
    await putActive([plank(hold(30))])
    await open()
    const { time, done } = await plankRow()
    typeWithoutLeaving(time, '1:15')
    fireEvent.click(done)
    await waitFor(async () => expect((await stored()).exercises[0].sets[0]).toMatchObject(hold(75, true)))
  })

  it('keep their controls when the exercise is missing', async () => {
    await putActive([{ exerciseId: 'gone', sets: [hold(45)] }])
    await open()
    expect((await plankRow('Unknown exercise')).time).toHaveValue('0:45')
  })
})

describe('notes', () => {
  const note = () => screen.findByRole('textbox', { name: 'Note for Bench press' })
  const storedNote = async () => (await stored()).exercises[0].note

  it('is kept across a reload and shows in history and recent sessions', async () => {
    await putActive([bench(set(135, 8, true))])
    const user = await open()
    expect(screen.queryByRole('textbox', { name: /^Note/ })).not.toBeInTheDocument()
    await user.click(await button('Add note to Bench press'))
    expect(await note()).toHaveFocus()
    await user.keyboard(' wide grip {Enter}')
    await waitFor(async () => expect(await storedNote()).toBe('wide grip'))

    cleanup()
    const again = await open()
    expect(await note()).toHaveValue('wide grip')
    await again.click(await button('Finish'))
    await again.click(await screen.findByRole('link', { name: 'View or edit sets' }))
    expect(await screen.findByText('wide grip')).toBeVisible()
    await again.click(screen.getByRole('link', { name: 'Bench press' }))
    expect(await screen.findByRole('link', { name: /135 lb × 8.*wide grip/ })).toBeVisible()
  })

  it('is saved before finishing', async () => {
    await putActive([bench(set(135, 8, true))])
    await open()
    fireEvent.click(await button('Add note to Bench press'))
    typeWithoutLeaving(await note(), 'wide grip')
    fireEvent.click(await button('Finish'))
    await waitFor(async () => expect((await stored()).status).toBe('finished'))
    expect(await storedNote()).toBe('wide grip')
  })

  it('is saved on leaving the screen', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    fireEvent.click(await button('Add note to Bench press'))
    typeWithoutLeaving(await note(), 'wide grip')
    await act(async () => {
      window.location.hash = '/workout'
    })
    await screen.findByRole('link', { name: 'Resume Push day' })
    await waitFor(async () => expect(await storedNote()).toBe('wide grip'))
  })

  it('goes back to the button when cleared or left empty', async () => {
    await putActive([{ ...bench(set(135, 8)), note: 'wide grip' }])
    const user = await open()
    await user.clear(await note())
    expect(await note()).toHaveFocus()
    await user.tab()
    expect(await button('Add note to Bench press')).toBeVisible()
    await waitFor(async () => expect((await stored()).exercises[0]).not.toHaveProperty('note'))

    await user.click(await button('Add note to Bench press'))
    await user.tab()
    expect(await button('Add note to Bench press')).toBeVisible()
  })

  it('holds back Finish once when it was not saved', async () => {
    await putActive([bench(set(135, 8, true))])
    await open()
    fireEvent.click(await button('Add note to Bench press'))
    typeWithoutLeaving(await note(), 'wide grip')
    failNextSave()
    fireEvent.click(await button('Finish'))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    await settle()
    expect((await stored()).status).toBe('active')
  })

  it('is not carried over to the exercise swapped in', async () => {
    await putActive([{ ...bench(set(135, 8)), note: 'wide grip' }])
    await open()
    typeWithoutLeaving(await note(), 'close grip')
    fireEvent.click(await button('Swap Bench press'))
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Dip' }))
    expect(await button('Add note to Dip')).toBeVisible()
    await settle()
    expect((await stored()).exercises).toHaveLength(1)
    expect(await storedNote()).toBeUndefined()
  })
})

it('shows the workout home screen when no workout is active', async () => {
  await open()
  expect(await button('Start empty workout')).toBeVisible()
})

it('says when a change could not be saved and shows the stored value again', async () => {
  await putActive([bench(set(135, 8))])
  await open()
  const { weight, moreWeight } = await benchRow()
  failNextSave()
  fireEvent.click(moreWeight)

  expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
  await waitFor(() => expect(weight).toHaveValue('135'))
})

describe('taps that come faster than the screen updates', () => {
  it('removes one exercise on a double tap', async () => {
    await putActive([bench(set(135, 8)), { exerciseId: 'deadlift', sets: [set(225, 5, true)] }])
    await open()
    const remove = (await openList()).getByRole('button', { name: 'Remove Bench press' })
    fireEvent.click(remove)
    fireEvent.click(remove)
    await settle()
    expect((await stored()).exercises.map((e) => e.exerciseId)).toEqual(['deadlift'])
  })

  it('removes one set on a double tap', async () => {
    await putActive([bench(set(135, 8), set(145, 5, true))])
    await open()
    const remove = await button('Remove Bench press set 1')
    fireEvent.click(remove)
    fireEvent.click(remove)
    await settle()
    expect(await storedSets()).toEqual([[set(145, 5, true)]])
  })

  it('ignores a second tap that lands on the set that moved up', async () => {
    await putActive([bench(set(135, 8), set(145, 5))])
    await open()
    fireEvent.click(await button('Remove Bench press set 1'))
    await waitFor(() => expect(lines()).toEqual([]))
    fireEvent.click(await button('Remove Bench press set 1'))
    await settle()
    expect(await storedSets()).toEqual([[set(145, 5)]])
  })

  it('goes on removing sets while × is tapped steadily', async () => {
    await putActive([bench(set(100, 8), set(110, 8), set(120, 8), set(130, 8))])
    await open()
    const clock = performance.now.bind(performance)
    let later = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock() + later)
    // Taps at 0, 350 and 700 ms: the second is too soon after a removal, the third is not.
    for (const weight of ['100', '110', '110']) {
      await waitFor(async () => expect((await benchRow()).weight).toHaveValue(weight))
      fireEvent.click(await button('Remove Bench press set 1'))
      later += 350
    }
    await waitFor(async () => expect(await storedSets()).toEqual([[set(120, 8), set(130, 8)]]))
  })

  it('marks the set shown done right after an exercise above it is removed', async () => {
    await putActive([
      bench(set(135, 8)),
      { exerciseId: 'deadlift', sets: [set(225, 5)] },
      { exerciseId: 'dip', sets: [set(0, 10)] },
    ])
    const user = await open()
    await user.click(await button(/^Go to Deadlift,/))
    const done = await doneButton(1, 'Deadlift')
    await settle()
    await removeExercise('Bench press')
    fireEvent.click(done)
    await settle()
    expect(await storedSets()).toEqual([[set(225, 5, true)], [set(0, 10)]])
    // The screen has just moved on and ignores taps; not into the next test.
    await settle()
  })

  it('does not carry a removed set\'s number over to the next set', async () => {
    await putActive([bench(set(100, 8), set(200, 8))])
    await open()
    typeWithoutLeaving((await benchRow(1)).weight, '150')
    fireEvent.click(await button('Remove Bench press set 1'))
    await waitFor(() => expect(lines()).toEqual([]))
    const { weight, moreWeight } = await benchRow(1)
    expect(weight).toHaveValue('200')
    fireEvent.click(moreWeight)
    await settle()
    expect(await storedSets()).toEqual([[set(205, 8)]])
  })

  it('does not carry a number over to the same exercise further down', async () => {
    await putActive([bench(set(100, 8)), bench(set(200, 8))])
    await open()
    typeWithoutLeaving((await benchRow(1)).weight, '150')
    await removeExercise('Bench press')
    await waitFor(() => expect(screen.getByRole('textbox', { name: /^Weight/ })).toHaveValue('200'))
    const { weight, moreWeight } = await benchRow(1)
    expect(weight).toHaveValue('200')
    fireEvent.click(moreWeight)
    await settle()
    expect(await storedSets()).toEqual([[set(205, 8)]])
  })

  it('keeps a set done on a double tap and undoes it when asked', async () => {
    await putActive([bench(set(135, 8), set(145, 8))])
    await open()
    const done = await doneButton()
    fireEvent.click(done)
    fireEvent.click(done)
    await doneButton(2)
    fireEvent.click(done)
    await settle()
    expect(await storedSets()).toEqual([[set(135, 8, true), set(145, 8)]])

    fireEvent.click(await line(1))
    fireEvent.click(await button('Undo Bench press set 1'))
    await waitFor(async () => expect(await storedSet()).toEqual(set(135, 8)))
    await doneButton()
    await settle()
    fireEvent.click(done)
    await waitFor(async () => expect(await storedSet()).toEqual(set(135, 8, true)))
  })

  it('dims Done for as long as it ignores taps', async () => {
    await putActive([bench(set(135, 8), set(135, 8), set(135, 8))])
    await open()
    expect(await doneButton()).not.toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(await doneButton())
    const next = await doneButton(2)
    expect(next).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(next)
    await settle()
    expect((await storedSets())[0].map((s) => s.done)).toEqual([true, false, false])

    expect(next).not.toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(next)
    await waitFor(async () => expect((await storedSets())[0].map((s) => s.done)).toEqual([true, true, false]))
  })

  it('marks one set after another when Done is tapped steadily', async () => {
    await putActive([bench(set(135, 8), set(135, 8), set(135, 8))])
    await open()
    for (const n of [1, 2, 3]) {
      const done = await doneButton(n)
      await settle()
      fireEvent.click(done)
    }
    await waitFor(async () => expect((await storedSets())[0].every((s) => s.done)).toBe(true))
  })
})

describe('failed saves', () => {
  it('does not mark a set done when its typed weight was not saved', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const { weight } = await benchRow()
    const done = await doneButton()
    typeWithoutLeaving(weight, '150')
    failNextSave()
    fireEvent.click(done)

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    await settle()
    expect(await storedSet()).toEqual(set(135, 8))
    expect(await stored()).not.toHaveProperty('restEndsAt')
    expect(weight).toHaveValue('135')
    expect(await doneButton()).toBe(done)

    // Having seen the message and the old number, the user can still go on.
    fireEvent.click(done)
    await waitFor(async () => expect(await storedSet()).toEqual(set(135, 8, true)))
  })

  it('does not open the list, and so Finish, when a typed weight was not saved', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8))])
    await open()
    typeWithoutLeaving((await benchRow()).weight, '150')
    failNextSave()
    fireEvent.click(await button(/show all$/))

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    await settle()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click((await openList()).getByRole('button', { name: 'Finish' }))
    fireEvent.click(await answerable('Finish workout'))
    await waitFor(() => expect(window.location.hash).toBe('#/history/now/summary'))
  })

  it('shows a failure in the list, which covers the page', async () => {
    await putActive([bench(set(135, 8)), bench(set(95, 8))])
    await open()
    const list = await openList()
    failNextSave()
    fireEvent.click(list.getByRole('button', { name: 'Remove Bench press (2)' }))
    expect(await list.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect((await stored()).exercises).toHaveLength(2)
  })

  it('keeps the message until the same change is saved', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const { moreWeight, moreReps } = await benchRow()
    failNextSave()
    fireEvent.click(moreWeight)
    await screen.findByRole('alert')

    fireEvent.click(moreReps)
    await waitFor(async () => expect((await storedSet()).reps).toBe(9))
    await settle()
    expect(screen.getByRole('alert')).toBeVisible()

    fireEvent.click(moreWeight)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(await storedSet()).toEqual(set(140, 9))
  })

  it('lets the user dismiss the message', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    failNextSave()
    fireEvent.click((await benchRow()).moreWeight)
    await screen.findByRole('alert')
    fireEvent.click(await button('Dismiss message'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says when the rest timer could not be changed', async () => {
    await putActive([bench(set(135, 8, true))], { restEndsAt: NOW + 60_000 })
    await open('/history')
    const more = await button(/15 seconds more/)
    failNextSave()
    fireEvent.click(more)

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(await screen.findByText('1:00')).toBeVisible()
    fireEvent.click(more)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    await waitFor(async () => expect((await stored()).restEndsAt).toBe(NOW + 75_000))
  })
})

describe('allSaved', () => {
  const pickDip = async () =>
    fireEvent.click(
      await within(await screen.findByRole('dialog', { name: /^(Add exercise|Swap)/ })).findByRole('button', { name: 'Dip' }),
    )

  it.each<[string, () => Promise<unknown>]>([
    ['adding a set', async () => fireEvent.click(await button('Add set to Bench press'))],
    ['removing a set', async () => fireEvent.click(await button('Remove Bench press set 1'))],
    ['removing an exercise', () => removeExercise('Bench press')],
    ['adding an exercise', async () => {
      fireEvent.click((await openList()).getByRole('button', { name: 'Add exercise' }))
      await pickDip()
    }],
    ['swapping an exercise', async () => {
      fireEvent.click(await button('Swap Bench press'))
      await pickDip()
    }],
  ])('waits for %s and reports a failure', async (_, change) => {
    await putActive([bench(set(135, 8), set(135, 8))])
    await open()
    await benchRow()
    const before = await stored()
    failNextSave()
    await change()
    expect(await allSaved()).toBe(false)
    expect(await stored()).toEqual(before)

    await settle()
    await change()
    expect(await allSaved()).toBe(true)
    expect(await stored()).not.toEqual(before)
  })
})

describe('leaving the app while typing', () => {
  function hide(event: 'visibilitychange' | 'pagehide' = 'visibilitychange') {
    if (event === 'pagehide') return fireEvent(window, new Event('pagehide'))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
  }

  it.each(['visibilitychange', 'pagehide'] as const)('saves a number on %s and lets typing go on', async (event) => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const { weight } = await benchRow()
    await user.click(weight)
    await user.keyboard('62.')
    hide(event)
    await waitFor(async () => expect((await storedSet()).weight).toBe(62))
    await settle()
    expect(weight).toHaveFocus()

    // Some browsers report the focus again on return. It must not select what was typed.
    fireEvent.focus(weight)
    await user.keyboard('5')
    expect(weight).toHaveValue('62.5')
    await user.keyboard('{Enter}')
    await waitFor(async () => expect((await storedSet()).weight).toBe(62.5))
  })

  it('discards a number that is not valid, and the next typing replaces the old one', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const { weight } = await benchRow()
    await user.clear(weight)
    hide()
    expect(weight).toHaveValue('135')
    await settle()
    expect(await storedSet()).toEqual(set(135, 8))
    await user.keyboard('150{Enter}')
    await waitFor(async () => expect((await storedSet()).weight).toBe(150))
  })

  it('saves a note and lets typing go on', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    await user.click(await button('Add note to Bench press'))
    // Not closed while it is still empty.
    hide()
    await user.keyboard('wide ')
    hide()
    await waitFor(async () => expect((await stored()).exercises[0].note).toBe('wide'))
    await user.keyboard('grip{Enter}')
    await waitFor(async () => expect((await stored()).exercises[0].note).toBe('wide grip'))
  })
})

describe('leaving while typing', () => {
  it.each([
    ['150', 150],
    ['', 135],
    ['1x', 135],
  ])('with %j typed, stores %d', async (typed, weight) => {
    await putActive([bench(set(135, 8))])
    await open()
    typeWithoutLeaving((await benchRow()).weight, typed)
    await act(async () => {
      window.location.hash = '/workout'
    })
    await screen.findByRole('link', { name: 'Resume Push day' })
    await settle()
    expect(await storedSet()).toEqual(set(weight, 8))
  })
})
