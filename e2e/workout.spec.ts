import { expect, test, type Locator, type Page } from '@playwright/test'
import { serveSubfolder } from './server'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })
const restTimer = (page: Page) => page.getByRole('region', { name: 'Rest timer' })
const updateMessage = (page: Page) => page.getByText('A new version is ready.')

async function type(page: Page, name: string, value: string) {
  await field(page, name).fill(value)
  await field(page, name).press('Enter')
}

async function pickExercise(page: Page, opener: string, exercise: string) {
  await button(page, opener).click()
  await page.getByRole('dialog').getByRole('button', { name: exercise, exact: true }).click()
}

/** Starts an empty workout with one exercise. */
async function startWith(page: Page, exercise: string) {
  await button(page, 'Start empty workout').click()
  await pickExercise(page, 'Add exercise', exercise)
  await expect(heading(page, exercise)).toBeVisible()
}

/** A question ignores taps just after it has come up, and so does the place of an answer after a tap on it. */
const settled = (page: Page) => page.waitForTimeout(600)

async function answer(page: Page, name: string) {
  await expect(button(page, name)).toBeVisible()
  await settled(page)
  await button(page, name).click()
}

/** Finishes a workout that still has sets left to do. */
async function finish(page: Page) {
  await button(page, 'Finish').click()
  await answer(page, 'Finish workout')
  await expect(heading(page, 'History')).toBeVisible()
}

const serviceWorkerReady = (page: Page) =>
  page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready
    if (active!.state === 'activated') return
    await new Promise((done) => active!.addEventListener('statechange', done, { once: true }))
  })

/** What the browser reports when the app comes back from the background. */
const returnToApp = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}

// Made-up data with long texts, so that the layout is tested at its fullest.
const LONG_NAME = 'Single-arm incline dumbbell bench press'
const LONG_NOTE = 'Neutral grip on the machine by the window, seat on 4'

/** Has an active workout if restSeconds is given: the rest left, negative when it is over. */
function madeUpBackup(restSeconds?: number) {
  const day = 86_400_000
  const now = Date.now()
  let count = 0
  const id = () => `made-up-${++count}`
  const weighted = (weight: number, reps: number, done = true) => ({ id: id(), weight, unit: 'lb', reps, done })
  const timed = (seconds: number, done = true) => ({ id: id(), weight: 0, unit: 'lb', reps: 0, seconds, done })
  const exercises = (weight: number, done = true) => [
    {
      id: id(),
      exerciseId: 'long',
      note: LONG_NOTE,
      sets: [weighted(weight, 12), weighted(weight + 2.5, 10, done), weighted(weight + 2.5, 8, done)],
    },
    { id: id(), exerciseId: 'plank', sets: [timed(60, done), timed(3600, done)] },
  ]
  const finished = [30, 20, 10, 3].map((daysAgo, i) => ({
    id: `finished-${i}`,
    name: 'Upper body and core with a long name',
    status: 'finished',
    startedAt: now - daysAgo * day,
    finishedAt: now - daysAgo * day + 65 * 60_000,
    exercises: exercises(1100 + i * 5),
  }))
  return JSON.stringify({
    app: 'workout-tracker',
    version: 1,
    exercises: [
      { id: 'long', name: LONG_NAME, muscle: 'Chest', custom: true },
      { id: 'plank', name: 'Plank', muscle: 'Core', custom: false, timed: true },
    ],
    routines: [
      {
        id: 'upper',
        name: 'Upper body and core with a long name',
        items: [
          { exerciseId: 'long', targetSets: 3, note: LONG_NOTE },
          { exerciseId: 'plank', targetSets: 10 },
        ],
      },
    ],
    workouts: [
      ...finished,
      ...(restSeconds !== undefined
        ? [
            {
              id: 'active',
              name: 'Upper body and core with a long name',
              status: 'active',
              startedAt: now,
              restEndsAt: now + restSeconds * 1000,
              exercises: exercises(1100, false),
            },
          ]
        : []),
    ],
    settings: { id: 'settings', unit: 'lb', restSeconds: 90 },
  })
}

