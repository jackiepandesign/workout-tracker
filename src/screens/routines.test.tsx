import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { db } from '../data/db'
import { ensureSeeded, saveRoutine, startWorkout } from '../data/store'
import { navigate } from '../router'
import { answerable } from '../test/answerable'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeded()
})

async function open(path: string) {
  window.location.hash = path
  const user = userEvent.setup()
  render(<App />)
  return user
}

const button = (name: string | RegExp) => screen.findByRole('button', { name })
const pushDay = { id: 'push', name: 'Push day', items: [{ exerciseId: 'bench-press', targetSets: 3 }] }

async function addToRoutine(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await button('Add exercise'))
  const picker = screen.getByRole('dialog', { name: 'Add exercise' })
  await user.click(await within(picker).findByRole('button', { name }))
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('exercises screen', () => {
  it('searches by name', async () => {
    const user = await open('/exercises')
    expect(await screen.findByText('Deadlift')).toBeVisible()

    await user.type(screen.getByRole('searchbox', { name: 'Search exercises' }), 'bench')

    expect(screen.getByText('Bench press')).toBeVisible()
    expect(screen.queryByText('Deadlift')).not.toBeInTheDocument()
  })

  it('groups by muscle', async () => {
    await open('/exercises')
    const back = await screen.findByRole('region', { name: 'Back' })
    expect(within(back).getByText('Deadlift')).toBeVisible()
    expect(within(back).queryByText('Bench press')).not.toBeInTheDocument()
  })

  it('creates an exercise from a search with no match and shows it at once', async () => {
    const user = await open('/exercises')
    await user.type(await screen.findByRole('searchbox'), 'Zercher squat')
    expect(await screen.findByText(/No exercises match/)).toBeVisible()

    await user.click(await button('New exercise'))
    expect(screen.getByRole('textbox', { name: 'Exercise name' })).toHaveValue('Zercher squat')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Muscle group' }), 'Legs')
    await user.click(await button('Add exercise'))

    const legs = await screen.findByRole('region', { name: 'Legs' })
    expect(await within(legs).findByText('Zercher squat')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Exercise name' })).not.toBeInTheDocument()
  })

  it('creates a timed exercise only when Timed is chosen', async () => {
    const user = await open('/exercises')
    for (const name of ['Wall sit', 'Sled push']) {
      await user.clear(await screen.findByRole('searchbox'))
      await user.click(await button('New exercise'))
      await user.type(screen.getByRole('textbox', { name: 'Exercise name' }), name)
      const timed = screen.getByRole('checkbox', { name: 'Timed' })
      expect(timed).not.toBeChecked()
      if (name === 'Wall sit') await user.click(timed)
      await user.click(await button('Add exercise'))
      expect(await screen.findByRole('link', { name })).toBeVisible()
    }
    const custom = await db.exercises.filter((e) => e.custom).toArray()
    expect(Object.fromEntries(custom.map((e) => [e.name, e.timed]))).toEqual({ 'Wall sit': true, 'Sled push': undefined })
  })

  it.each([
    ['   ', 'Enter a name for the exercise.'],
    ['bench PRESS', '"Bench press" already exists.'],
  ])('shows why %j cannot be added', async (name, message) => {
    const user = await open('/exercises')
    await user.click(await button('New exercise'))
    await user.type(screen.getByRole('textbox', { name: 'Exercise name' }), name)
    await user.click(await button('Add exercise'))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(await db.exercises.filter((e) => e.custom).count()).toBe(0)
  })
})

describe('routines', () => {
  it('creates a routine, lists it and starts it', async () => {
    const user = await open('/workout')
    await user.click(await screen.findByRole('link', { name: 'New routine' }))
    await user.type(await screen.findByRole('textbox', { name: 'Routine name' }), 'Push day')
    await addToRoutine(user, 'Bench press')
    await user.click(await button('More sets for Bench press'))
    await user.click(await button('Save routine'))

    expect(await screen.findByRole('heading', { name: 'Next up: Push day' })).toBeVisible()
    expect(screen.getByText('Bench press').closest('li')).toHaveTextContent('4 sets')

    await user.click(await button('Start Push day'))

    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout/active'))
    const [workout] = await db.workouts.where('status').equals('active').toArray()
    expect(workout.name).toBe('Push day')
    expect(workout.exercises[0].sets).toHaveLength(4)
  })

  it('starts an empty workout', async () => {
    const user = await open('/workout')
    await user.click(await button('Start empty workout'))

    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout/active'))
    expect(await db.workouts.where('status').equals('active').count()).toBe(1)
  })

  it('offers only resume, not start, while a workout is active', async () => {
    await saveRoutine(pushDay)
    await startWorkout()
    await open('/workout')

    expect(await screen.findByRole('link', { name: 'Resume workout' })).toHaveAttribute('href', '#/workout/active')
    expect(await screen.findByRole('heading', { name: 'Push day' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Start/ })).not.toBeInTheDocument()
  })

  it('saves nothing without a name or exercises', async () => {
    const user = await open('/routine/new')
    await user.click(await button('Save routine'))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name for the routine.')

    await user.type(screen.getByRole('textbox', { name: 'Routine name' }), '  Push day ')
    await user.click(await button('Save routine'))
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one exercise.')

    await user.clear(screen.getByRole('textbox', { name: 'Routine name' }))
    await addToRoutine(user, 'Bench press')
    await user.click(await button('Save routine'))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name for the routine.')
    expect(await db.routines.count()).toBe(0)
  })

  it('keeps target sets between 1 and 10', async () => {
    const user = await open('/routine/new')
    await addToRoutine(user, 'Bench press')
    expect(screen.getByText('3 sets')).toBeVisible()

    const fewer = await button('Fewer sets for Bench press')
    await user.click(fewer)
    await user.click(fewer)
    expect(screen.getByText('1 set')).toBeVisible()
    expect(fewer).toBeDisabled()

    const more = await button('More sets for Bench press')
    for (let i = 0; i < 9; i++) await user.click(more)
    expect(screen.getByText('10 sets')).toBeVisible()
    expect(more).toBeDisabled()
  })

  it('reorders and removes items, and gives a repeated exercise its own labels', async () => {
    await saveRoutine({
      id: 'push',
      name: 'Push day',
      items: [
        { exerciseId: 'bench-press', targetSets: 4 },
        { exerciseId: 'dip', targetSets: 2 },
        { exerciseId: 'bench-press', targetSets: 1 },
      ],
    })
    const user = await open('/routine/push')

    expect(await button('Move Bench press up')).toBeDisabled()
    expect(await button('Move Bench press (2) down')).toBeDisabled()
    await user.click(await button('Move Dip up'))
    await user.click(await button('Remove Bench press (2)'))
    await user.click(await button('Save routine'))

    await vi.waitFor(async () =>
      expect((await db.routines.get('push'))!.items).toEqual([
        { exerciseId: 'dip', targetSets: 2 },
        { exerciseId: 'bench-press', targetSets: 4 },
      ]),
    )
    expect(await db.routines.count()).toBe(1)
  })

  it('moves an item down', async () => {
    await saveRoutine({ ...pushDay, items: [...pushDay.items, { exerciseId: 'dip', targetSets: 3 }] })
    const user = await open('/routine/push')
    await user.click(await button('Move Bench press down'))
    await user.click(await button('Save routine'))

    await vi.waitFor(async () =>
      expect((await db.routines.get('push'))!.items.map((i) => i.exerciseId)).toEqual(['dip', 'bench-press']),
    )
  })

  it('adds, edits and clears a note without leaving the field first', async () => {
    await saveRoutine(pushDay)
    for (const [text, item] of [
      ['  wide grip ', { ...pushDay.items[0], note: 'wide grip' }],
      ['close grip', { ...pushDay.items[0], note: 'close grip' }],
      [' ', pushDay.items[0]],
    ] as const) {
      const user = await open('/routine/push')
      const save = await button('Save routine')
      await screen.findByRole('region', { name: 'Bench press' })
      const add = screen.queryByRole('button', { name: 'Add note to Bench press' })
      if (add) await user.click(add)
      fireEvent.change(screen.getByRole('textbox', { name: 'Note for Bench press' }), { target: { value: text } })
      fireEvent.click(save)
      await vi.waitFor(async () => expect((await db.routines.get('push'))!.items).toStrictEqual([item]))
      cleanup()
    }
  })

  it('keeps a note with its exercise when it moves', async () => {
    await saveRoutine({ ...pushDay, items: [{ ...pushDay.items[0], note: 'wide grip' }, { exerciseId: 'dip', targetSets: 3 }] })
    const user = await open('/routine/push')
    await user.click(await button('Move Bench press down'))
    await user.click(await button('Save routine'))
    await vi.waitFor(async () =>
      expect((await db.routines.get('push'))!.items.map((i) => i.note)).toEqual([undefined, 'wide grip']),
    )
  })

  it('closes the picker without adding anything', async () => {
    const user = await open('/routine/new')
    await user.click(await button('Add exercise'))
    await user.click(await button('Close'))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()
  })

  it('adds a newly created exercise straight to the routine', async () => {
    const user = await open('/routine/new')
    await user.click(await button('Add exercise'))
    const picker = screen.getByRole('dialog', { name: 'Add exercise' })
    await user.type(within(picker).getByRole('searchbox'), 'Zercher squat')
    await user.click(within(picker).getByRole('button', { name: 'New exercise' }))
    await user.click(within(picker).getByRole('button', { name: 'Add exercise' }))

    expect(await button('Remove Zercher squat')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('deletes a routine only after confirmation', async () => {
    await saveRoutine(pushDay)
    const user = await open('/routine/push')

    await user.click(await button('Delete routine'))
    await user.click(await answerable('Keep routine'))
    expect(await db.routines.count()).toBe(1)

    await user.click(await button('Delete routine'))
    await user.click(await answerable('Yes, delete'))

    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout'))
    expect(await db.routines.count()).toBe(0)
  })

  it('says when a routine does not exist', async () => {
    await open('/routine/gone')
    expect(await screen.findByText('Routine not found.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to workouts' })).toHaveAttribute('href', '#/workout')
  })

  it.each([
    ['routine', () => vi.spyOn(db.routines, 'get')],
    ['exercises', () => vi.spyOn(db.exercises, 'toArray')],
  ])('says when the %s could not be read, with a way back and another try', async (_, spy) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await saveRoutine(pushDay)
    const read = spy().mockRejectedValue(new Error('gone'))
    const user = await open('/routine/push')
    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be loaded.')
    expect(screen.getByRole('link', { name: 'Back to workouts' })).toHaveAttribute('href', '#/workout')
    read.mockRestore()
    await user.click(await button('Try again'))
    expect(await screen.findByRole('textbox', { name: 'Routine name' })).toHaveValue('Push day')
    expect(await screen.findByRole('heading', { name: 'Bench press' })).toBeVisible()
  })

  it('does not carry a draft over to another routine', async () => {
    await saveRoutine(pushDay)
    const user = await open('/routine/new')
    await user.type(await screen.findByRole('textbox', { name: 'Routine name' }), 'Draft')
    await act(async () => navigate('/routine/push'))

    await vi.waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Routine name' })).toHaveValue('Push day'),
    )
  })
})

describe('rep targets', () => {
  const stored = async () => (await db.routines.get('push'))!.items
  const reps = () => screen.findByRole('textbox', { name: 'Reps for Bench press' })
  const save = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await button('Save routine'))
    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout'))
  }
  const targeted = (targetReps: number) => ({ ...pushDay, items: [{ ...pushDay.items[0], targetReps }] })

  it('are kept when the routine is saved again', async () => {
    await saveRoutine(targeted(8))
    const user = await open('/routine/push')
    await user.type(await screen.findByRole('textbox', { name: 'Routine name' }), ' 2')
    await save(user)
    expect(await stored()).toStrictEqual(targeted(8).items)
  })

  it('start as auto and give 12 on the first + or −', async () => {
    for (const way of ['Increase', 'Decrease']) {
      await saveRoutine(pushDay)
      const user = await open('/routine/push')
      await user.click(await button('Reps: auto, Bench press'))
      expect(await reps()).toHaveValue('')
      await user.click(await button(`${way} reps for Bench press`))
      expect(await reps()).toHaveValue('12')
      await user.click(await button(`${way} reps for Bench press`))
      expect(await reps()).toHaveValue(way === 'Increase' ? '13' : '11')
      await save(user)
      expect(await stored()).toStrictEqual(targeted(way === 'Increase' ? 13 : 11).items)
      cleanup()
    }
  })

  it('take the focus when opened, and say each change', async () => {
    await saveRoutine(pushDay)
    const user = await open('/routine/push')
    await user.click(await button('Reps: auto, Bench press'))
    const control = screen.getByRole('group', { name: 'Reps for Bench press' })
    // Not the field, which would bring up the phone's keyboard.
    expect(control).toHaveFocus()
    const said = within(control).getByRole('status')
    expect(said).toBeEmptyDOMElement()
    await user.click(await button('Increase reps for Bench press'))
    expect(said).toHaveTextContent('12 reps')
    await user.clear(await reps())
    await user.tab()
    expect(said).toHaveTextContent('auto')
    await user.type(await reps(), '1')
    await user.tab()
    expect(said).toHaveTextContent('1 rep')
  })

  it('do not take the focus when the routine is opened', async () => {
    await saveRoutine(targeted(8))
    await open('/routine/push')
    await reps()
    expect(document.body).toHaveFocus()
  })

  it.each([
    [1, 'Decrease'],
    [100, 'Increase'],
  ])('stop at %i', async (limit, way) => {
    await saveRoutine(targeted(limit))
    await open('/routine/push')
    expect(await button(`${way} reps for Bench press`)).toBeDisabled()
  })

  it('can be typed, and saved without leaving the field', async () => {
    await saveRoutine(pushDay)
    const user = await open('/routine/push')
    await user.click(await button('Reps: auto, Bench press'))
    await user.type(await reps(), '15')
    fireEvent.click(await button('Save routine'))
    await vi.waitFor(async () => expect(await stored()).toStrictEqual(targeted(15).items))
  })

  it.each(['0', '101', '150', '8.5', 'x', '-3'])('keep the old number when %j is typed', async (text) => {
    await saveRoutine(targeted(8))
    const user = await open('/routine/push')
    await user.clear(await reps())
    await user.tab()
    await user.click(await button('Increase reps for Bench press'))
    await user.type(await reps(), text, { initialSelectionStart: 0, initialSelectionEnd: 2 })
    await user.tab()
    expect(await reps()).toHaveValue('12')
    await save(user)
    expect(await stored()).toStrictEqual(targeted(12).items)
  })

  it('go back to auto when cleared', async () => {
    await saveRoutine(targeted(8))
    const user = await open('/routine/push')
    await user.clear(await reps())
    await user.tab()
    expect(await reps()).toHaveValue('')
    await save(user)
    expect(await stored()).toStrictEqual(pushDay.items)
  })

  it('do not save the routine on the keyboard\'s Done', async () => {
    await saveRoutine(targeted(8))
    const user = await open('/routine/push')
    await user.type(await reps(), '{Enter}')
    expect(window.location.hash).toBe('#/routine/push')
    expect(await reps()).not.toHaveFocus()
  })

  it('are not offered for timed exercises', async () => {
    await saveRoutine({ ...pushDay, items: [...pushDay.items, { exerciseId: 'plank', targetSets: 3 }] })
    await open('/routine/push')
    expect(await button('Reps: auto, Bench press')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reps: auto, Plank' })).not.toBeInTheDocument()
  })
})

