import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { exportBackup, importBackup } from '../data/backup'
import { db } from '../data/db'
import { ensureSeeded, previousSets, saveSettings, startWorkout } from '../data/store'
import { dateLabel } from '../domain/labels'
import { answerable } from '../test/answerable'
import type { StoredSet, StoredWorkout, Unit } from '../types'

const MINUTE = 60_000
/** Local time. */
const at = (month: number, day: number, hour = 18, minute = 5) => new Date(2026, month - 1, day, hour, minute, 7, 89).getTime()
const NOW = at(12, 20, 12, 0)

const set = (id: string, weight: number, reps: number, unit: Unit = 'lb'): StoredSet => ({ id, weight, unit, reps, done: true })

const older: StoredWorkout = {
  id: 'older',
  name: 'Push day',
  status: 'finished',
  startedAt: at(12, 1),
  finishedAt: at(12, 1) + 65 * MINUTE,
  exercises: [{ id: 'o1', exerciseId: 'bench-press', sets: [set('o1s1', 135, 8)] }],
}
/** With everything that the editor does not show. */
const latest = {
  routineId: 'gone',
  id: 'latest',
  status: 'finished',
  name: 'Push day',
  fromTheFuture: { mood: 'good' },
  startedAt: at(12, 8),
  finishedAt: at(12, 8) + 65 * MINUTE,
  exercises: [
    {
      targetReps: 6,
      note: 'wide grip',
      id: 'l1',
      exerciseId: 'bench-press',
      lastEntry: 1,
      tempo: '3-1-1',
      sets: [{ ...set('l1s1', 145, 5), rpe: 8 }, set('l1s2', 60, 6, 'kg')],
    },
    { id: 'l2', exerciseId: 'squat', sets: [set('l2s1', 200, 5)] },
    { id: 'l3', exerciseId: 'plank', sets: [{ ...set('l3s1', 0, 0), seconds: 60 }] },
  ],
} as StoredWorkout

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  await db.delete()
  await db.open()
  await ensureSeeded()
  await db.workouts.bulkAdd([older, latest])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function open(path = '/history/latest/edit') {
  window.location.hash = path
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('heading', { level: 1 })
  return user
}
type User = Awaited<ReturnType<typeof open>>

const button = (name: string | RegExp) => screen.findByRole('button', { name })
const field = (name: string) => screen.findByRole('textbox', { name })
const date = () => screen.findByLabelText<HTMLInputElement>('Date')
const region = (name: string) => screen.findByRole('region', { name })
const stored = async (id = 'latest') => (await db.workouts.get(id))!
const text = async (id = 'latest') => JSON.stringify(await stored(id))
const unchanged = async () => expect(await text()).toBe(JSON.stringify(latest))
/** Without waiting for the second of two taps in one place to count again. */
const click = async (name: string | RegExp) => fireEvent.click(await button(name))

async function type(user: User, name: string, value: string) {
  const input = await field(name)
  await user.clear(input)
  await user.type(input, value)
}

async function save() {
  await click('Save')
  await screen.findByRole('link', { name: 'Edit workout' })
}

