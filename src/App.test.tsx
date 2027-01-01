import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { db } from './data/db'
import { ensureSeeded, saveRoutine, setRest, startWorkout } from './data/store'
import { navigate } from './router'

test('switches tabs', async () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Workout' })).toBeVisible()
  await userEvent.click(screen.getByRole('link', { name: 'History' }))
  expect(screen.getByRole('heading', { name: 'History' })).toBeVisible()
})

test.each([
  ['/routine/new', 'Workout'],
  ['/workout/active', 'Workout'],
  ['/history/abc', 'History'],
  ['/exercise/abc', 'Exercises'],
  ['/settings', 'Settings'],
  ['/nonsense', 'Workout'],
  // Names every object inherits must not match a tab.
  ['/constructor', 'Workout'],
  ['/toString', 'Workout'],
])('highlights the matching tab on %s', async (path, tab) => {
  render(<App />)
  await act(async () => navigate(path))
  await vi.waitFor(() =>
    expect(screen.getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page'),
  )
  expect(screen.getAllByRole('link', { current: 'page' })).toHaveLength(1)
})

describe('when reading the data fails', () => {
  let failing = false
  const failWhenAsked =
    <A extends unknown[], R>(read: (...args: A) => Promise<R>) =>
    (...args: A) =>
      failing ? Promise.reject(new Error('gone')) : read(...args)

  beforeEach(async () => {
    // Under every table and way of reading, so that the test does not depend on how a screen reads.
    db.use({
      stack: 'dbcore',
      name: 'failing reads',
      create: (core) => ({
        ...core,
        table: (name) => {
          const table = core.table(name)
          return {
            ...table,
            get: failWhenAsked(table.get),
            getMany: failWhenAsked(table.getMany),
            query: failWhenAsked(table.query),
            openCursor: failWhenAsked(table.openCursor),
            count: failWhenAsked(table.count),
          }
        },
      }),
    })
    await db.delete()
    await db.open()
    await ensureSeeded()
    await saveRoutine({ id: 'push', name: 'Push day', items: [{ exerciseId: 'bench-press', targetSets: 1 }] })
    const set = { id: 's', weight: 95, unit: 'lb' as const, reps: 10, done: true }
    await db.workouts.add({
      id: 'old',
      name: 'Push day',
      status: 'finished',
      startedAt: 1000,
      finishedAt: 2000,
      exercises: [{ id: 'e', exerciseId: 'bench-press', sets: [set] }],
    })
    await setRest(await startWorkout('push'), Date.now() + 60_000)
    failing = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    failing = false
    db.unuse({ stack: 'dbcore', name: 'failing reads' })
    vi.restoreAllMocks()
  })

  test.each([
    '/workout',
    '/workout/active',
    '/routine/new',
    '/routine/push',
    '/history',
    '/history/old',
    '/history/old/edit',
    '/exercises',
    '/exercise/bench-press',
    '/settings',
  ])('%s says so, and comes back with the rest timer on Try again', async (path) => {
    window.location.hash = path
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('alert')).toHaveTextContent('This could not be loaded.')
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()

    failing = false
    await userEvent.click(main.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(main.queryByRole('alert')).not.toBeInTheDocument())
    expect(await main.findByRole('heading', { level: 1 })).toBeVisible()
    expect(await screen.findByRole('timer')).toBeVisible()
  })
})