async function chooseBackup(page: Page, json: string) {
  await page
    .getByLabel('Backup file')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(json) })
}

async function restore(page: Page, json: string) {
  await page.goto('./#/settings')
  await chooseBackup(page, json)
  await answer(page, 'Replace everything')
  await expect(page.getByText('Backup restored.')).toBeVisible()
}

/** No sideways scrolling, and every visible control at least 48 px high and wide. */
async function expectPhoneLayout(page: Page, name: string) {
  const problems = await page.evaluate(() => {
    const found: string[] = []
    const root = document.documentElement
    if (root.scrollWidth > root.clientWidth) found.push(`page is ${root.scrollWidth} px wide`)
    for (const area of document.querySelectorAll('dialog, main')) {
      if (area.scrollWidth > area.clientWidth) found.push(`${area.tagName} is ${area.scrollWidth} px wide`)
    }
    // A checkbox is tapped by its label.
    const controls = 'a, button, select, textarea, label.check, input:not([type=checkbox])'
    for (const control of document.querySelectorAll<HTMLElement>(controls)) {
      if (!control.checkVisibility()) continue
      const { width, height } = control.getBoundingClientRect()
      // Rounding can leave a hair less than 48.
      if (Math.min(width, height) < 47.9) {
        const label = control.getAttribute('aria-label') ?? control.textContent
        found.push(`${control.tagName} "${label}" is ${width} × ${height}`)
      }
    }
    return found
  })
  expect(problems, name).toEqual([])
}

async function box(locator: Locator) {
  return (await locator.boundingBox())!
}

test('keeps a routine workout through a reload and shows it in History', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('link', { name: 'New routine' }).click()
  await field(page, 'Routine name').fill('Push day')
  await pickExercise(page, 'Add exercise', 'Bench press')
  await button(page, 'Save routine').click()
  await button(page, 'Start Push day').click()

  await type(page, 'Weight, Bench press set 1', '135')
  await type(page, 'Reps, Bench press set 1', '8')
  await button(page, 'Done, Bench press set 1').click()
  await expect(restTimer(page)).toBeVisible()

  await page.reload()
  await expect(field(page, 'Weight, Bench press set 1')).toHaveValue('135')
  await expect(field(page, 'Reps, Bench press set 1')).toHaveValue('8')
  await expect(button(page, 'Done, Bench press set 1')).toHaveAttribute('aria-pressed', 'true')
  await expect(restTimer(page).getByRole('timer')).toHaveText(/^1:[0-2]\d$/)

  await finish(page)
  await page.getByRole('link', { name: /Push day/ }).click()
  await expect(page.getByText('135 lb × 8')).toBeVisible()
})

test('stores a number and a note being typed when the app is hidden, and typing can go on', async ({ page }) => {
  await page.goto('./')
  await startWith(page, 'Bench press')
  const weight = field(page, 'Weight, Bench press set 1')
  const hide = () =>
    page.evaluate(() => {
      const report = (state: string) => {
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }
      report('hidden')
      report('visible')
    })
  const stored = () =>
    page.evaluate(
      () =>
        new Promise((done) => {
          const opening = indexedDB.open('workout-tracker')
          opening.onsuccess = () => {
            const reading = opening.result.transaction('workouts').objectStore('workouts').getAll()
            reading.onsuccess = () => {
              opening.result.close()
              const [exercise] = reading.result[0].exercises
              done([exercise.sets[0].weight, exercise.note])
            }
          }
        }),
    )

  await weight.click()
  await page.keyboard.type('62.')
  await hide()
  await expect.poll(stored).toEqual([62, undefined])
  await expect(weight).toBeFocused()
  await page.keyboard.type('5')
  await expect(weight).toHaveValue('62.5')

  await button(page, 'Add note to Bench press').click()
  await page.keyboard.type('wide ')
  await hide()
  await expect.poll(stored).toEqual([62.5, 'wide'])
  await page.keyboard.type('grip')
  await hide()
  await expect.poll(stored).toEqual([62.5, 'wide grip'])
})