describe('leaving the routine editor', () => {
  const name = () => screen.findByRole('textbox', { name: 'Routine name' })
  const question = () => screen.findByRole('group', { name: 'Discard changes?' })

  /** Opens the editor from the home screen, so that there is a screen to go back to. */
  async function edit() {
    await saveRoutine(pushDay)
    const user = await open('/workout')
    await user.click(await screen.findByRole('link', { name: 'Edit Push day' }))
    await name()
    return user
  }

  it.each(['Back', 'History'])('with changes asks first on %s', async (link) => {
    const user = await edit()
    await user.type(await name(), ' 2')
    await user.click(screen.getByRole('link', { name: link }))
    await question()
    await user.click(await answerable('Keep editing'))
    expect(await name()).toHaveValue('Push day 2')
    expect(window.location.hash).toBe('#/routine/push')

    await user.click(screen.getByRole('link', { name: link }))
    await user.click(await answerable('Discard'))
    await vi.waitFor(() => expect(window.location.hash).toBe(link === 'Back' ? '#/workout' : '#/history'))
    expect(screen.queryByRole('textbox', { name: 'Routine name' })).not.toBeInTheDocument()
    expect(await db.routines.get('push')).toEqual(pushDay)
  })

  it('with changes asks first on the browser\'s Back, every time', async () => {
    const user = await edit()
    await addToRoutine(user, 'Dip')
    for (let i = 0; i < 2; i++) {
      act(() => window.history.back())
      await question()
      await vi.waitFor(() => expect(window.location.hash).toBe('#/routine/push'))
      expect(await button('Remove Dip')).toBeVisible()
      await user.click(await answerable('Keep editing'))
    }
    act(() => window.history.back())
    await question()
    const back = vi.spyOn(window.history, 'back')
    await user.dblClick(await answerable('Discard'))
    expect(back).toHaveBeenCalledTimes(1)
    expect(await button('Start empty workout')).toBeVisible()
    expect(window.location.hash).toBe('#/workout')
  })

  it.each([
    ['nothing changed', async () => {}],
    ['a change was undone', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await button('More sets for Bench press'))
      await user.click(await button('Fewer sets for Bench press'))
    }],
  ])('leaves at once when %s', async (_, change) => {
    const user = await edit()
    await change(user)
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await button('Start empty workout')).toBeVisible()
  })

  it('asks when only a rep target was changed', async () => {
    const user = await edit()
    await user.click(await button('Reps: auto, Bench press'))
    await user.click(screen.getByRole('link', { name: 'Back' }))
    // Opening the control changes nothing.
    await user.click(await screen.findByRole('link', { name: 'Edit Push day' }))
    await user.click(await button('Reps: auto, Bench press'))
    await user.click(await button('Increase reps for Bench press'))
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await question()
    expect(window.location.hash).toBe('#/routine/push')
  })

  it('does not ask after saving', async () => {
    const user = await edit()
    await user.type(await name(), ' 2')
    await user.click(await button('Save routine'))
    expect(await screen.findByRole('heading', { name: 'Next up: Push day 2' })).toBeVisible()
  })
})

