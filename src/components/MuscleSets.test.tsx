import { render, screen, within } from '@testing-library/react'
import type { Exercise, Workout } from '../types'
import MuscleSets from './MuscleSets'

const exercise = (id: string, muscle: string): Exercise => ({ id, name: id, muscle, custom: false })
const EXERCISES = [exercise('squat', 'Legs'), exercise('row', 'Back'), exercise('grip', 'Forearms')]

// June 17, 2026 is a Wednesday; the week starts on Monday the 15th.
const TODAY = new Date(2026, 5, 17).getTime()
const workout = (day: number, hour: number, sets: Record<string, number>, status: Workout['status'] = 'finished'): Workout => ({
  id: `${day}-${hour}`,
  name: 'Workout',
  status,
  startedAt: new Date(2026, 5, day, hour).getTime(),
  exercises: Object.entries(sets).map(([exerciseId, count]) => ({
    exerciseId,
    sets: [
      ...Array.from({ length: count }, () => ({ weight: 100, unit: 'lb' as const, reps: 5, done: true })),
      { weight: 100, unit: 'lb', reps: 5, done: false },
    ],
  })),
})

const show = (workouts: Workout[]) =>
  render(<MuscleSets workouts={workouts} exercises={EXERCISES} today={TODAY} firstDay={1} />)
const rows = () =>
  within(screen.getByRole('table', { name: 'Sets per muscle' }))
    .getAllByRole<HTMLTableRowElement>('row')
    .map((row) => Array.from(row.cells, (cell) => cell.textContent))

it('shows this week so far and the whole of last week for every muscle, in a fixed order', () => {
  show([
    workout(15, 0, { row: 3 }),
    workout(17, 9, { squat: 2, gone: 4 }),
    workout(17, 12, { squat: 9 }, 'active'),
    workout(14, 23, { squat: 5 }),
    workout(8, 0, { squat: 1 }),
    workout(7, 23, { squat: 7 }),
  ])
  expect(rows()).toEqual([
    ['Muscle', 'This week so far', 'Last week'],
    ['Chest', '0', '0'],
    ['Back', '3', '0'],
    ['Shoulders', '0', '0'],
    ['Arms', '0', '0'],
    ['Legs', '2', '6'],
    ['Core', '0', '0'],
  ])
})

it('draws the bars on one scale, and none for zero', () => {
  const { container } = show([workout(15, 9, { row: 5 }), workout(9, 9, { squat: 10 })])
  const widths = Array.from(container.querySelectorAll<HTMLElement>('.muscle-bar'), (bar) => bar.style.width)
  expect(widths).toEqual(['50%', '100%'])
})

it('adds a muscle that only restored data names, once it has sets', () => {
  show([workout(9, 9, { grip: 2 })])
  expect(rows().at(-1)).toEqual(['Forearms', '0', '2'])
})