test('stores what is being typed when the page is reloaded', async ({ page }) => {
  await page.goto('./')
  await startWith(page, 'Bench press')
  await field(page, 'Weight, Bench press set 1').fill('145')
  await page.reload()
  await expect(field(page, 'Weight, Bench press set 1')).toHaveValue('145')

  await button(page, 'Add note to Bench press').click()
  await field(page, 'Note for Bench press').fill('wide grip')
  await page.reload()
  await expect(field(page, 'Note for Bench press')).toHaveValue('wide grip')

  await field(page, 'Weight, Bench press set 1').fill('')
  await page.reload()
  await expect(field(page, 'Weight, Bench press set 1')).toHaveValue('145')
})

test('asks before the browser goes back from a changed routine', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('link', { name: 'New routine' }).click()
  await field(page, 'Routine name').fill('Push day')
  await page.evaluate(() => history.back())
  await answer(page, 'Keep editing')
  await expect(field(page, 'Routine name')).toHaveValue('Push day')
  expect(page.url()).toMatch(/#\/routine\/new$/)

  // Asks again also when the first question was not answered, and with the picker open.
  await button(page, 'Add exercise').click()
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => history.back())
    await expect(button(page, 'Keep editing')).toBeFocused()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page).toHaveURL(/#\/routine\/new$/)
  }
  await answer(page, 'Discard')
  await expect(heading(page, 'Workout')).toBeVisible()
  await expect(page).toHaveURL(/#\/workout$|\/$/)
})

async function logSetAcrossReloads(page: Page) {
  await expect(field(page, 'Weight, Squat set 1')).toBeVisible()
  await type(page, 'Weight, Squat set 1', '185')
  await button(page, 'Done, Squat set 1').click()
  await expect(restTimer(page)).toBeVisible()

  await page.reload()
  await expect(field(page, 'Weight, Squat set 1')).toHaveValue('185')
  await expect(button(page, 'Done, Squat set 1')).toHaveAttribute('aria-pressed', 'true')
}

test('works with the network off', async ({ page, context }) => {
  const errors = collectErrors(page)
  await page.goto('./')
  await startWith(page, 'Squat')
  await serviceWorkerReady(page)

  await context.setOffline(true)
  await page.reload()
  expect(page.url()).toMatch(/#\/workout\/active$/)
  await returnToApp(page)
  await logSetAcrossReloads(page)
  expect(errors).toEqual([])
})

test('works from a subfolder, also after its server has gone', async ({ page }) => {
  const server = await serveSubfolder()
  try {
    const errors = collectErrors(page)
    await page.goto(server.url)
    await startWith(page, 'Squat')
    await serviceWorkerReady(page)
    expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(server.url)

    const manifestUrl = await page.evaluate(() => document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href)
    const manifest = await (await page.request.get(manifestUrl)).json()
    expect(manifest).toMatchObject({ name: 'Workout Tracker', display: 'standalone' })
    expect(new URL(manifest.start_url, manifestUrl).href).toBe(server.url)
    expect(new URL(manifest.scope, manifestUrl).href).toBe(server.url)
    const icons = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel*=icon]'), (link) => link.href),
    )
    expect(icons).toHaveLength(2)
    icons.push(...manifest.icons.map((icon: { src: string }) => new URL(icon.src, manifestUrl).href))
    for (const icon of icons) {
      const response = await page.request.get(icon)
      expect(response.headers()['content-type'], icon).toMatch(/^image\//)
    }

    await server.stop()
    await page.reload()
    await returnToApp(page)
    await logSetAcrossReloads(page)
    expect(errors).toEqual([])
  } finally {
    await server.stop()
  }
})

