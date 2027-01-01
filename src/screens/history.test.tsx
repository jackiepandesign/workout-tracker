import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import ProgressChart from '../components/ProgressChart'
import { db } from '../data/db'
import { ensureSeeded, saveSettings } from '../data/store'
import { dateLabel, timeLabel } from '../domain/labels'
import { answerable } from '../test/answerable'
import type { SetEntry, Unit } from '../types'

const DAY = 86_400_000
const START = new Date(2026, 11, 1, 18, 0).getTime()

const set = (weight: number, reps: number, unit: Unit = 'lb'): SetEntry => ({ weight, unit, reps, done: true })

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function put(
  id: string,
  day: number,
  exercises: [exerciseId: string, sets: SetEntry[], note?: string][],
  status: 'active' | 'finished' = 'finished',
) {
  const startedAt = START + day * DAY
  await db.workouts.put({
    id,
    name: `Workout ${id}`,
    status,
    startedAt,
    ...(status === 'finished' && { finishedAt: startedAt + 65 * 60_000 }),
    exercises: exercises.map(([exerciseId, sets, note], i) => ({
      id: `${id}-e${i}`,
      exerciseId,
      ...(note && { note }),
      sets: sets.map((s, j) => ({ ...s, id: `${id}-e${i}s${j}` })),
    })),
  })
}

/** The Task 2 bench data: 135 × 8, then 145 × 5 and 145 × 6. */
async function putBench() {
  await put('a', 0, [['bench-press', [set(135, 8)]]])
  await put('b', 7, [['bench-press', [set(145, 5), set(145, 6)]]])
}

async function open(path: string) {
  window.location.hash = path
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('heading', { level: 1 })
  return user
}

const best = () => screen.findByRole('region', { name: 'Personal best' })
const chart = () => screen.queryByRole('img', { name: /per workout/i })

