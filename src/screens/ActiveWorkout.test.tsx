import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { db } from '../data/db'
import { ensureSeeded, saveSettings } from '../data/store'
import type { SetEntry, Unit, Workout, WorkoutExercise } from '../types'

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
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function putActive(exercises: WorkoutExercise[], extra: Partial<Workout> = {}) {
  await db.workouts.put({ id: 'now', name: 'Push day', status: 'active', startedAt: NOW, exercises, ...extra })
}

async function putFinished(id: string, startedAt: number, exercises: WorkoutExercise[]) {
  await db.workouts.put({ id, name: 'Old', status: 'finished', startedAt, finishedAt: startedAt, exercises })
}

async function open(path = '/workout/active') {
  window.location.hash = path
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('heading', { level: 1 })
  return user
}

const stored = async () => (await db.workouts.get('now'))!
const storedSet = async (exercise = 0, index = 0) => (await stored()).exercises[exercise].sets[index]
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const row = (name: string) => screen.findByRole('group', { name })
const benchRow = async (number = 1) => {
  const group = await row(`Bench press set ${number}`)
  return {
    weight: within(group).getByRole('textbox', { name: /weight/i }),
    reps: within(group).getByRole('textbox', { name: /reps/i }),
    moreWeight: within(group).getByRole('button', { name: /increase weight/i }),
    lessWeight: within(group).getByRole('button', { name: /decrease weight/i }),
    moreReps: within(group).getByRole('button', { name: /increase reps/i }),
    done: within(group).getByRole('button', { name: /^done/i }),
  }
}

