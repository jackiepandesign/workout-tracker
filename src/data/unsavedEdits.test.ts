import { db } from './db'
import { addExercise, ensureSeeded, startWorkout } from './store'
import { rememberEdit, saveCutOffEdits } from './unsavedEdits'

let workoutId: string
const exercise = async () => (await db.workouts.get(workoutId))!.exercises[0]

beforeEach(async () => {
  localStorage.clear()
  await db.delete()
  await db.open()
  await ensureSeeded()
  workoutId = await startWorkout()
  await addExercise(workoutId, 'bench-press')
})

afterEach(() => {
  vi.restoreAllMocks()
})

it('saves edits in order at the next start when the page was closed before the database had them', async () => {
  const { id, sets } = await exercise()
  const saves = [
    rememberEdit({ workoutId, id: sets[0].id, set: { weight: 145 } }),
    rememberEdit({ workoutId, id: sets[0].id, set: { weight: 150 } }),
    rememberEdit({ workoutId, id, note: 'wide grip' }),
  ]
  expect((await exercise()).sets[0].weight).toBe(0)

  await saveCutOffEdits()
  expect(await exercise()).toMatchObject({ note: 'wide grip', sets: [{ weight: 150 }, {}, {}] })
  expect(localStorage).toHaveLength(0)
  for (const save of saves) await save()
})

it('forgets an edit once it is saved or has failed', async () => {
  const { sets } = await exercise()
  await rememberEdit({ workoutId, id: sets[0].id, set: { weight: 145 } })()
  expect((await exercise()).sets[0].weight).toBe(145)
  expect(localStorage).toHaveLength(0)

  const save = rememberEdit({ workoutId, id: sets[0].id, set: { weight: 150 } })
  vi.spyOn(db.workouts, 'put').mockRejectedValueOnce(new Error('full'))
  await expect(save()).rejects.toThrow('full')
  expect(localStorage).toHaveLength(0)
})

it('starts all the same when what was noted cannot be read', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.setItem('workout-tracker-unsaved-edits', '{')
  await expect(saveCutOffEdits()).resolves.toBeUndefined()
})
