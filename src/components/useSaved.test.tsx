import { act, renderHook } from '@testing-library/react'
import { allSaved, useSaved } from './useSaved'

describe('allSaved', () => {
  it('is true at once when nothing is being saved', async () => {
    expect(await allSaved()).toBe(true)
  })

  it.each([true, false])('waits for a change being saved and reports %s', async (outcome) => {
    let settle = (_ok: boolean) => {}
    const { result } = renderHook(() => useSaved(1, () => new Promise<boolean>((done) => (settle = done))))
    act(() => {
      result.current[1](2)
    })
    const reported = vi.fn()
    const waiting = allSaved().then(reported)
    await act(async () => {})
    expect(reported).not.toHaveBeenCalled()

    await act(async () => settle(outcome))
    await waiting
    expect(reported).toHaveBeenCalledWith(outcome)
    // A failure counts only once, so a second tap on Reload goes through.
    expect(await allSaved()).toBe(true)
  })
})