function stubAudio() {
  const start = vi.fn()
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

/** Long enough for ticks, live queries and useSaved to come to rest. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)))

describe('sets', () => {
  it('stores a stepped weight and done', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    const { moreWeight, done } = await benchRow()
    await user.click(moreWeight)
    await user.click(done)

    await waitFor(async () => expect(await storedSet()).toEqual(set(140, 8, true)))
    await waitFor(() => expect(done).toHaveAttribute('aria-pressed', 'true'))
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
    const { weight, done } = await benchRow()
    weight.focus()
    fireEvent.change(weight, { target: { value: '150' } })
    fireEvent.click(done)

    await waitFor(async () => expect(await storedSet()).toEqual(set(150, 8, true)))
  })

  it('saves a typed weight before finishing', async () => {
    await putActive([bench(set(135, 8, true))])
    await open()
    const { weight } = await benchRow()
    weight.focus()
    fireEvent.change(weight, { target: { value: '150' } })
    fireEvent.click(await button('Finish'))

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
    await user.click((await benchRow()).done)

    await waitFor(async () => expect(await storedSet()).toEqual(set(135, 8, false)))
    expect((await stored()).restEndsAt).toBe(NOW + 40_000)
  })

  it('shows weights in the current unit and converts only a set whose weight is edited', async () => {
    await saveSettings({ unit: 'kg' })
    await putActive([bench(set(135, 8), set(135, 8))])
    const user = await open()
    const first = await benchRow(1)
    const second = await benchRow(2)
    expect(first.weight).toHaveValue('61')

    await user.click(first.moreReps)
    await user.click(first.done)
    await waitFor(async () => expect(await storedSet(0, 0)).toEqual(set(135, 9, true)))

    await user.click(second.moreWeight)
    await waitFor(async () => expect(await storedSet(0, 1)).toEqual(set(63.5, 8, false, 'kg')))
  })

  it('adds and removes sets', async () => {
    await putActive([bench(set(135, 8, true), set(145, 5))])
    const user = await open()
    await user.click(await button('Add set to Bench press'))
    await row('Bench press set 3')
    await user.click(await button('Remove Bench press set 1'))

    await waitFor(async () => expect((await stored()).exercises[0].sets).toEqual([set(145, 5), set(145, 5)]))
  })
})

describe('last time', () => {
  it.each<[string, Unit, SetEntry[], string]>([
    ['equal weights', 'lb', [set(135, 8, true), set(135, 8, true), set(135, 7, true)], 'last: 135 × 8, 8, 7'],
    ['different weights', 'lb', [set(135, 8, true), set(145, 5, true)], 'last: 135 × 8, 145 × 5'],
    ['no weight', 'lb', [set(0, 12, true), set(0, 10, true)], 'last: 12, 10'],
    ['another unit', 'kg', [set(135, 8, true), set(135, 7, true)], 'last: 61 × 8, 7'],
  ])('shows %s', async (_, unit, sets, text) => {
    await saveSettings({ unit })
    await putFinished('older', NOW - 2000, [bench(set(95, 5, true))])
    await putFinished('newer', NOW - 1000, [bench(...sets)])
    await putActive([bench(set(135, 8))])
    await open()
    expect(await screen.findByText(text)).toBeVisible()
  })

  it('shows nothing without history', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    await benchRow()
    await settle()
    expect(screen.queryByText(/last:/)).not.toBeInTheDocument()
  })
})

describe('rest timer', () => {
  it('keeps its place across a remount and says when the rest is over', async () => {
    await putActive([bench(set(135, 8), set(135, 8))])
    const user = await open()
    await user.click((await benchRow()).done)
    expect(await screen.findByText('1:30')).toBeVisible()

    cleanup()
    vi.setSystemTime(NOW + 30_000)
    const again = await open()
    expect(await screen.findByText('1:00')).toBeVisible()

    vi.setSystemTime(NOW + 95_000)
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Rest over')).toBeVisible()

    await again.click((await benchRow(2)).done)
    expect(await screen.findByText('1:30')).toBeVisible()
  })

  it('uses the rest length from settings', async () => {
    await saveSettings({ restSeconds: 150 })
    await putActive([bench(set(135, 8))])
    const user = await open()
    await user.click((await benchRow()).done)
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

describe('finishing', () => {
  it('offers to discard or keep going when no set is done', async () => {
    await putActive([bench(set(135, 8))])
    const user = await open()
    await user.click(await button('Finish'))
    await user.click(await button('Keep going'))
    expect((await stored()).status).toBe('active')

    await user.click(await button('Finish'))
    await user.click(await button('Discard workout'))
    await waitFor(async () => expect(await db.workouts.count()).toBe(0))
    expect(await button('Start empty workout')).toBeVisible()
  })

  it('asks before dropping sets that are not done', async () => {
    await putActive([bench(set(135, 8, true), set(135, 8), set(135, 8))])
    const user = await open()
    await user.click(await button('Finish'))
    expect(await screen.findByText('2 sets are not done and will be dropped.')).toBeVisible()
    expect((await stored()).status).toBe('active')

    await user.click(await button('Finish workout'))
    await waitFor(() => expect(window.location.hash).toBe('#/history'))
    expect((await stored()).exercises[0].sets).toEqual([set(135, 8, true)])
  })

  it('finishes at once when Finish follows the last Done immediately', async () => {
    await putActive([bench(set(135, 8))])
    await open()
    const finish = await button('Finish')
    fireEvent.click((await benchRow()).done)
    fireEvent.click(finish)

    await waitFor(() => expect(window.location.hash).toBe('#/history'))
    expect((await stored()).status).toBe('finished')
    expect(await screen.findByRole('heading', { name: 'History' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Rest timer' })).not.toBeInTheDocument()
  })

  it('discards at any time after confirmation', async () => {
    await putActive([bench(set(135, 8, true))])
    const user = await open()
    await user.click(await button('Discard workout'))
    await user.click(await button('Keep going'))
    expect(await db.workouts.count()).toBe(1)

    await user.click(await button('Discard workout'))
    await user.click(await button('Yes, discard'))
    await waitFor(async () => expect(await db.workouts.count()).toBe(0))
  })
})

describe('exercises', () => {
  it('adds an exercise from the picker', async () => {
    await putActive([])
    const user = await open()
    await user.click(await button('Add exercise'))
    await user.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Bench press' }))

    expect(await row('Bench press set 3')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks before removing an exercise only if it has done sets', async () => {
    await putActive([bench(set(135, 8, true)), bench(set(95, 8))])
    const user = await open()
    await user.click(await button('Remove Bench press (2)'))
    await waitFor(async () => expect((await stored()).exercises).toHaveLength(1))

    await user.click(await button('Remove Bench press'))
    expect(await screen.findByText('Remove Bench press and its 1 done set?')).toBeVisible()
    expect((await stored()).exercises).toHaveLength(1)
    await user.click(await button('Yes, remove'))
    await waitFor(async () => expect((await stored()).exercises).toHaveLength(0))
  })

  it('names every button uniquely', async () => {
    await putActive([bench(set(135, 8), set(135, 8)), bench(set(95, 8))], { restEndsAt: NOW + 60_000 })
    await open()
    await row('Bench press (2) set 1')
    await button('Skip rest')
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(new Set(names).size).toBe(names.length)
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(db.workouts, 'put').mockRejectedValueOnce(new Error('full'))
  fireEvent.click(moreWeight)

  expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
  await waitFor(() => expect(weight).toHaveValue('135'))
  vi.restoreAllMocks()
})
