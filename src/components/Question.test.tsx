import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Question from './Question'

const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

describe.each(['Yes', 'No'])('the answer %s', (answer) => {
  const place = { clientX: 200, clientY: 300 }

  function setUp() {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const reached = vi.fn()
    render(
      <>
        <Question text="Sure?" confirm="Yes" cancel="No" onConfirm={onConfirm} onCancel={onCancel} />
        <button onClick={reached}>Under</button>
      </>,
    )
    return {
      button: screen.getByRole('button', { name: answer }),
      under: screen.getByRole('button', { name: 'Under' }),
      reached,
      given: answer === 'Yes' ? onConfirm : onCancel,
      other: answer === 'Yes' ? onCancel : onConfirm,
    }
  }

  it('does nothing until the double tap that may have opened the question is over', async () => {
    const { button, given, other } = setUp()
    fireEvent.click(button, place)
    await wait(250)
    fireEvent.click(button, place)
    expect(given).not.toHaveBeenCalled()

    await wait(300)
    fireEvent.click(button, place)
    expect(given).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
  })

  it('works from the keyboard and a screen reader, whose clicks have no place', async () => {
    const { button, given, other } = setUp()
    await wait(550)
    button.focus()
    await userEvent.keyboard('{Enter}')
    expect(given).toHaveBeenCalledTimes(1)
    // Such a click starts no wait for the next one.
    fireEvent.click(button)
    expect(given).toHaveBeenCalledTimes(2)
    expect(other).not.toHaveBeenCalled()
  })

  it('takes a double tap as one, which does not reach what comes under it', async () => {
    const { button, under, reached, given } = setUp()
    await wait(550)
    fireEvent.click(button, place)
    fireEvent.click(button, place)
    fireEvent.click(under, place)
    expect(given).toHaveBeenCalledTimes(1)
    expect(reached).not.toHaveBeenCalled()

    await wait(550)
    fireEvent.click(under, place)
    expect(reached).toHaveBeenCalledTimes(1)
  })
})
