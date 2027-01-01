import { act, screen } from '@testing-library/react'
import { DOUBLE_TAP_MS } from '../components/doubleTap'

/** The answer of a question, once it takes taps: it ignores them just after it has come up. */
export async function answerable(name: string | RegExp): Promise<HTMLElement> {
  await screen.findByRole('button', { name })
  await act(() => new Promise<void>((done) => setTimeout(done, DOUBLE_TAP_MS + 50)))
  return screen.getByRole('button', { name })
}