test.describe('a new version', () => {
  let server: Awaited<ReturnType<typeof serveSubfolder>>

  test.beforeEach(async ({ page }) => {
    server = await serveSubfolder()
    await page.goto(server.url)
    await startWith(page, 'Bench press')
    await serviceWorkerReady(page)
    // Gone after a reload.
    await page.evaluate(() => Object.assign(window, { notReloaded: true }))
  })
  test.afterEach(() => server.stop())

  const reloaded = (page: Page) => page.waitForFunction(() => !('notReloaded' in window))
  const notReloaded = (page: Page) => page.evaluate(() => 'notReloaded' in window)

  test('is offered on return to the app and saves what is being typed', async ({ page }) => {
    await expect(updateMessage(page)).toBeHidden()
    await button(page, 'Done, Bench press set 1').click()
    await field(page, 'Weight, Bench press set 2').fill('145')
    server.publishNewVersion()
    await returnToApp(page)
    await expect(updateMessage(page)).toBeVisible()
    expect(await notReloaded(page)).toBe(true)

    await button(page, 'Reload to update').click()
    await reloaded(page)
    await expect(field(page, 'Weight, Bench press set 2')).toHaveValue('145')
    await expect(button(page, 'Done, Bench press set 1')).toHaveAttribute('aria-pressed', 'true')
    await expect(updateMessage(page)).toBeHidden()
    expect(await page.evaluate(async () => !(await navigator.serviceWorker.ready).waiting)).toBe(true)
  })

  test('neither covers nor moves anything during a workout, and can be dismissed', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await button(page, 'Done, Bench press set 1').click()
    await expect(restTimer(page)).toBeVisible()
    const before = await box(button(page, 'Done, Bench press set 1'))
    server.publishNewVersion()
    await returnToApp(page)
    const reload = button(page, 'Reload to update')
    await expect(reload).toBeVisible()
    expect(await box(button(page, 'Done, Bench press set 1'))).toEqual(before)

    await expectPhoneLayout(page, 'update message')
    // A trial click fails when something else would receive it.
    await reload.click({ trial: true })
    await button(page, 'Finish').click({ trial: true })
    await button(page, 'Done, Bench press set 3').click({ trial: true })
    await button(page, 'Skip rest').click({ trial: true })
    await tab(page, 'Workout').click({ trial: true })
    await button(page, 'Dismiss update').click()
    await expect(updateMessage(page)).toBeHidden()
    expect(await notReloaded(page)).toBe(true)

    server.publishNewVersion()
    await returnToApp(page)
    await expect(updateMessage(page)).toBeVisible()
  })

  test('taken in one window does not reload another', async ({ page, context }) => {
    const other = await context.newPage()
    await other.goto(server.url)
    server.publishNewVersion()
    await returnToApp(page)
    await expect(updateMessage(page)).toBeVisible()
    await expect(updateMessage(other)).toBeVisible()
    await button(other, 'Reload to update').click()
    await expect(updateMessage(other)).toBeHidden()
    await expect(heading(other, 'Workout')).toBeVisible()
    expect(await notReloaded(page)).toBe(true)

    await button(page, 'Reload to update').click()
    await reloaded(page)
    await expect(heading(page, 'Bench press')).toBeVisible()
  })

  test('is not offered while a routine is being edited, which a reload would lose', async ({ page }) => {
    await page.goto(`${server.url}#/routine/new`)
    server.publishNewVersion()
    await returnToApp(page)
    await page.waitForFunction(async () => (await navigator.serviceWorker.ready).waiting)
    await expect(updateMessage(page)).toBeHidden()
    await page.getByRole('link', { name: 'Back' }).click()
    await expect(updateMessage(page)).toBeVisible()
  })

  test('is not offered while the New exercise form holds text', async ({ page }) => {
    await page.goto(`${server.url}#/exercises`)
    server.publishNewVersion()
    await returnToApp(page)
    await expect(updateMessage(page)).toBeVisible()
    // By key, because a tap here can count as the second of a double tap on the picker, which is ignored.
    await button(page, 'New exercise').press('Enter')
    await expect(field(page, 'Exercise name')).toBeVisible()
    await expect(updateMessage(page)).toBeVisible()
    await field(page, 'Exercise name').fill('Sled push')
    await expect(updateMessage(page)).toBeHidden()
    await button(page, 'Cancel').click()
    await expect(updateMessage(page)).toBeVisible()
  })
})

