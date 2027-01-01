import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Question from './Question'

const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

it.each(['Yes', 'No'])('takes %s only once the double tap that may have opened it is over', async (answer) => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(<Question text="Sure?" confirm="Yes" cancel="No" onConfirm={onConfirm} onCancel={onCancel} />)
  const button = screen.getByRole('button', { name: answer })
  fireEvent.click(button)
  await wait(250)
  fireEvent.click(button)
  expect(onConfirm).not.toHaveBeenCalled()
  expect(onCancel).not.toHaveBeenCalled()

  await wait(300)
  // As the keyboard and screen readers do, without a place.
  button.focus()
  await userEvent.keyboard('{Enter}')
  const given = answer === 'Yes' ? onConfirm : onCancel
  expect(given).toHaveBeenCalledTimes(1)
  // Such a click starts no wait for the next one.
  fireEvent.click(button)
  expect(given).toHaveBeenCalledTimes(2)
  expect(answer === 'Yes' ? onCancel : onConfirm).not.toHaveBeenCalled()
})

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
    await wait(600)
    fireEvent.click(screen.getByRole('button', { name: answer }), place)
    fireEvent.click(under, place)
    expect(reached).not.toHaveBeenCalled()
    await wait(600)
    fireEvent.click(under, place)
    expect(reached).toHaveBeenCalledTimes(1)
  })

  it.each(['Yes', 'No'])('gives %s once', async (answer) => {
    const given = vi.fn()
    render(<Question text="Sure?" confirm="Yes" cancel="No" onConfirm={given} onCancel={given} />)
    await wait(600)
    fireEvent.click(screen.getByRole('button', { name: answer }), place)
    fireEvent.click(screen.getByRole('button', { name: answer }), place)
    expect(given).toHaveBeenCalledTimes(1)
  })

  it('does not reach it either when saving takes long, also after a failure', async () => {
    let fail = (_: Error) => {}
    const { reached, under } = setUp(() => new Promise((_, reject) => (fail = reject)))
    await wait(600)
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