describe('editing a past workout', () => {
  it('opens from its page and changes history, the best, the chart and the next "last time"', async () => {
    const user = await open('/history/latest')
    await user.click(await screen.findByRole('link', { name: 'Edit workout' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Edit workout' })).toBeVisible()
    expect(await date()).toHaveValue('2026-12-08')

    await click('Set 1: 145 lb × 5')
    await type(user, 'Weight, Bench press set 1', '155')
    await type(user, 'Note for Bench press', 'close grip')
    fireEvent.change(await date(), { target: { value: '2026-12-10' } })
    await click('Add set to Squat')
    await type(user, 'Reps, Squat set 2', '4')
    await click('Set 2: 60 kg × 6')
    await click('Remove Bench press set 2')
    await click('Remove exercise Plank')
    await user.click(await answerable('Yes, remove'))
    await click('Add exercise')
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Dip' }))
    await type(user, 'Weight, Dip set 1', '25')
    await unchanged()
    await save()

    expect(screen.getByText('155 lb × 5')).toBeVisible()
    expect(screen.getByText('close grip')).toBeVisible()
    const after = await stored()
    expect(after).toEqual({
      ...latest,
      startedAt: at(12, 10),
      finishedAt: at(12, 10) + 65 * MINUTE,
      exercises: [
        { ...latest.exercises[0], note: 'close grip', sets: [{ ...latest.exercises[0].sets[0], weight: 155 }] },
        { ...latest.exercises[1], sets: [latest.exercises[1].sets[0], { ...set('', 200, 4), id: expect.any(String) }] },
        { id: expect.any(String), exerciseId: 'dip', sets: [{ ...set('', 25, 8), id: expect.any(String) }] },
      ],
    })

    await user.click(screen.getByRole('link', { name: 'Bench press' }))
    const best = await region('Personal best')
    expect(best).toHaveTextContent('155 lb × 5')
    expect(best).toHaveTextContent(dateLabel(at(12, 10)))
    expect(screen.getByRole('img', { name: /per workout/i })).toHaveAccessibleName(/155 lb/)
    await act(async () => void (window.location.hash = '/history'))
    expect(await screen.findByRole('link', { name: /December 10, 1 workout/ })).toBeVisible()
    expect(screen.queryByRole('link', { name: /December 8/ })).not.toBeInTheDocument()

    expect(await previousSets('bench-press')).toMatchObject([{ weight: 155, reps: 5 }])
    const id = await startWorkout()
    await db.workouts.update(id, { exercises: [{ id: 'n', exerciseId: 'bench-press', sets: [] }] })
    await act(async () => void (window.location.hash = '/workout/active'))
    expect(await screen.findByText(/^Last time/)).toHaveTextContent('Last time (close grip): 155 × 5')
  })

  it('follows a date moved before another workout', async () => {
    await open()
    fireEvent.change(await date(), { target: { value: '2026-11-30' } })
    await save()
    expect(await previousSets('bench-press')).toMatchObject([{ weight: 135, reps: 8 }])
  })

  it('leaves the values filled in in a workout in progress', async () => {
    await db.routines.add({ id: 'r', name: 'R', items: [{ exerciseId: 'squat', targetSets: 1 }] })
    const id = await startWorkout('r')
    const before = await text(id)
    const user = await open()
    await click('Set 1: 200 lb × 5')
    await type(user, 'Weight, Squat set 1', '300')
    await save()
    expect(await text(id)).toBe(before)
  })

  it('writes nothing when nothing was changed, also after changing it back', async () => {
    await saveSettings({ unit: 'kg' })
    const put = vi.spyOn(db.workouts, 'put')
    const user = await open()
    await save()
    await user.click(await screen.findByRole('link', { name: 'Edit workout' }))
    await click('Set 1: 145 lb × 5')
    await click('Increase weight, Bench press set 1')
    await click('Decrease weight, Bench press set 1')
    fireEvent.change(await date(), { target: { value: '2026-12-01' } })
    fireEvent.change(await date(), { target: { value: '2026-12-08' } })
    await type(user, 'Note for Bench press', 'x')
    await type(user, 'Note for Bench press', 'wide grip')
    await save()
    expect(put).not.toHaveBeenCalled()
    await unchanged()
  })

  it('keeps the unit of each set, and gives a new set that of the one above', async () => {
    await saveSettings({ unit: 'kg' })
    const user = await open()
    await click('Set 1: 145 lb × 5')
    await click('Increase weight, Bench press set 1')
    await click('Add set to Bench press')
    expect(await field('Weight, Bench press set 3')).toHaveValue('60')
    await click('Add set to Squat')
    await type(user, 'Weight, Squat set 2', '0')
    await click('Add set to Plank')
    await click('Increase time, Plank set 2')
    await save()
    const { exercises } = await stored()
    const numbers = exercises.map((e) => e.sets.map(({ weight, unit, reps, seconds, done }) => [weight, unit, reps, seconds, done]))
    expect(numbers).toEqual([
      [
        [150, 'lb', 5, undefined, true],
        [60, 'kg', 6, undefined, true],
        [60, 'kg', 6, undefined, true],
      ],
      [
        [200, 'lb', 5, undefined, true],
        [0, 'lb', 5, undefined, true],
      ],
      [
        [0, 'lb', 0, 60, true],
        [0, 'lb', 0, 65, true],
      ],
    ])
  })

  it('counts a number that is still being typed', async () => {
    await open()
    await click('Set 1: 145 lb × 5')
    const input = await field('Weight, Bench press set 1')
    input.focus()
    fireEvent.change(input, { target: { value: '152,5' } })
    // Without leaving the field, as on an iPhone.
    await save()
    expect((await stored()).exercises[0].sets[0].weight).toBe(152.5)
  })

  it('does not take numbers that logging would not take', async () => {
    const user = await open()
    await click('Set 1: 1:00')
    await type(user, 'Time, Plank set 1', '2')
    await click('Set 1: 200 lb × 5')
    await type(user, 'Reps, Squat set 1', '4.5')
    await save()
    await unchanged()
  })

  it('removes a note that was cleared', async () => {
    const user = await open()
    await user.clear(await field('Note for Bench press'))
    await save()
    expect((await stored()).exercises[0]).not.toHaveProperty('note')
  })

  it('makes a backup that restores, also with a timed exercise made just now', async () => {
    // As an old file could have it: pointing at an exercise that is then removed.
    await db.workouts.update('latest', { currentId: 'l2' })
    const user = await open()
    await click('Remove exercise Squat')
    await user.click(await answerable('Yes, remove'))
    await click('Add exercise')
    const picker = within(await screen.findByRole('dialog'))
    await user.type(picker.getByRole('searchbox'), 'Wall sit')
    await user.click(picker.getByRole('button', { name: 'New exercise' }))
    await user.click(picker.getByRole('checkbox', { name: 'Timed' }))
    await user.click(picker.getByRole('button', { name: 'Add exercise' }))
    expect(await field('Time, Wall sit set 1')).toHaveValue('0:30')
    await click('Add set to Wall sit')
    await save()
    const before = await text()
    await importBackup(await exportBackup())
    expect(await text()).toBe(before)
  })
})

describe('the date', () => {
  it('leaves out a finish time that was never there', async () => {
    const { finishedAt: _, ...open_ } = older
    await db.workouts.put(open_)
    await open('/history/older/edit')
    fireEvent.change(await date(), { target: { value: '2026-12-20' } })
    await save()
    // Not at its time of day, which is still to come.
    expect(await stored('older')).toStrictEqual({ ...open_, startedAt: NOW })
  })

  it('moved to today does not start in the future, and the workout stays the latest', async () => {
    await open('/history/older/edit')
    fireEvent.change(await date(), { target: { value: '2026-12-20' } })
    await save()
    expect(await stored('older')).toEqual({ ...older, startedAt: NOW - 65 * MINUTE, finishedAt: NOW })
    expect(await previousSets('bench-press')).toMatchObject([{ weight: 135, reps: 8 }])
  })

  it.each([
    ['2026-12-21', /future/i],
    ['12026-12-01', /future/i],
    ['', /choose/i],
    ['0202-12-01', /choose/i],
  ])('refuses %j and keeps the draft', async (value, message) => {
    const user = await open()
    expect(await date()).toHaveAttribute('max', '2026-12-20')
    await type(user, 'Note for Bench press', 'close grip')
    fireEvent.change(await date(), { target: { value } })
    await click('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    await unchanged()
    fireEvent.change(await date(), { target: { value: '2026-12-09' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await save()
    expect((await stored()).exercises[0].note).toBe('close grip')
  })
})

describe('leaving the editor', () => {
  const leaveBy = {
    Back: async () => fireEvent.click(await screen.findByRole('link', { name: 'Back' })),
    'another tab': async () => fireEvent.click(await screen.findByRole('link', { name: 'Settings' })),
    "the browser's back": async () => act(async () => window.history.back()),
  }

  it.each(Object.entries(leaveBy))('by %s asks first when something was changed', async (_, leave) => {
    window.location.hash = '/history/latest'
    const user = await open()
    await type(user, 'Note for Bench press', 'close grip')
    await leave()
    await user.click(await answerable('Keep editing'))
    expect(await field('Note for Bench press')).toHaveValue('close grip')
    await leave()
    expect(await screen.findByText('Discard changes?')).toBeVisible()
    await user.click(await answerable('Discard'))
    await waitFor(() => expect(window.location.hash).not.toBe('#/history/latest/edit'))
    await unchanged()
  })

  it.each(Object.entries(leaveBy))('by %s asks also while a number is being typed', async (_, leave) => {
    window.location.hash = '/history/latest'
    await open()
    await click('Set 1: 145 lb × 5')
    const input = await field('Weight, Bench press set 1')
    input.focus()
    fireEvent.change(input, { target: { value: '155' } })
    await leave()
    await answerable('Keep editing')
    expect(input).toHaveValue('155')
  })

  it.each(Object.entries(leaveBy))('by %s does not ask when nothing was changed', async (_, leave) => {
    window.location.hash = '/history/latest'
    await open()
    await date()
    await leave()
    await waitFor(() => expect(window.location.hash).not.toBe('#/history/latest/edit'))
    expect(screen.queryByText('Discard changes?')).not.toBeInTheDocument()
  })
})

describe('a save that cannot be made', () => {
  const change = async (user: User) => {
    await click('Set 1: 145 lb × 5')
    await type(user, 'Weight, Bench press set 1', '155')
  }

  it('keeps the draft after a failure and can be repeated', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = await open()
    await change(user)
    vi.spyOn(db.workouts, 'put').mockRejectedValueOnce(new Error('full'))
    await click('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be saved\. try again/i)
    await unchanged()
    expect(await field('Weight, Bench press set 1')).toHaveValue('155')
    await save()
    expect((await stored()).exercises[0].sets[0].weight).toBe(155)
  })

  it('says so when the workout was changed elsewhere, and leaves that change', async () => {
    const user = await open()
    await change(user)
    await db.workouts.update('latest', { 'exercises.0.sets.1.reps': 7 } as never)
    const theirs = await text()
    await click('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed somewhere else/i)
    expect(await text()).toBe(theirs)
    expect(await field('Weight, Bench press set 1')).toHaveValue('155')
  })

  it('says so when the workout is gone, and does not bring it back', async () => {
    const user = await open()
    await change(user)
    await db.workouts.delete('latest')
    await click('Save')
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer/i)
    expect(await stored()).toBeUndefined()
  })
})

describe('removing', () => {
  it('asks before removing an exercise with sets, and says when one without sets will go', async () => {
    const user = await open()
    await click('Remove exercise Bench press')
    await user.click(await answerable('Keep exercise'))
    expect(await region('Bench press')).toBeVisible()

    await click('Set 1: 200 lb × 5')
    await click('Remove Squat set 1')
    expect(await region('Squat')).toHaveTextContent(/removed when you save/i)
    await save()
    expect((await stored()).exercises.map((e) => e.id)).toEqual(['l1', 'l3'])
  })

  it('offers to delete the workout when no set is left', async () => {
    const user = await open('/history/older/edit')
    await click('Set 1: 135 lb × 8')
    await click('Remove Bench press set 1')
    await click('Save')
    await user.click(await answerable('Keep editing'))
    expect(await text('older')).toBe(JSON.stringify(older))

    await click('Save')
    await user.click(await answerable('Delete workout'))
    expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeVisible()
    expect(await stored('older')).toBeUndefined()
    await unchanged()
  })

  it('takes the offer to delete back once there is a set again', async () => {
    await open('/history/older/edit')
    await click('Set 1: 135 lb × 8')
    await click('Remove Bench press set 1')
    await click('Save')
    await button('Delete workout')
    await click('Add set to Bench press')
    expect(screen.queryByRole('button', { name: 'Delete workout' })).not.toBeInTheDocument()
  })

  it('does not delete a workout that was changed elsewhere', async () => {
    const user = await open('/history/older/edit')
    await click('Remove exercise Bench press')
    await user.click(await answerable('Yes, remove'))
    await db.workouts.update('older', { name: 'Other' })
    await click('Save')
    await user.click(await answerable('Delete workout'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed somewhere else/i)
    expect((await stored('older')).name).toBe('Other')
  })
})

it('saves once on a double tap', async () => {
  const put = vi.spyOn(db.workouts, 'put')
  const user = await open()
  await type(user, 'Note for Bench press', 'close grip')
  const saveButton = await button('Save')
  fireEvent.click(saveButton)
  fireEvent.click(saveButton)
  await screen.findByRole('link', { name: 'Edit workout' })
  expect(put).toHaveBeenCalledTimes(1)
})

it.each(['nothing', 'now'])('does not open an unknown or unfinished workout (%s)', async (id) => {
  await db.workouts.add({ ...older, id: 'now', status: 'active' })
  await open(`/history/${id}/edit`)
  expect(await screen.findByText('Workout not found.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
})

it.each([
  ['workout', () => vi.spyOn(db.workouts, 'get')],
  ['exercises', () => vi.spyOn(db.exercises, 'toArray')],
])('says when the %s could not be read, with a way back and another try', async (_, spy) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const read = spy().mockRejectedValue(new Error('gone'))
  await open()
  expect(await screen.findByRole('alert')).toHaveTextContent('This could not be loaded.')
  expect(screen.getByRole('link', { name: 'Back to history' })).toHaveAttribute('href', '#/history')
  read.mockRestore()
  await click('Try again')
  expect(await date()).toHaveValue('2026-12-08')
})

describe('after an edit', () => {
  it('the suggestion follows', async () => {
    await db.workouts.put({ ...older, startedAt: at(12, 15), exercises: [{ id: 'o1', exerciseId: 'bench-press', sets: [set('o1s1', 135, 8), set('o1s2', 135, 8)] }] })
    await db.routines.add({ id: 'r', name: 'R', items: [{ exerciseId: 'bench-press', targetSets: 2, targetReps: 8 }] })
    await startWorkout('r')
    await open('/workout/active')
    expect(await screen.findByText('Try 140')).toBeVisible()

    await act(async () => void (window.location.hash = '/history/older/edit'))
    const user = userEvent.setup()
    await date()
    await click('Set 2: 135 lb × 8')
    await type(user, 'Reps, Bench press set 2', '6')
    await save()
    await act(async () => void (window.location.hash = '/workout/active'))
    expect(await screen.findByText('Aim for 8 on every set')).toBeVisible()
    expect(screen.queryByText(/^Try/)).not.toBeInTheDocument()
  })

  it('the sets per muscle follow, also to another week', async () => {
    await db.workouts.update('latest', { startedAt: at(12, 20, 9), finishedAt: at(12, 20, 10) })
    await open('/history')
    const legs = async () =>
      within(await screen.findByRole('row', { name: /^Legs/ })).getAllByRole('cell').map((cell) => cell.textContent)
    await waitFor(async () => expect(await legs()).toEqual(['1', '0']))

    await act(async () => void (window.location.hash = '/history/latest/edit'))
    await click('Add set to Squat')
    await save()
    await act(async () => void (window.location.hash = '/history'))
    await waitFor(async () => expect(await legs()).toEqual(['2', '0']))

    await act(async () => void (window.location.hash = '/history/latest/edit'))
    fireEvent.change(await date(), { target: { value: '2026-12-14' } })
    await save()
    await act(async () => void (window.location.hash = '/history'))
    await waitFor(async () => expect(await legs()).toEqual(['0', '2']))
  })
})