describe('history list', () => {
  it('lists finished workouts newest first without the active one', async () => {
    await putBench()
    await put('now', 9, [['squat', [set(100, 5)]]], 'active')
    await open('/history')

    const rows = within(await screen.findByRole('list', { name: 'December 2026' })).getAllByRole('link')
    expect(rows.map((r) => r.getAttribute('href'))).toEqual(['#/history/b', '#/history/a'])
    expect(rows[0]).toHaveTextContent('Workout b')
    expect(rows[0]).toHaveTextContent(dateLabel(START + 7 * DAY))
    expect(rows[0]).toHaveTextContent('1 h 5 min')
    expect(rows[0]).toHaveTextContent('2 sets')
    expect(rows[1]).toHaveTextContent('1 set')
  })

  it('shows only the date for a workout without a finish time', async () => {
    await put('a', 0, [['squat', [set(100, 5)]]])
    await db.workouts.update('a', { finishedAt: undefined })
    const user = await open('/history')

    const link = await screen.findByRole('link', { name: /workout a/i })
    expect(link.textContent).toBe(`Workout a${dateLabel(START)}1 set`)

    await user.click(link)
    expect(await screen.findByText('100 lb × 5')).toBeVisible()
    // The date alone: such a workout has no known start time either.
    expect(screen.getByText((text) => text.startsWith(dateLabel(START)))).toHaveTextContent(/^\w+, \w+ \d+, \d+$/)
  })

  it.each([
    [6 * 60, true],
    [6 * 60 + 1, false],
  ])('shows a duration of %d minutes: %s', async (minutes, shown) => {
    await put('a', 0, [['squat', [set(100, 5)]]])
    await db.workouts.update('a', { finishedAt: START + minutes * 60_000 })
    const user = await open('/history')
    const link = await screen.findByRole('link', { name: /workout a/i })
    expect(link.textContent).toBe(`Workout a${dateLabel(START)}${shown ? '6 h · ' : ''}1 set`)

    await user.click(link)
    const when = await screen.findByText((text) => text.startsWith(dateLabel(START)))
    expect(when.textContent).toBe(`${dateLabel(START)}, ${timeLabel(START)}${shown ? ' · 6 h' : ''}`)
  })

  it('says what will appear when there is nothing yet, without an empty calendar or chart', async () => {
    await put('now', 0, [['squat', [set(100, 5)]]], 'active')
    await open('/history')
    expect(await screen.findByText(/no finished workouts yet/i)).toBeVisible()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
  })

  it('groups the workouts by month, newest first', async () => {
    await put('a', -40, [['squat', [set(100, 5)]]])
    await put('b', -1, [['squat', [set(100, 5)]]])
    await put('c', 0, [['squat', [set(100, 5)]]])
    await put('d', 31, [['squat', [set(100, 5)]]])
    await open('/history')
    await screen.findByRole('link', { name: /^workout a/i })
    const months = screen.getAllByRole('list').map((list) => [
      list.getAttribute('aria-labelledby') && document.getElementById(list.getAttribute('aria-labelledby')!)!.textContent,
      within(list).getAllByRole('link').map((r) => r.getAttribute('href')),
    ])
    expect(months).toEqual([
      ['January 2027', ['#/history/d']],
      ['December 2026', ['#/history/c']],
      ['November 2026', ['#/history/b']],
      ['October 2026', ['#/history/a']],
    ])
  })

  it('shows new bests, which follow changes to earlier workouts', async () => {
    // Saved in another order than done.
    await put('c', 9, [['bench-press', [set(150, 5)]], ['squat', [set(205, 5)]]])
    await put('b', 7, [['bench-press', [set(145, 5), set(145, 6)]], ['squat', [set(200, 5)]]])
    await put('a', 0, [['bench-press', [set(135, 8)]]])
    await open('/history')
    const row = (id: string) => screen.findByRole('link', { name: new RegExp(`^workout ${id}`, 'i') })
    expect(await row('c')).toHaveTextContent('2 sets · 2 new bests')
    expect((await row('b')).textContent).toMatch(/ · 3 sets · 1 new best$/)
    expect(await row('a')).not.toHaveTextContent('new best')

    await act(() => db.workouts.update('a', { 'exercises.0.sets.0.weight': 148 } as never))
    await waitFor(async () => expect(await row('b')).not.toHaveTextContent('new best'))
    expect(await row('c')).toHaveTextContent('2 new bests')

    await act(() => db.workouts.delete('b'))
    await waitFor(async () => expect(await row('c')).toHaveTextContent('1 new best'))
  })

  it('shows the first rows of a long list at once and the rest after', async () => {
    for (let i = 0; i < 45; i++) await put(`w${i}`, -i, [['squat', [set(100, 5)]]])
    const counts = new Set<number>()
    const observer = new MutationObserver(() => counts.add(document.querySelectorAll('.history-months li').length))
    observer.observe(document.body, { childList: true, subtree: true })
    await open('/history')
    await screen.findByRole('link', { name: /^workout w44/i })
    observer.disconnect()
    expect([...counts].filter(Boolean)).toEqual([20, 45])
  })

  describe('coming back', () => {
    const title = async () => (await screen.findByRole('region', { name: /^\w+ \d{4}$/ })).getAttribute('aria-labelledby')
    const month = async () => document.getElementById((await title())!)!.textContent

    async function leaveFromNovember() {
      vi.useFakeTimers({ toFake: ['Date'], now: START + 9 * DAY })
      await put('a', -40, [['squat', [set(100, 5)]]])
      await put('b', -10, [['squat', [set(100, 5)]]])
      await put('c', 0, [['squat', [set(100, 5)]]])
      const user = await open('/history')
      await user.click(await screen.findByRole('button', { name: 'Previous month' }))
      expect(await month()).toBe('November 2026')
      await user.click(screen.getByRole('link', { name: /^Saturday, November 21, 1 workout/ }))
      await screen.findByRole('heading', { level: 1, name: 'Workout b' })
      return user
    }
    afterEach(() => vi.useRealTimers())

    it('from a workout shows the month that was open, also by way of an exercise', async () => {
      const user = await leaveFromNovember()
      await user.click(screen.getByRole('link', { name: 'Squat' }))
      await screen.findByRole('heading', { level: 1, name: 'Squat' })
      await user.click(await screen.findByRole('link', { name: /Nov 21/ }))
      await user.click(await screen.findByRole('link', { name: 'All workouts' }))
      expect(await month()).toBe('November 2026')
    })

    it('after deleting the workout shows the month that was open', async () => {
      const user = await leaveFromNovember()
      await user.click(await screen.findByRole('button', { name: 'Delete workout' }))
      await user.click(await answerable('Yes, delete'))
      expect(await month()).toBe('November 2026')
      expect(screen.getByText('No workouts')).toBeVisible()
      expect(screen.queryByRole('link', { name: /workout b/i })).not.toBeInTheDocument()
    })

    it('shows the list of the day that was open, until the day has one workout left', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: START + 9 * DAY })
      await put('a', 0, [['squat', [set(100, 5)]]])
      await put('b', 1 / 24, [['squat', [set(100, 5)]]])
      const user = await open('/history')
      await user.click(await screen.findByRole('button', { name: 'Tuesday, December 1, 2 workouts' }))
      const day = () => screen.findByRole('list', { name: 'Tuesday, December 1' })
      await user.click(within(await day()).getByRole('link', { name: /^Workout b/ }))
      await user.click(await screen.findByRole('link', { name: 'All workouts' }))
      expect(within(await day()).getAllByRole('link')).toHaveLength(2)

      await user.click(within(await day()).getByRole('link', { name: /^Workout b/ }))
      await user.click(await screen.findByRole('button', { name: 'Delete workout' }))
      await user.click(await answerable('Yes, delete'))
      expect(await screen.findByRole('link', { name: 'Tuesday, December 1, 1 workout' })).toBeVisible()
      expect(screen.queryByRole('list', { name: 'Tuesday, December 1' })).not.toBeInTheDocument()
    })

    it('by the tab bar shows the current month', async () => {
      const user = await leaveFromNovember()
      await user.click(screen.getByRole('link', { name: 'History' }))
      expect(await month()).toBe('December 2026')
    })

    it('from a workout opened elsewhere shows the current month', async () => {
      const user = await leaveFromNovember()
      await user.click(screen.getByRole('link', { name: 'Workout' }))
      await screen.findByRole('heading', { level: 1, name: 'Workout' })
      window.location.hash = '/history/c'
      await user.click(await screen.findByRole('link', { name: 'All workouts' }))
      expect(await month()).toBe('December 2026')
    })
  })

  it('keeps showing workouts whose exercises are missing', async () => {
    await put('a', 0, [['gone', [set(100, 5)]]])
    await put('b', 1, [['gone', [set(110, 5)]]])
    await open('/history')
    expect(await screen.findByRole('link', { name: /^workout b/i })).not.toHaveTextContent('new best')
  })

  it('shows a workout straight after it is finished', async () => {
    await put('now', 0, [['squat', [set(100, 5)]]], 'active')
    const user = await open('/workout/active')
    await user.click(await screen.findByRole('button', { name: 'Finish' }))
    expect(await screen.findByRole('heading', { level: 1, name: /^Workout complete workout now$/i })).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'History' }))
    expect(await screen.findByRole('link', { name: /workout now/i })).toBeVisible()
  })
})