test('swaps an exercise mid-workout and keeps its done sets', async ({ page }) => {
  await page.goto('./')
  await startWith(page, 'Bench press')
  await type(page, 'Weight, Bench press set 1', '135')
  await button(page, 'Done, Bench press set 1').click()
  await expect(restTimer(page)).toBeVisible()
  await pickExercise(page, 'Swap Bench press', 'Squat')

  await expect(page.getByRole('region', { name: 'Bench press' }).getByRole('textbox', { name: /^Weight/ })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Squat' }).getByRole('textbox', { name: /^Weight/ })).toHaveCount(2)
  await type(page, 'Weight, Squat set 1', '185')
  await button(page, 'Done, Squat set 1').click()
  await finish(page)
  await page.getByRole('link', { name: /2 sets/ }).click()
  await expect(page.getByRole('region', { name: 'Bench press' })).toContainText('135 lb')
  await expect(page.getByRole('region', { name: 'Squat' })).toContainText('185 lb')
})

test('logs a timed set', async ({ page }) => {
  await page.goto('./')
  await startWith(page, 'Plank')
  await type(page, 'Time, Plank set 1', '1.30')
  await expect(field(page, 'Time, Plank set 1')).toHaveValue('1:30')
  await button(page, 'Increase time, Plank set 1').click()
  await button(page, 'Done, Plank set 1').click()
  await finish(page)
  await tab(page, 'Exercises').click()
  await page.getByRole('link', { name: 'Plank', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Personal best' })).toContainText('1:35')
})

test('restores an exported backup', async ({ page, browser }) => {
  await page.goto('./')
  await startWith(page, 'Bench press')
  await type(page, 'Weight, Bench press set 1', '155')
  await type(page, 'Reps, Bench press set 1', '5')
  await button(page, 'Done, Bench press set 1').click()
  await finish(page)
  await tab(page, 'Settings').click()
  // Without a share sheet the file is downloaded.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  const downloading = page.waitForEvent('download')
  await button(page, 'Export backup').click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^workout-backup-\d{4}-\d\d-\d\d\.json$/)

  const otherPhone = await browser.newPage()
  await otherPhone.goto('./#/settings')
  await otherPhone.getByLabel('Backup file').setInputFiles(await download.path())
  await expect(otherPhone.getByText(/^This backup holds 1 workout and 0 routines\./)).toBeVisible()
  await answer(otherPhone, 'Replace everything')
  await expect(otherPhone.getByText('Backup restored.')).toBeVisible()
  await tab(otherPhone, 'History').click()
  await otherPhone.getByRole('link', { name: /1 set/ }).click()
  await expect(otherPhone.getByText('155 lb × 5')).toBeVisible()
  await otherPhone.close()
})

for (const width of [320, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 700 } })

    test('fits every screen outside a workout', async ({ page }) => {
      const check = (name: string) => expectPhoneLayout(page, name)
      await page.goto('./')
      await expect(button(page, 'Start empty workout')).toBeVisible()
      await check('workout, empty')
      await tab(page, 'History').click()
      await expect(page.getByText(/^No finished workouts yet/)).toBeVisible()
      await check('history, empty')

      await tab(page, 'Settings').click()
      await expect(button(page, 'Pounds (lb)')).toBeVisible()
      await check('settings')
      await chooseBackup(page, 'not a backup')
      await expect(page.getByRole('alert')).toBeVisible()
      await check('settings, error')
      await chooseBackup(page, madeUpBackup())
      await expect(button(page, 'Replace everything')).toBeVisible()
      await check('settings, restore question')
      await answer(page, 'Replace everything')
      await expect(page.getByText('Backup restored.')).toBeVisible()
      await check('settings, restored')

      await tab(page, 'Workout').click()
      await expect(button(page, /^Start Upper/)).toBeVisible()
      await check('workout, with a routine')
      await page.getByRole('link', { name: /^Edit Upper/ }).click()
      await expect(heading(page, 'Edit routine')).toBeVisible()
      await check('routine')
      await button(page, 'Add note to Plank').click()
      await check('routine, note')
      await button(page, 'Fewer sets for Plank').click()
      await page.getByRole('link', { name: 'Back' }).click()
      await expect(button(page, 'Keep editing')).toBeVisible()
      await check('routine, discard question')
      await answer(page, 'Keep editing')
      await button(page, 'Delete routine').click()
      await check('routine, delete question')
      await button(page, 'Add exercise').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await check('picker')
      await button(page, 'New exercise').click()
      await expect(page.getByRole('checkbox', { name: 'Timed' })).toBeVisible()
      await check('picker, new exercise')
      await button(page, 'Cancel').click()
      await button(page, 'Close').click()
      await page.getByRole('link', { name: 'Back' }).click()
      await answer(page, 'Discard')
      await page.goto('./#/routine/new')
      await expect(heading(page, 'New routine')).toBeVisible()
      await button(page, 'Save routine').click()
      await expect(page.getByRole('alert')).toBeVisible()
      await check('new routine, error')

      await tab(page, 'History').click()
      await expect(page.getByRole('link', { name: /^Upper/ })).toHaveCount(4)
      await check('history')
      await page.getByRole('link', { name: /^Upper/ }).first().click()
      await expect(button(page, 'Delete workout')).toBeVisible()
      await check('past workout')
      await button(page, 'Delete workout').click()
      await check('past workout, delete question')

      await page.getByRole('link', { name: LONG_NAME }).click()
      await expect(heading(page, 'Recent sessions')).toBeVisible()
      await check('exercise')
      await tab(page, 'Exercises').click()
      await expect(page.getByRole('link', { name: 'Plank', exact: true })).toBeVisible()
      await check('exercises')
      await button(page, 'New exercise').click()
      await expect(page.getByRole('checkbox', { name: 'Timed' })).toBeVisible()
      await check('exercises, new exercise')

      for (const path of ['routine', 'history', 'exercise']) {
        await page.goto(`./#/${path}/missing`)
        await expect(page.getByText(/not found\.$/)).toBeVisible()
        await check(`${path}, not found`)
      }
    })

    test('fits every screen during a workout', async ({ page }) => {
      const check = (name: string) => expectPhoneLayout(page, name)
      await restore(page, madeUpBackup(599))
      await expect(restTimer(page).getByRole('timer')).toBeVisible()
      await check('settings, resting')
      await tab(page, 'Workout').click()
      await expect(page.getByRole('link', { name: 'Resume workout' })).toBeVisible()
      await check('workout, resume')
      await page.getByRole('link', { name: 'Resume workout' }).click()
      await expect(button(page, 'Finish')).toBeVisible()
      await expect(page.getByText(/^last/)).toHaveCount(2)
      await check('logging, resting')
      await button(page, 'Add note to Plank').click()
      await check('logging, note')
      await button(page, `Remove ${LONG_NAME} set 1`).click()
      await expect(button(page, 'Keep set')).toBeVisible()
      await check('logging, remove set question')
      await answer(page, 'Keep set')
      await button(page, `Remove ${LONG_NAME}`).click()
      await expect(button(page, 'Yes, remove')).toBeVisible()
      await check('logging, remove question')
      await answer(page, 'Keep exercise')
      await button(page, 'Discard workout').click()
      await check('logging, discard question')
      await answer(page, 'Keep going')
      await button(page, 'Finish').click()
      await expect(button(page, 'Finish workout')).toBeVisible()
      await check('logging, finish question')
      await button(page, `Swap ${LONG_NAME}`).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await check('swap picker')
      await button(page, 'Close').click()
      await restore(page, madeUpBackup(-1))
      await tab(page, 'Workout').click()
      await expect(button(page, 'Dismiss rest timer')).toBeVisible()
      await check('rest over')
    })
  })
}

