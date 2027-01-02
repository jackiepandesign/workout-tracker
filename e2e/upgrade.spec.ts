import { expect, test, type Page } from '@playwright/test'
import {
  answer,
  button,
  collectErrors,
  doneButton,
  field,
  heading,
  logSet,
  newVersionWaits,
  restTimer,
  returnToApp,
  serviceWorkerReady,
  settled,
  tab,
  type,
  updateMessage,
} from './helpers'
import { buildCommit } from './olderBuild'
import { serveSubfolder } from './server'

// What people have on their phones: the last version 1 that was published.
const VERSION_1 = process.env.OLD_COMMIT ?? '181185c'

// In one worker, so that version 1 is built once.
test.describe.configure({ mode: 'default' })

let old: Awaited<ReturnType<typeof buildCommit>>
let server: Awaited<ReturnType<typeof serveSubfolder>>

test.beforeAll(async () => {
  old = await buildCommit(VERSION_1)
})
test.afterAll(() => old?.remove())
test.beforeEach(async () => {
  server = await serveSubfolder(old.dist)
})
test.afterEach(() => server.stop())

interface StoredSet {
  before?: unknown
  id: string
  weight: number
  unit: string
  reps: number
  seconds?: number
  done: boolean
}
interface StoredWorkout {
  id: string
  name: string
  status: string
  startedAt: number
  restEndsAt?: number
  exercises: { id: string; exerciseId: string; note?: string; sets: StoredSet[] }[]
}
interface Stored {
  databaseVersion: number
  exercises: unknown[]
  routines: unknown[]
  settings: unknown[]
  workouts: StoredWorkout[]
}

/** Everything in the database, just as it is. */
const readStored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Stored>((done, fail) => {
        const opening = indexedDB.open('workout-tracker')
        opening.onerror = () => fail(opening.error)
        opening.onsuccess = () => {
          const database = opening.result
          const names = [...database.objectStoreNames]
          const transaction = database.transaction(names)
          const requests = names.map((name) => [name, transaction.objectStore(name).getAll()] as const)
          transaction.oncomplete = () => {
            const stores = Object.fromEntries(requests.map(([name, request]) => [name, request.result]))
            done({ databaseVersion: database.version, ...stores } as unknown as Stored)
            database.close()
          }
        }
      }),
  )

const activeOf = (stored: Stored) => stored.workouts.find((w) => w.status === 'active')!
const withoutActive = (stored: Stored) => ({ ...stored, workouts: stored.workouts.filter((w) => w.status !== 'active') })

/** Made-up history in both units, with notes, timed sets, and a workout that was logged by date alone. */
function history() {
  const day = 86_400_000
  const now = Date.now()
  let count = 0
  const id = () => `old-${++count}`
  const weighted = (weight: number, unit: string, ...reps: number[]) =>
    reps.map((reps) => ({ id: id(), weight, unit, reps, done: true }))
  const timed = (...seconds: number[]) =>
    seconds.map((seconds) => ({ id: id(), weight: 0, unit: 'lb', reps: 0, seconds, done: true }))
  const workout = (name: string, daysAgo: number, minutes: number | undefined, exercises: object[]) => ({
    id: id(),
    name,
    status: 'finished',
    startedAt: now - daysAgo * day,
    ...(minutes && { finishedAt: now - daysAgo * day + minutes * 60_000 }),
    exercises,
  })
  return JSON.stringify({
    app: 'workout-tracker',
    version: 1,
    exercises: [
      { id: 'bench-press', name: 'Bench press', muscle: 'Chest', custom: false },
      { id: 'plank', name: 'Plank', muscle: 'Core', custom: false, timed: true },
      { id: 'sled', name: 'Sled push', muscle: 'Legs', custom: true },
    ],
    routines: [
      {
        id: 'day-1',
        name: 'Day 1',
        items: [
          { exerciseId: 'bench-press', targetSets: 3, note: 'Wide grip' },
          { exerciseId: 'plank', targetSets: 2 },
          { exerciseId: 'bench-press', targetSets: 1 },
        ],
      },
      { id: 'day-2', name: 'Day 2', items: [{ exerciseId: 'sled', targetSets: 4 }] },
    ],
    workouts: [
      workout('Day 1', 9, 55, [
        { id: id(), exerciseId: 'bench-press', note: 'Close grip', sets: weighted(102.5, 'lb', 10, 9, 8) },
        { id: id(), exerciseId: 'plank', sets: timed(45, 50) },
      ]),
      workout('Day 2', 7, undefined, [{ id: id(), exerciseId: 'sled', sets: weighted(60, 'kg', 12, 12) }]),
      workout('Day 1', 4, 61, [
        { id: id(), exerciseId: 'bench-press', sets: [...weighted(45, 'lb', 12), ...weighted(50, 'kg', 8, 8)] },
        { id: id(), exerciseId: 'plank', note: 'On the mat', sets: timed(60) },
        { id: id(), exerciseId: 'bench-press', sets: weighted(0, 'lb', 20) },
      ]),
    ],
    settings: { id: 'settings', unit: 'lb', restSeconds: 90 },
  })
}