describe('a failed write', () => {
  const failOnce = (table: { [K in 'put' | 'add' | 'delete']: unknown }, method: 'put' | 'add' | 'delete') => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(table as Record<typeof method, () => Promise<void>>, method).mockRejectedValueOnce(new Error('full'))
  }

  it.each(['Start empty workout', 'Start Push day'])('is reported on %s', async (name) => {
    await saveRoutine(pushDay)
    const user = await open('/workout')
    failOnce(db.workouts, 'add')
    await user.click(await button(name))
    expect(await screen.findByRole('alert')).toHaveTextContent('The workout could not be started. Try again.')
    expect(window.location.hash).toBe('#/workout')

    await user.click(await button(name))
    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout/active'))
  })

  it('is reported on Save routine and keeps the draft', async () => {
    await saveRoutine(pushDay)
    const user = await open('/routine/push')
    await user.type(await screen.findByRole('textbox', { name: 'Routine name' }), ' 2')
    failOnce(db.routines, 'put')
    await user.click(await button('Save routine'))
    expect(await screen.findByRole('alert')).toHaveTextContent('The routine could not be saved. Try again.')
    expect(screen.getByRole('textbox', { name: 'Routine name' })).toHaveValue('Push day 2')

    await user.click(await button('Save routine'))
    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout'))
  })

  it('is reported on Delete routine', async () => {
    await saveRoutine(pushDay)
    const user = await open('/routine/push')
    failOnce(db.routines, 'delete')
    await user.click(await button('Delete routine'))
    await user.click(await answerable('Yes, delete'))
    expect(await screen.findByRole('alert')).toHaveTextContent('The routine could not be deleted. Try again.')

    await user.click(await answerable('Yes, delete'))
    await vi.waitFor(() => expect(window.location.hash).toBe('#/workout'))
    expect(await db.routines.count()).toBe(0)
  })
})
