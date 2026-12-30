import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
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
