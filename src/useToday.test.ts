import { act, renderHook } from '@testing-library/react'
import { useToday } from './useToday'

const midnight = (day: number) => new Date(2026, 5, day).getTime()

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 5, 17, 23, 59, 30) }))
afterEach(() => vi.useRealTimers())

it('changes at midnight, every day', () => {
  const { result } = renderHook(useToday)
  expect(result.current).toBe(midnight(17))
  act(() => vi.advanceTimersByTime(29_000))
  expect(result.current).toBe(midnight(17))
  act(() => vi.advanceTimersByTime(1000))
  expect(result.current).toBe(midnight(18))
  act(() => vi.advanceTimersByTime(24 * 3_600_000))
  expect(result.current).toBe(midnight(19))
})

it('changes on return to the app, whose timers stood still', () => {
  const { result, unmount } = renderHook(useToday)
  vi.setSystemTime(new Date(2026, 5, 20, 8))
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  expect(result.current).toBe(midnight(20))
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
