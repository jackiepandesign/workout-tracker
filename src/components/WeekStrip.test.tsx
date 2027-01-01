import { render, screen, within } from '@testing-library/react'
import type { Workout } from '../types'
import WeekStrip from './WeekStrip'

// June 17, 2026 is a Wednesday.
const at = (day: number, hour = 0, minute = 0) => new Date(2026, 5, day, hour, minute).getTime()
const workout = (id: string, startedAt: number, name = `Workout ${id}`): Workout => ({
  id,
  name,
  status: 'finished',
  startedAt,
  exercises: [],
})

const show = (workouts: Workout[], firstDay = 1) =>
  render(<WeekStrip workouts={workouts} today={at(17)} firstDay={firstDay} />)
const days = () => screen.getAllByRole('listitem')

it.each([
  [0, ['Sunday, June 14', 'Saturday, June 20']],
  [1, ['Monday, June 15', 'Sunday, June 21']],
  [6, ['Saturday, June 13', 'Friday, June 19']],
])('shows 7 days from weekday %i', (firstDay, [first, last]) => {
  show([], firstDay)
  expect(days()).toHaveLength(7)
  expect(days()[0]).toHaveTextContent(first)
  expect(days()[6]).toHaveTextContent(last)
})

it('marks today in words', () => {
  show([])
  expect(days()[2]).toHaveTextContent('Wednesday, June 17, today')
  expect(screen.getAllByText('Today')).toHaveLength(1)
})

it('opens the workout of a day, and only of days that have one', () => {
  show([workout('a', at(15, 23, 59), 'Day 1'), workout('b', at(17, 0, 1), 'Day 2')])
  expect(screen.getByRole('heading', { name: '2 workouts this week' })).toBeVisible()
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(within(days()[0]).getByRole('link', { name: 'Monday, June 15: Day 1' })).toHaveAttribute('href', '#/history/a')
  expect(screen.getByRole('link', { name: 'Wednesday, June 17, today: Day 2' })).toHaveAttribute('href', '#/history/b')
})

it('opens the latest of two workouts on a day', () => {
  show([workout('late', at(16, 18), 'Day 2'), workout('early', at(16, 7), 'Day 1')])
  expect(screen.getByRole('link', { name: 'Tuesday, June 16: 2 workouts, latest Day 2' })).toHaveAttribute('href', '#/history/late')
  expect(screen.getByRole('heading', { name: '2 workouts this week' })).toBeVisible()
})

it('counts only this week', () => {
  show([workout('before', at(14, 23, 59)), workout('first', at(15)), workout('after', at(22))])
  expect(screen.getByRole('heading', { name: '1 workout this week' })).toBeVisible()
})

it('says when there are none', () => {
  show([workout('before', at(14))])
  expect(screen.getByRole('heading', { name: 'No workouts yet this week' })).toBeVisible()
})

it.each([
  ['forward', 2, 8, ['Sunday, March 8', 'Monday, March 9', 'Saturday, March 14']],
  ['back', 10, 1, ['Sunday, November 1', 'Monday, November 2', 'Saturday, November 7']],
])('keeps each workout on its day in the week the clocks go %s', (_, month, sunday, [first, second, last]) => {
  vi.stubEnv('TZ', 'America/New_York')
  const on = (day: number, hour: number, minute = 0) => new Date(2026, month, sunday + day, hour, minute).getTime()
  const workouts = [
    workout('before', on(-1, 23, 59)),
    workout('first', on(0, 0)),
    workout('late', on(0, 23, 59)),
    workout('second', on(1, 0)),
    workout('last', on(6, 23, 59)),
    workout('after', on(7, 0)),
  ]
  render(<WeekStrip workouts={workouts} today={on(6, 0)} firstDay={0} />)
  expect(screen.getByRole('heading', { name: '4 workouts this week' })).toBeVisible()
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual([
    `${first}: 2 workouts, latest Workout late`,
    `${second}: Workout second`,
    `${last}, today: Workout last`,
  ])
  vi.unstubAllEnvs()
})
