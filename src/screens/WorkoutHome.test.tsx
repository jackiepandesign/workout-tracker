import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from '../App'
import { db } from '../data/db'
import { deleteRoutine, deleteWorkout, ensureSeeded, finish, startWorkout } from '../data/store'
import type { Routine, SetEntry, Workout } from '../types'

// A Wednesday.
const NOW = new Date(2026, 11, 30, 10).getTime()
const daysAgo = (days: number, hour = 10) => new Date(2026, 11, 30 - days, hour).getTime()

beforeEach(async () => {
  // Only the clock is fake; IndexedDB needs real timers.
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const set = (reps: number, more: Partial<SetEntry> = {}): SetEntry => ({ weight: 100, unit: 'lb', reps, done: true, ...more })
const hold = (seconds: number) => set(0, { weight: 0, seconds })

async function putWorkout(id: string, name: string, startedAt: number, sets: Record<string, SetEntry[]>, more: Partial<Workout> = {}) {
  const exercises = Object.entries(sets).map(([exerciseId, sets]) => ({
    id: `${id} ${exerciseId}`,
    exerciseId,
    sets: sets.map((s, i) => ({ ...s, id: `${id} ${exerciseId} ${i}` })),
  }))
  await db.workouts.put({ id, name, status: 'finished', startedAt, finishedAt: startedAt + 3_600_000, ...more, exercises })
}

const putRoutines = (...routines: Routine[]) => db.routines.bulkPut(routines)
const day = (n: number, items: Routine['items'] = [{ exerciseId: 'squat', targetSets: 3 }]): Routine => ({
  id: `day-${n}`,
  name: `Day ${n}`,
  items,
})

async function open() {
  window.location.hash = '/workout'
  render(<App />)
  return within(screen.getByRole('main'))
}

const button = (name: string | RegExp) => screen.findByRole('button', { name })
const headings = () => within(screen.getByRole('main')).getAllByRole('heading').map((h) => h.textContent)
const exercisesIn = (area: HTMLElement) => within(area).getAllByRole('listitem').map((li) => li.textContent)

describe('the next routine', () => {
  it('comes first, with its exercises and the only large Start button', async () => {
    await putRoutines(day(10), day(1), day(2), day(3, [
      { exerciseId: 'bench-press', targetSets: 4, targetReps: 12 },
      { exerciseId: 'plank', targetSets: 3 },
      { exerciseId: 'squat', targetSets: 2 },
      { exerciseId: 'dip', targetSets: 1 },
      { exerciseId: 'gone', targetSets: 3 },
    ]))
    await putWorkout('a', 'Day 3', daysAgo(6), { plank: [hold(45), hold(40)], squat: [set(8), set(8), set(5)] })
    await putWorkout('b', 'Day 2', daysAgo(1), { 'bench-press': [set(8)] })
    await open()

    const card = await screen.findByRole('region', { name: 'Next up: Day 3' })
    expect(exercisesIn(card)).toEqual([
      'Bench press4 × 12',
      'Plank3 × 0:45',
      'Squat2 × 8',
      'Dip1 set',
      'Unknown exercise3 sets',
    ])
    expect(within(card).getByText('Last done Dec 24')).toBeVisible()
    expect(within(card).getByRole('link', { name: 'Edit Day 3' })).toHaveAttribute('href', '#/routine/day-3')
    expect(screen.getAllByRole('button', { name: /^Start Day/ })).toEqual([within(card).getByRole('button')])
    // By number, as the rotation goes.
    expect(headings()).toEqual(['Workout', 'Next up: Day 3', '1 workout this week', 'Other routines', 'Day 1', 'Day 2', 'Day 10'])
  })

  it('leaves out the target after a long break, and when it was last done if never', async () => {
    await putRoutines(day(1))
    await putWorkout('a', 'Workout', daysAgo(40), { squat: [set(8), set(8)] })
    await open()
    const card = await screen.findByRole('region', { name: 'Next up: Day 1' })
    expect(exercisesIn(card)).toEqual(['Squat3 sets'])
    expect(within(card).queryByText(/Last done/)).not.toBeInTheDocument()
    expect(screen.queryByText('Other routines')).not.toBeInTheDocument()
  })

  it('gives each entry of an exercise done twice only its own target', async () => {
    const twice = (exerciseId: string) => [1, 2].map(() => ({ exerciseId, targetSets: 2 }))
    await putRoutines(day(1, [...twice('squat'), ...twice('plank'), ...twice('dip')]))
    const lift = (weight: number, reps: number) => [set(reps, { weight }), set(reps, { weight })]
    const entries: [string, SetEntry[]][] = [
      ['squat', lift(95, 15)],
      ['squat', lift(185, 5)],
      ['plank', [hold(60)]],
      ['plank', [hold(30)]],
      ['dip', lift(0, 12)],
      ['dip', lift(0, 8)],
    ]
    await putWorkout('a', 'Day 1', daysAgo(3), {}, {})
    await db.workouts.update('a', {
      exercises: entries.map(([exerciseId, sets], i) => ({
        id: `e${i}`,
        exerciseId,
        sets: sets.map((s, j) => ({ ...s, id: `e${i}s${j}` })),
      })),
    })
    await open()
    const card = await screen.findByRole('region', { name: 'Next up: Day 1' })
    expect(exercisesIn(card)).toEqual([
      'Squat2 sets',
      'Squat (2)2 × 5',
      'Plank2 × 1:00',
      'Plank (2)2 sets',
      'Dip2 × 12',
      'Dip (2)2 sets',
    ])
  })

  it('is not moved by a workout without done sets', async () => {
    await putRoutines(day(1), day(2), day(3))
    await putWorkout('a', 'Day 1', daysAgo(4), { squat: [set(8)] })
    await putWorkout('b', 'Day 2', daysAgo(1), {})
    await putWorkout('c', 'Day 2', daysAgo(0), { squat: [set(8, { done: false })] })
    await open()
    expect(await screen.findByRole('region', { name: 'Next up: Day 2' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'No workouts yet this week' })).toBeVisible()
    expect(screen.queryByText(/Last done/)).not.toBeInTheDocument()
  })

  it('starts once on a double tap', async () => {
    await putRoutines(day(1), day(2))
    await open()
    const start = await button('Start Day 1')
    fireEvent.click(start)
    fireEvent.click(start)
    await waitFor(() => expect(window.location.hash).toBe('#/workout/active'))
    await screen.findByRole('heading', { name: 'Squat' })
    expect(await db.workouts.toArray()).toMatchObject([{ name: 'Day 1', routineId: 'day-1' }])
  })
})

describe('the other routines', () => {
  it('are rows that open to show exercises, Start and Edit', async () => {
    await putRoutines(day(1), day(2, [{ exerciseId: 'dip', targetSets: 3, targetReps: 10 }]))
    await putWorkout('a', 'Day 2', daysAgo(8), { dip: [set(10)] })
    await open()
    const row = await button('Day 2')
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Start Day 2' })).not.toBeInTheDocument()

    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Dip').closest('li')).toHaveTextContent('3 × 10')
    expect(screen.getByText('Last done Dec 22')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Edit Day 2' })).toHaveAttribute('href', '#/routine/day-2')
    fireEvent.click(screen.getByRole('button', { name: 'Start Day 2' }))
    await waitFor(() => expect(window.location.hash).toBe('#/workout/active'))
    expect(await db.workouts.where('status').equals('active').toArray()).toMatchObject([{ name: 'Day 2' }])
  })

  it('close again', async () => {
    await putRoutines(day(1), day(2))
    await open()
    const row = await button('Day 2')
    fireEvent.click(row)
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Edit Day 2' })).not.toBeInTheDocument()
  })
})

describe('with a workout active', () => {
  it('offers to resume it first and starts nothing else', async () => {
    await putRoutines(day(2), day(3), day(4))
    await putWorkout('now', 'Day 3', NOW, {
      squat: Array.from({ length: 7 }, (_, i) => set(8, { done: i < 5 })),
      dip: Array.from({ length: 5 }, () => set(8, { done: false })),
    }, { status: 'active', finishedAt: undefined })
    const main = await open()

    const resume = await screen.findByRole('link', { name: 'Resume Day 3' })
    expect(resume).toHaveAttribute('href', '#/workout/active')
    expect(main.getAllByRole('link')[0]).toBe(resume)
    expect(screen.getByText('5 of 12 sets done')).toBeVisible()
    expect(screen.getByText('Finish or discard it to start another.')).toBeVisible()
    expect(headings()).toEqual(['Workout', 'No workouts yet this week', 'Routines', 'Day 2', 'Day 3', 'Day 4'])

    fireEvent.click(await button('Day 4'))
    expect(screen.getByRole('link', { name: 'Edit Day 4' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /start/i })).not.toBeInTheDocument()
  })

  it('keeps the workout when its routine is deleted', async () => {
    await putRoutines(day(1), day(2))
    await startWorkout('day-1')
    await open()
    await screen.findByRole('link', { name: 'Resume Day 1' })
    await act(() => deleteRoutine('day-1'))
    await waitFor(() => expect(headings()).toEqual(['Workout', 'No workouts yet this week', 'Routines', 'Day 2']))
    fireEvent.click(screen.getByRole('link', { name: 'Resume Day 1' }))
    fireEvent.click(await button('Done · set 1, Squat'))
    await button('Done · set 2, Squat')
    await act(async () => void (window.location.hash = '/workout'))
    expect(await screen.findByText('1 of 3 sets done')).toBeVisible()

    // The rotation goes on after it once it is finished.
    const [{ id }] = await db.workouts.toArray()
    await act(async () => void (await finish(id)))
    expect(await screen.findByRole('region', { name: 'Next up: Day 2' })).toBeVisible()
  })

  it('says when it has no sets', async () => {
    await startWorkout()
    await open()
    expect(await screen.findByRole('link', { name: 'Resume workout' })).toBeVisible()
    expect(screen.getByText('No sets yet')).toBeVisible()
    expect(screen.queryByRole('button', { name: /start/i })).not.toBeInTheDocument()
  })
})

it('follows when a workout is deleted', async () => {
  await putRoutines(day(1), day(2), day(3))
  await putWorkout('a', 'Day 1', daysAgo(5), { squat: [set(8), set(8)] })
  await putWorkout('b', 'Day 2', daysAgo(0, 9), { squat: [set(12, { weight: 110 })] })
  await open()
  const card = await screen.findByRole('region', { name: 'Next up: Day 3' })
  expect(exercisesIn(card)).toEqual(['Squat3 × 12'])
  expect(screen.getByRole('heading', { name: '1 workout this week' })).toBeVisible()

  await act(() => deleteWorkout('b'))
  const next = await screen.findByRole('region', { name: 'Next up: Day 2' })
  expect(exercisesIn(next)).toEqual(['Squat3 × 8'])
  expect(within(next).queryByText(/Last done/)).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'No workouts yet this week' })).toBeVisible()
})

it('explains routines when there are none, and offers creating one or starting empty', async () => {
  await open()
  expect(await screen.findByText(/^No routines yet\. Save the exercises you do together/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'New routine' })).toHaveAttribute('href', '#/routine/new')
  expect(screen.getByRole('button', { name: 'Start empty workout' })).toBeVisible()
  expect(headings()).toEqual(['Workout', 'No workouts yet this week'])
})