describe('workout summary', () => {
  const metric = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement!

  it('shows the totals, the new bests and each exercise against the last time', async () => {
    await put('a', 0, [['bench-press', [set(100, 10), set(100, 10)]], ['squat', [set(200, 5)]]])
    await db.workouts.update('a', { name: 'Push' })
    await put('b', 7, [['bench-press', [set(105, 10), set(105, 10)]], ['squat', [set(200, 5)]]])
    await db.workouts.update('b', { name: 'Push' })
    await open('/history/b/summary')
    await screen.findByRole('heading', { level: 1, name: 'Workout complete Push' })
    expect(metric('Sets')).toHaveTextContent('3Same')
    expect(metric('Volume (lb)')).toHaveTextContent('3,100+100')
    const bests = within(screen.getByRole('region', { name: '1 new best' }))
    expect(bests.getByRole('listitem')).toHaveTextContent('Bench press105 lb × 10')
    const all = within(screen.getByRole('region', { name: 'Each exercise against last time' })).getAllByRole('listitem')
    expect(all.map((li) => li.lastElementChild!.textContent)).toEqual(['+5 lb', 'Same'])
  })

  it('opens from the workout, and says so when the workout is gone', async () => {
    await put('a', 0, [['squat', [set(200, 5)]]])
    const user = await open('/history/a')
    await user.click(await screen.findByRole('link', { name: 'See summary' }))
    expect(await screen.findByText('First time')).toBeVisible()
    await db.workouts.delete('a')
    expect(await screen.findByText('Workout not found.')).toBeVisible()
  })
})

