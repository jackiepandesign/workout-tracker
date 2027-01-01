import { act, fireEvent, render, screen } from '@testing-library/react'
import Question from './Question'

const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

describe('a double tap on an answer', () => {
  const place = { clientX: 200, clientY: 300 }

  function setUp(onConfirm: () => unknown) {
    const reached = vi.fn()
    render(
      <>
        <Question text="Sure?" confirm="Yes" cancel="No" onConfirm={onConfirm} onCancel={() => {}} />
        <button onClick={reached}>Under it</button>
      </>,
    )
    return { reached, under: screen.getByRole('button', { name: 'Under it' }) }
  }

  it.each(['Yes', 'No'])('does not reach what comes under %s', async (answer) => {
    const { reached, under } = setUp(() => {})
    fireEvent.click(screen.getByRole('button', { name: answer }), place)
    fireEvent.click(under, place)
    expect(reached).not.toHaveBeenCalled()
    await wait(600)
    fireEvent.click(under, place)
    expect(reached).toHaveBeenCalledTimes(1)
  })

  it('does not reach it either when saving takes long, also after a failure', async () => {
    let fail = (_: Error) => {}
    const { reached, under } = setUp(() => new Promise((_, reject) => (fail = reject)))
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }), place)
    await wait(600)
    fireEvent.click(under, place)
    fail(new Error('full'))
    await wait(100)
    fireEvent.click(under, place)
    expect(reached).not.toHaveBeenCalled()
    await wait(600)
    fireEvent.click(under, place)
    expect(reached).toHaveBeenCalledTimes(1)
  })
})