async function restoreFile(page: Page, file: string | Buffer) {
  const buffer = Buffer.from(file)
  await page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer })
  await answer(page, 'Replace everything')
  await expect(page.getByText('Backup restored.')).toBeVisible()
}

/** Uses version 1 up to the middle of a workout: sets done in both units, the rest running and a number half typed. */
async function useVersion1(page: Page) {
  await page.goto(`${server.url}#/settings`)
  await serviceWorkerReady(page)
  // On a phone the app has been opened before, and so runs from what is installed.
  await page.reload()
  await restoreFile(page, history())
  await button(page, 'More rest').click()
  await button(page, 'More rest').click()

  await tab(page, 'Workout').click()
  await button(page, 'Start Day 1').click()
  // Only version 1 has a Done for every set.
  const done = (set: string) => button(page, `Done, ${set}`)
  await type(page, 'Weight, Bench press set 1', '105')
  await done('Bench press set 1').click()
  await expect(done('Bench press set 1')).toHaveAttribute('aria-pressed', 'true')
  await type(page, 'Time, Plank set 1', '1:10')
  await done('Plank set 1').click()
  await field(page, 'Note for Bench press').fill('Wide grip, paused')
  await tab(page, 'Settings').click()
  await button(page, 'Kilograms (kg)').click()
  await tab(page, 'Workout').click()
  await page.getByRole('link', { name: 'Resume workout' }).click()
  await type(page, 'Weight, Bench press set 2', '52.5')
  await done('Bench press set 2').click()
  await expect(restTimer(page).getByRole('timer')).toBeVisible()
  await settled(page)

  await field(page, 'Weight, Bench press set 3').fill('57.5')
  const before = await readStored(page)
  const [bench, plank] = activeOf(before).exercises
  expect(before.workouts).toHaveLength(4)
  expect(before.settings).toEqual([{ id: 'settings', unit: 'kg', restSeconds: 120 }])
  expect(bench.note).toBe('Wide grip, paused')
  expect(bench.sets).toMatchObject([
    { weight: 105, unit: 'lb', done: true },
    { weight: 52.5, unit: 'kg', done: true },
    { done: false },
  ])
  expect(plank.sets).toMatchObject([{ seconds: 70, done: true }, { done: false }])
  expect(activeOf(before).restEndsAt).toBeGreaterThan(Date.now())
  // Not stored yet.
  expect(bench.sets[2].weight).not.toBe(57.5)
  return before
}

/** What the update must leave: everything as it was, and the number that was being typed. */
function withTyped(before: Stored): Stored {
  const after = structuredClone(before)
  Object.assign(activeOf(after).exercises[0].sets[2], { weight: 57.5, unit: 'kg' })
  return after
}