describe('workout detail', () => {
  it('lists each exercise and its sets in the current unit, linking to the exercise', async () => {
    await put('a', 0, [
      ['bench-press', [set(145, 6), set(60, 8, 'kg')]],
      ['pull-up', [set(0, 9)]],
    ])
    await saveSettings({ unit: 'kg' })
    await open('/history/a')

    expect(await screen.findByRole('heading', { level: 1, name: 'Workout a' })).toBeVisible()
    expect(screen.getByText('66 kg × 6')).toBeVisible()
    expect(screen.getByText('60 kg × 8')).toBeVisible()
    expect(screen.getByText('9 reps')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Bench press' })).toHaveAttribute('href', '#/exercise/bench-press')
  })

  it('shows each note with its own sets', async () => {
    await put('a', 0, [
      ['bench-press', [set(135, 8)], 'wide grip'],
      ['bench-press', [set(115, 8)], 'close grip'],
    ])
    await open('/history/a')

    const first = await screen.findByRole('region', { name: 'Bench press' })
    expect(first).toHaveTextContent('wide grip')
    expect(first).toHaveTextContent('135 lb × 8')
    const second = screen.getByRole('region', { name: 'Bench press (2)' })
    expect(second).toHaveTextContent('close grip')
    expect(second).not.toHaveTextContent('wide grip')
  })

  it('asks before deleting, then removes the workout and updates the personal best', async () => {
    await putBench()
    const user = await open('/history/b')

    await user.click(await screen.findByRole('button', { name: 'Delete workout' }))
    await user.click(await answerable('Keep workout'))
    expect(await db.workouts.get('b')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Delete workout' }))
    await user.click(await answerable('Yes, delete'))
    expect(await screen.findByRole('link', { name: /workout a/i })).toBeVisible()
    expect(screen.queryByRole('link', { name: /workout b/i })).not.toBeInTheDocument()
    expect(await db.workouts.get('b')).toBeUndefined()

    window.location.hash = '/exercise/bench-press'
    expect(await within(await best()).findByText('135 lb × 8')).toBeVisible()
  })

  it('says when the delete failed and keeps the workout on screen', async () => {
    await putBench()
    const user = await open('/history/b')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db.workouts, 'delete').mockRejectedValueOnce(new Error('full'))

    await user.click(await screen.findByRole('button', { name: 'Delete workout' }))
    await user.click(await answerable('Yes, delete'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be saved/i)
    expect(screen.getByRole('heading', { level: 1, name: 'Workout b' })).toBeVisible()
  })

  it.each(['nothing', 'now'])('says an unknown or unfinished workout (%s) was not found', async (id) => {
    await put('now', 0, [['squat', [set(100, 5)]]], 'active')
    await open(`/history/${id}`)
    expect(await screen.findByText('Workout not found.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to history' })).toHaveAttribute('href', '#/history')
  })
})

describe('exercise detail', () => {
  it('opens from the exercises tab and shows the best, its date, a chart and recent sessions', async () => {
    await putBench()
    const user = await open('/exercises')
    await user.click(await screen.findByRole('link', { name: 'Bench press' }))

    const card = await best()
    expect(within(card).getByText('145 lb × 6')).toBeVisible()
    expect(card).toHaveTextContent(dateLabel(START + 7 * DAY))
    expect(chart()).toHaveAccessibleName(/2 workouts.*135 lb.*145 lb/i)
    const rows = within(screen.getByRole('list')).getAllByRole('link')
    expect(rows.map((r) => r.getAttribute('href'))).toEqual(['#/history/b', '#/history/a'])
    expect(rows.map((r) => r.textContent)).toEqual([
      `${dateLabel(START + 7 * DAY)}145 lb × 5, 6`,
      `${dateLabel(START)}135 lb × 8`,
    ])
  })

  const sessionRows = async () => within(await screen.findByRole('list')).getAllByRole('link')

  it('puts the unit after each weight, and reps alone for a session without weight', async () => {
    await put('a', 0, [['dip', [set(0, 9), set(0, 7)]]])
    await put('b', 1, [['dip', [set(135, 8), set(145, 5)]]])
    await put('c', 2, [['dip', [set(25, 5), set(25, 6)]]])
    await open('/exercise/dip')

    expect((await sessionRows()).map((r) => r.textContent)).toEqual([
      `${dateLabel(START + 2 * DAY)}25 lb × 5, 6`,
      `${dateLabel(START + DAY)}135 lb × 8, 145 lb × 5`,
      `${dateLabel(START)}9, 7 reps`,
    ])
  })

  it('shows the distinct notes of a session', async () => {
    await put('a', 0, [
      ['dip', [set(25, 5)], 'assisted'],
      ['dip', [set(25, 6)], 'on rings'],
      ['dip', [set(25, 7)], 'assisted'],
      ['dip', [{ ...set(25, 8), done: false }], 'not done'],
    ])
    await open('/exercise/dip')

    expect((await sessionRows()).map((r) => r.textContent)).toEqual([
      `${dateLabel(START)}25 lb × 5, 6, 7assisted, on rings`,
    ])
  })

  it('shows recent sessions in kg', async () => {
    await putBench()
    await saveSettings({ unit: 'kg' })
    await open('/exercise/bench-press')

    expect((await sessionRows()).map((r) => r.textContent)).toEqual([
      `${dateLabel(START + 7 * DAY)}66 kg × 5, 6`,
      `${dateLabel(START)}61 kg × 8`,
    ])
  })

  it('uses reps for pull-ups at zero weight', async () => {
    await put('a', 0, [['pull-up', [set(0, 9), set(0, 7)]]])
    await open('/exercise/pull-up')
    expect(within(await best()).getByText('9 reps')).toBeVisible()
    expect(chart()).toHaveAccessibleName(/reps.*9 reps/i)
  })

  it('converts the best to kg', async () => {
    await putBench()
    await saveSettings({ unit: 'kg' })
    await open('/exercise/bench-press')
    expect(within(await best()).getByText('66 kg × 6')).toBeVisible()
  })

  it('lists a session without reps, which has no best', async () => {
    await put('a', 0, [['bench-press', [set(135, 0)]]])
    await open('/exercise/bench-press')
    expect(await screen.findByRole('heading', { name: 'Recent sessions' })).toBeVisible()
    expect(screen.queryByText('Personal best')).not.toBeInTheDocument()
    expect(screen.queryByText('No workouts yet.')).not.toBeInTheDocument()
  })

  it('says there are no workouts yet, without a chart', async () => {
    await open('/exercise/bench-press')
    expect(await screen.findByText('No workouts yet.')).toBeVisible()
    expect(chart()).not.toBeInTheDocument()
  })

  it('says an unknown exercise was not found', async () => {
    await open('/exercise/nothing')
    expect(await screen.findByText('Exercise not found.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to exercises' })).toHaveAttribute('href', '#/exercises')
  })
})

