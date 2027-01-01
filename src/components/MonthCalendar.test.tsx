import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { timeLabel } from '../domain/labels'
import { useState } from 'react'
import type { Workout } from '../types'
import MonthCalendar, { CURRENT_MONTH } from './MonthCalendar'

const at = (month: number, day: number, hour = 12, minute = 0) => new Date(2026, month - 1, day, hour, minute).getTime()
const workout = (id: string, startedAt: number, name = `Workout ${id}`): Workout => ({
  id,
  name,
  status: 'finished',
  startedAt,
  finishedAt: startedAt + 3_600_000,
  exercises: [],
})

// June 17, 2026 is a Wednesday.
const TODAY = at(6, 17, 0)
function Calendar(props: { workouts: Workout[]; today: number; firstDay: number }) {
  const [view, setView] = useState(CURRENT_MONTH)
  return <MonthCalendar {...props} view={view} onView={setView} />
}
const calendar = (workouts: Workout[], today = TODAY, firstDay = 1) => (
  <Calendar workouts={workouts} today={today} firstDay={firstDay} />
)
const title = () => screen.getByRole('heading', { level: 2 }).textContent
const previous = () => screen.getByRole('button', { name: 'Previous month' })
const next = () => screen.getByRole('button', { name: 'Next month' })
const weeks = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.querySelector('.day-number')?.textContent ?? ''))

afterEach(() => vi.unstubAllEnvs())

it('opens on the current month and marks only the days with workouts', () => {
  render(calendar([workout('a', at(6, 1, 0, 0)), workout('b', at(6, 30, 23, 59)), workout('c', at(5, 31, 23, 59))]))
  expect(title()).toBe('June 2026')
  expect(screen.getByText('2 workouts')).toBeVisible()
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Monday, June 1, 1 workout' })).toHaveAttribute('href', '#/history/a')
  expect(screen.getByRole('link', { name: 'Tuesday, June 30, 1 workout' })).toHaveAttribute('href', '#/history/b')
  // The two that change the month.
  expect(screen.getAllByRole('button')).toHaveLength(2)
})

it.each([
  [0, ['', '1', '2', '3', '4', '5', '6'], 5],
  [1, ['1', '2', '3', '4', '5', '6', '7'], 5],
  [6, ['', '', '1', '2', '3', '4', '5'], 5],
])('lays out the weeks from weekday %i', (firstDay, first, count) => {
  render(calendar([], TODAY, firstDay))
  expect(weeks()).toHaveLength(count)
  expect(weeks()[0]).toEqual(first)
  expect(weeks().flat().filter(Boolean)).toHaveLength(30)
})

it('names today in words', () => {
  render(calendar([workout('a', at(6, 17))]))
  expect(screen.getByRole('link', { name: 'Wednesday, June 17, today, 1 workout' })).toBeVisible()
})

it('moves back to the first month with a workout and not past the current one', async () => {
  const user = userEvent.setup()
  render(calendar([workout('a', at(4, 30)), workout('b', at(6, 2))]))
  await user.click(next())
  expect(title()).toBe('June 2026')
  expect(next()).toHaveAttribute('aria-disabled', 'true')

  await user.click(previous())
  expect(title()).toBe('May 2026')
  expect(screen.getByText('No workouts')).toBeVisible()
  expect(next()).toHaveAttribute('aria-disabled', 'false')
  await user.click(previous())
  expect(title()).toBe('April 2026')
  expect(screen.getByText('1 workout')).toBeVisible()
  expect(previous()).toHaveAttribute('aria-disabled', 'true')
  await user.click(previous())
  expect(title()).toBe('April 2026')
  // Still there for the keyboard.
  expect(previous()).toHaveFocus()
})

it('stays within the months there are when workouts go', async () => {
  const user = userEvent.setup()
  const { rerender } = render(calendar([workout('a', at(4, 30)), workout('b', at(5, 2))]))
  await user.click(previous())
  await user.click(previous())
  rerender(calendar([workout('b', at(5, 2))]))
  expect(title()).toBe('May 2026')
})

it('moves on with the current month, unless an earlier one is open', async () => {
  const user = userEvent.setup()
  const workouts = [workout('a', at(4, 30))]
  const { rerender } = render(calendar(workouts, at(6, 30, 0)))
  rerender(calendar(workouts, at(7, 1, 0)))
  expect(title()).toBe('July 2026')
  await user.click(previous())
  rerender(calendar(workouts, at(8, 1, 0)))
  expect(title()).toBe('June 2026')
})

it('lists several workouts of a day in place, by name and time', async () => {
  const user = userEvent.setup()
  const dateOnly = { ...workout('late', at(6, 16, 18), 'Day 2'), finishedAt: undefined }
  render(calendar([dateOnly, workout('early', at(6, 16, 7), 'Day 1'), workout('x', at(5, 1))]))
  const day = screen.getByRole('button', { name: 'Tuesday, June 16, 2 workouts' })
  expect(day).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link')).not.toBeInTheDocument()

  await user.click(day)
  expect(day).toHaveAttribute('aria-expanded', 'true')
  const links = within(screen.getByRole('list', { name: 'Tuesday, June 16' })).getAllByRole('link')
  // Logged by date alone, the second has no known time.
  expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    [`Day 1${timeLabel(at(6, 16, 7))}`, '#/history/early'],
    ['Day 2', '#/history/late'],
  ])

  await user.click(previous())
  await user.click(next())
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

it('has every day once in a month when the clocks change', () => {
  vi.stubEnv('TZ', 'America/New_York')
  // Forward on March 8, back on November 1.
  const times = ['2026-03-08T00:30:00-05:00', '2026-03-08T23:30:00-04:00', '2026-03-09T00:10:00-04:00'].map(Date.parse)
  render(calendar(times.map((time, i) => workout(`${i}`, time)), new Date(2026, 2, 20).getTime(), 0))
  expect(weeks().flat().filter(Boolean)).toEqual(Array.from({ length: 31 }, (_, i) => `${i + 1}`))
  expect(screen.getByRole('button', { name: 'Sunday, March 8, 2 workouts' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Monday, March 9, 1 workout' })).toBeVisible()
})

it('keeps the month and the open day when the time zone changes', async () => {
  vi.stubEnv('TZ', 'America/New_York')
  const user = userEvent.setup()
  const workouts = ['2026-04-16T10:00:00-04:00', '2026-04-16T12:00:00-04:00'].map((time, i) => workout(`${i}`, Date.parse(time)))
  const { rerender } = render(calendar(workouts, at(6, 17, 0)))
  await user.click(previous())
  await user.click(previous())
  await user.click(screen.getByRole('button', { name: /^Thursday, April 16/ }))

  // To the west, where midnight in New York is still the day before.
  vi.stubEnv('TZ', 'America/Los_Angeles')
  rerender(calendar(workouts, at(6, 17, 0)))
  expect(title()).toBe('April 2026')
  // April 1, 2026 is a Wednesday.
  expect(weeks()[0]).toEqual(['', '', '1', '2', '3', '4', '5'])
  expect(screen.getByRole('list', { name: 'Thursday, April 16' })).toBeVisible()
})