test('keeps clear of the notch and the home indicator', async ({ page, context }) => {
  const top = 59
  const bottom = 34
  const phone = await context.newCDPSession(page)
  await phone.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } })
  await restore(page, madeUpBackup(599))
  await page.goto('./#/workout/active')
  const title = page.getByRole('heading', { level: 1 })
  await expect(title).toBeVisible()
  expect((await box(title)).y).toBeGreaterThanOrEqual(top)
  for (const name of ['Workout', 'Settings']) {
    const { y, height } = await box(tab(page, name))
    expect(y + height).toBeLessThanOrEqual(844 - bottom)
  }
  const timer = await box(restTimer(page))
  expect(timer.y + timer.height).toBeLessThanOrEqual((await box(page.getByRole('navigation'))).y)

  // Scrolled content passes behind the status bar, not through its text.
  await button(page, 'Finish').scrollIntoViewIfNeeded()
  const behindStatusBar = await page.evaluate(() => document.elementsFromPoint(195, 20)[0].tagName)
  expect(behindStatusBar).toBe('BODY')
  await button(page, 'Add exercise').click()
  expect((await box(button(page, 'Close'))).y).toBeGreaterThanOrEqual(top)
})

for (const gap of [120, 250]) {
  test.describe(`a double tap, ${gap} ms apart,`, () => {
    async function doubleTap(page: Page, x: number, y: number) {
      for (const pause of [gap, 700]) {
        await page.touchscreen.tap(x, y)
        await page.waitForTimeout(pause)
      }
    }

    for (const [path, opener, keep] of [
      ['history/finished-3', 'Delete workout', 'Keep workout'],
      ['routine/upper', 'Delete routine', 'Keep routine'],
      ['workout/active', 'Discard workout', 'Keep going'],
      // One set of the made-up workout is done, four are not.
      ['workout/active', 'Finish', 'Keep going'],
      ['workout/active', 'Remove Squat', 'Keep exercise'],
    ]) {
      test(`on ${opener} only asks`, async ({ page }) => {
        // With a short name, the question about an exercise has an answer where its button was.
        await restore(page, madeUpBackup(599).replaceAll(LONG_NAME, 'Squat'))
        // Every place on the button, because an answer comes up under only a part of it.
        for (const [across, down] of [0.25, 0.5, 0.75].flatMap((x) => [0.05, 0.5, 0.95].map((y) => [x, y]))) {
          await page.goto('./#/exercises')
          await expect(heading(page, 'Exercises')).toBeVisible()
          await page.goto(`./#/${path}`)
          await button(page, opener).scrollIntoViewIfNeeded()
          const { x, y, width, height } = await box(button(page, opener))
          await doubleTap(page, x + width * across, y + height * down)
          await expect(button(page, keep), `${across} across, ${down} down`).toBeVisible()
        }
        await button(page, keep).tap()
        await expect(button(page, opener)).toBeVisible()
      })
    }

    test('on an answer does nothing to what comes under it', async ({ page }) => {
      await restore(page, madeUpBackup(599))
      await page.goto('./#/workout/active')
      await button(page, 'Discard workout').click()
      const keep = button(page, 'Keep going')
      await expect(keep).toBeVisible()
      await settled(page)
      const { x, y, width, height } = await box(keep)
      await doubleTap(page, x + width / 2, y + height / 2)
      // Discard workout is there now, and the second tap would have asked again.
      await expect(button(page, 'Discard workout')).toBeVisible()
    })
  })
}