describe('timed exercises', () => {
  const hold = (seconds: number): SetEntry => ({ ...set(0, 0), seconds })

  it('show durations in the workout, the best, the chart and recent sessions', async () => {
    await put('a', 0, [['plank', [hold(60), hold(60), hold(45)]]])
    await put('b', 7, [['plank', [hold(90), hold(47)]]])
    const user = await open('/history/a')
    const items = within(await screen.findByRole('region', { name: 'Plank' })).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual(['1:00', '1:00', '0:45'])

    await user.click(screen.getByRole('link', { name: 'Plank' }))
    const card = await best()
    expect(within(card).getByText('1:30')).toBeVisible()
    expect(card).toHaveTextContent(dateLabel(START + 7 * DAY))
    expect(screen.getByRole('heading', { name: 'Longest time' })).toBeVisible()
    expect(chart()).toHaveAccessibleName(/longest time.*first 1:00, latest 1:30/i)
    const rows = within(screen.getByRole('list')).getAllByRole('link')
    expect(rows.map((r) => r.textContent)).toEqual([
      `${dateLabel(START + 7 * DAY)}1:30, 0:47`,
      `${dateLabel(START)}1:00, 1:00, 0:45`,
    ])
  })

  it('still show when the exercise is missing', async () => {
    await put('a', 0, [
      ['gone', [hold(60)]],
      ['gone too', [set(135, 8)]],
    ])
    await open('/history/a')
    expect(await screen.findAllByRole('region', { name: 'Unknown exercise' })).toHaveLength(2)
    expect(screen.getByText('1:00')).toBeVisible()
    expect(screen.getByText('135 lb × 8')).toBeVisible()
  })
})