/** The workout goes on in version 2, and nothing else changes with it. */
async function goOn(page: Page, before: Stored) {
  const expected = withTyped(before)
  await expect(doneButton(page, 3, 'Bench press')).toBeVisible()
  await expect(field(page, 'Weight, Bench press set 3')).toHaveValue('57.5')
  await expect(button(page, 'Set 1, done: 47.5 kg × 12')).toBeVisible()
  await expect(button(page, 'Set 2, done: 52.5 kg × 8')).toBeVisible()
  await expect(field(page, 'Note for Bench press')).toHaveValue('Wide grip, paused')
  const secondsLeft = Math.ceil((activeOf(before).restEndsAt! - Date.now()) / 1000)
  const [minutes, seconds] = (await restTimer(page).getByRole('timer').textContent())!.split(':').map(Number)
  expect(Math.abs(minutes * 60 + seconds - secondsLeft)).toBeLessThanOrEqual(2)
  const stored = await readStored(page)
  // A number saved by this version also notes what it was before, until the set is done.
  for (const set of activeOf(stored).exercises.flatMap((e) => e.sets)) {
    if (set.before) expect(set.before).toEqual({ weight: 110, unit: 'lb', reps: 8 })
    delete set.before
  }
  expect(stored).toEqual(expected)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)

  await logSet(page, 3, 'Bench press')
  // The next one with sets left, as the first set of Plank was done already.
  await expect(heading(page, 'Plank')).toBeVisible()
  await expect(button(page, 'Set 1, done: 1:10')).toBeVisible()
  await logSet(page, 2, 'Plank')
  await logSet(page, 1, 'Bench press (2)')
  await settled(page)
  await button(page, 'Finish').click()
  await expect(heading(page, /^Workout complete/)).toBeVisible()
  const after = await readStored(page)
  const active = activeOf(expected)
  expect(after.workouts.find((w) => w.id === active.id)).toEqual({
    id: active.id,
    name: 'Day 1',
    status: 'finished',
    startedAt: active.startedAt,
    finishedAt: expect.any(Number),
    exercises: active.exercises.map(({ id, exerciseId, note, sets }) => ({
      id,
      exerciseId,
      ...(note && { note }),
      sets: sets.map((set) => ({ ...set, done: true })),
    })),
  })
  expect({ ...after, workouts: after.workouts.filter((w) => w.id !== active.id) }).toEqual(withoutActive(before))
}

test('"Reload to update" from version 1 in the middle of a workout loses nothing', async ({ page }) => {
  const errors = collectErrors(page)
  const before = await useVersion1(page)
  server.publishNewVersion()
  await returnToApp(page)
  await expect(updateMessage(page)).toBeVisible()
  // Still typing: the message neither stores nor changes anything.
  expect(await readStored(page)).toEqual(before)

  // As a tap does on a phone, which leaves the field being typed in.
  await button(page, 'Reload to update').tap()
  await goOn(page, before)
  expect(errors).toEqual([])
})

test('closing version 1 and opening version 2 loses nothing, also not a number cut off while it was being saved', async ({
  page,
  context,
}) => {
  const before = await useVersion1(page)
  server.publishNewVersion()
  await returnToApp(page)
  await newVersionWaits(page)
  // Something else is being written, so the number cannot get into the database before the page is gone.
  await page.evaluate(
    () =>
      new Promise<void>((started) => {
        const opening = indexedDB.open('workout-tracker')
        opening.onsuccess = () => {
          const store = opening.result.transaction('workouts', 'readwrite').objectStore('workouts')
          const hold = () => void (store.count().onsuccess = hold)
          hold()
          started()
        }
      }),
  )
  // To a page outside the app, which can see when version 2 has taken over.
  await page.goto(new URL('/', server.url).href)
  expect(await page.evaluate(() => localStorage.length)).toBe(1)
  expect(await readStored(page)).toEqual(before)
  await expect
    .poll(() =>
      page.evaluate(async (url) => {
        const registration = await navigator.serviceWorker.getRegistration(url)
        return registration?.active?.state === 'activated' && !registration.waiting
      }, server.url),
    )
    .toBe(true)

  const reopened = await context.newPage()
  const errors = collectErrors(reopened)
  await reopened.goto(`${server.url}#/workout/active`)
  await goOn(reopened, before)
  expect(errors).toEqual([])
})

test('restores a backup from version 1 as it was', async ({ page, browser }) => {
  await useVersion1(page)
  // Without a share sheet the file is downloaded.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  await tab(page, 'Settings').click()
  const downloading = page.waitForEvent('download')
  await button(page, 'Export backup').click()
  const path = await (await downloading).path()
  const exported = await readStored(page)
  expect(activeOf(exported).exercises[0].sets[2].weight).toBe(57.5)

  const otherPhone = await browser.newPage()
  await otherPhone.goto('./#/settings')
  // Only version 2 has this.
  await expect(otherPhone.getByText('Keep screen on while logging')).toBeVisible()
  await otherPhone.getByLabel('Backup file').setInputFiles(path)
  await expect(otherPhone.getByText(/^This backup holds 4 workouts and 2 routines\./)).toBeVisible()
  await answer(otherPhone, 'Replace everything')
  await expect(otherPhone.getByText('Backup restored.')).toBeVisible()
  expect(await readStored(otherPhone)).toEqual(exported)
  await otherPhone.goto('./#/workout/active')
  await expect(doneButton(otherPhone, 3, 'Bench press')).toBeVisible()
  await expect(restTimer(otherPhone).getByRole('timer')).toBeVisible()
  await otherPhone.close()
})