describe('ProgressChart', () => {
  const points = (values: number[], gaps = values.map((_, i) => i)) =>
    values.map((value, i) => ({ date: START + gaps[i] * DAY, value }))
  const draw = (data: { date: number; value: number }[]) =>
    render(<ProgressChart points={data} measure="weight" unit="lb" />).container
  const linePoints = (container: HTMLElement) =>
    container.querySelector('polyline')?.getAttribute('points')?.split(' ').map((p) => p.split(',').map(Number)) ?? []

  it.each([1, 2, 100])('draws %i points and labels the latest', (count) => {
    const container = draw(points(Array.from({ length: count }, (_, i) => 100 + i)))
    expect(screen.getByText(`${99 + count} lb`)).toBeVisible()
    expect(linePoints(container).flat().every(Number.isFinite)).toBe(true)
    expect(container.innerHTML).not.toContain('NaN')
    // Every point has a dot while they are few; after that only the latest.
    expect(container.querySelectorAll('circle')).toHaveLength(count <= 16 ? count : 1)
  })

  it('places points by date, not evenly', () => {
    const xs = linePoints(draw(points([1, 2, 3], [0, 1, 10]))).map(([x]) => x)
    expect(xs).toEqual([0, 10, 100])
  })

  it.each([
    [[47, 95], ['0:40', '1:00', '1:20', '1:40']],
    [[60, 90], ['1:00', '1:10', '1:20', '1:30']],
    [[60, 150], ['1:00', '1:30', '2:00', '2:30']],
    [[5, 3600], ['0:00', '20:00', '40:00', '60:00']],
    [[60, 60], ['0:45', '1:00', '1:15']],
    [[47, 47], ['0:45', '1:00']],
    [[5, 5], ['0:00', '0:15']],
  ])('labels times of %j seconds at round steps', (values, labels) => {
    const { container } = render(<ProgressChart points={points(values)} measure="time" unit="lb" />)
    expect([...container.querySelectorAll('.chart-tick')].map((t) => t.textContent)).toEqual(labels)
    const ys = linePoints(container).map(([, y]) => y)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...ys)).toBeLessThanOrEqual(100)
  })

  it('keeps equal values level and inside the plot', () => {
    const ys = linePoints(draw(points([135, 135, 135]))).map(([, y]) => y)
    expect(new Set(ys).size).toBe(1)
    expect(ys[0]).toBeGreaterThan(0)
    expect(ys[0]).toBeLessThan(100)
  })
})
