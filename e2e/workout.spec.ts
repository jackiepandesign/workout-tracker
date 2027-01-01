import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  answer,
  button,
  collectErrors,
  doneButton,
  doneLine,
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
import { serveSubfolder } from './server'

async function pickExercise(page: Page, opener: string, exercise: string) {
  await button(page, opener).click()
  await page.getByRole('dialog').getByRole('button', { name: exercise, exact: true }).click()
}

/** Starts an empty workout with one exercise. */
async function startWith(page: Page, exercise: string) {
  await button(page, 'Start empty workout').click()
  // A second tap in the same place is ignored for a moment.
  await settled(page)
  await pickExercise(page, 'Add exercise', exercise)
  await expect(heading(page, exercise)).toBeVisible()
}

async function openList(page: Page) {
  await button(page, /show all$/).click()
  await expect(button(page, 'Discard workout')).toBeVisible()
  // Close is in the same place, where the second tap of a double tap is ignored.
  await settled(page)
}

/** From the summary, which comes up when a workout is finished. */
async function toHistory(page: Page) {
  await expect(heading(page, /^Workout complete/)).toBeVisible()
  await settled(page)
  await tab(page, 'History').click()
  await expect(heading(page, 'History')).toBeVisible()
}

/** Finishes a workout that still has sets left to do. */
async function finish(page: Page) {
  await settled(page)
  await openList(page)
  await button(page, 'Finish').click()
  await answer(page, 'Finish workout')
  await toHistory(page)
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
      sets: [weighted(weight, 12), weighted(weight + 2.5, 12, done), weighted(weight + 2.5, 12, done)],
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
              // As last time.
              exercises: exercises(1115, false),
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
  // A second tap in the same place is ignored for a moment.
  await settled(page)
}

/**
 * No sideways scrolling, and every visible control at least 48 px high and wide. Only the days of the calendar may be
 * 44 px wide, and only where seven of 48 px do not fit.
 */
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
      const leastWidth = root.clientWidth < 7 * 48 && control.matches('.month .day') ? 44 : 48
      // Rounding can leave a hair less.
      if (width < leastWidth - 0.1 || height < 47.9) {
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

async function doubleTap(page: Page, target: Locator, gap: number) {
  const { x, y, width, height } = await box(target)
  for (const pause of [gap, 900]) {
    await page.touchscreen.tap(x + width / 2, y + height / 2)
    await page.waitForTimeout(pause)
  }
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
  await logSet(page, 1, 'Bench press')
  await expect(restTimer(page)).toBeVisible()

  await page.reload()
  await expect(button(page, 'Set 1, done: 135 lb × 8')).toBeVisible()
  await expect(doneButton(page, 2, 'Bench press')).toBeVisible()
  await expect(restTimer(page).getByRole('timer')).toHaveText(/^1:[0-2]\d$/)

  await finish(page)
  await page.getByRole('link', { name: /Push day/ }).click()
  await expect(page.getByText('135 lb × 8')).toBeVisible()
})

/** Made-up routines "Day 1" and so on, and finished workouts as [started at, routine number]. */
function plan(days: number, workouts: [number, number][] = [], exercise = 'bench-press') {
  return JSON.stringify({
    ...JSON.parse(madeUpBackup()),
    exercises: [
      { id: 'bench-press', name: 'Bench press', muscle: 'Chest', custom: false },
      { id: 'long', name: LONG_NAME, muscle: 'Chest', custom: true },
      { id: 'word', name: 'Supercalifragilisticexpialidocious-press', muscle: 'Chest', custom: true },
    ],
    routines: Array.from({ length: days }, (_, i) => ({
      id: `day-${i + 1}`,
      name: `Day ${i + 1}`,
      items: [{ exerciseId: exercise, targetSets: 1, targetReps: 12 }],
    })),
    workouts: workouts.map(([startedAt, day], i) => ({
      id: `done-${i}`,
      name: `Day ${day}`,
      status: 'finished',
      startedAt,
      exercises: [
        { id: `e${i}`, exerciseId: exercise, sets: [{ id: `s${i}`, weight: 100, unit: 'lb', reps: 12, done: true }] },
      ],
    })),
  })
}

test('guides from one routine to the next', async ({ page }) => {
  await restore(page, plan(3, [[Date.now() - 8 * 86_400_000, 1]]))
  await page.goto('./#/workout')
  await expect(heading(page, 'Next up: Day 2')).toBeVisible()
  await expect(heading(page, 'No workouts yet this week')).toBeVisible()
  // The second tap must not land on the logging screen.
  await doubleTap(page, button(page, 'Start Day 2'), 200)
  await expect(doneButton(page, 1, 'Bench press')).toBeVisible()

  await page.getByRole('link', { name: 'Back' }).click()
  await expect(page.getByText('0 of 1 set done')).toBeVisible()
  await expect(button(page, /^Start/)).toHaveCount(0)
  await settled(page)
  await page.getByRole('link', { name: 'Resume Day 2' }).click()
  await logSet(page, 1, 'Bench press')
  await settled(page)
  await button(page, 'Finish').click()
  await toHistory(page)

  await tab(page, 'Workout').click()
  await expect(heading(page, 'Next up: Day 3')).toBeVisible()
  await expect(heading(page, '1 workout this week')).toBeVisible()
  await page.getByRole('link', { name: /, today: Day 2$/ }).click()
  await expect(heading(page, 'Day 2')).toBeVisible()
})

test.describe('the week', () => {
  const firstDay = (page: Page) => page.getByRole('main').locator('ol > li').first()

  for (const [locale, first] of [
    ['en-US', 'Sunday, June 14'],
    ['en-GB', 'Monday 15 June'],
  ]) {
    test(`starts on the first weekday of ${locale} and moves on at midnight`, async ({ browser }) => {
      const context = await browser.newContext({ locale })
      const page = await context.newPage()
      // A Wednesday.
      await page.clock.install({ time: new Date(2026, 5, 17, 23, 58) })
      await page.goto('./')
      await expect(firstDay(page)).toContainText(first)
      await expect(page.getByRole('listitem').filter({ hasText: 'Today' })).toContainText('17')
      await page.clock.runFor(3 * 60_000)
      await expect(page.getByRole('listitem').filter({ hasText: 'Today' })).toContainText('18')

      // Days in the background, where timers stand still.
      await page.clock.setSystemTime(new Date(2026, 5, 23, 8))
      await returnToApp(page)
      await expect(page.getByRole('listitem').filter({ hasText: 'Today' })).toContainText('23')
      await expect(firstDay(page)).not.toContainText(first)
      await context.close()
    })
  }
})

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 844],
]) {
  test(`home fits a full week, many routines and long names at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.clock.setFixedTime(new Date(2026, 5, 20, 12))
    // One on each day of the week, and two on the last.
    const workouts = [14, 15, 16, 17, 18, 19, 20, 20].map((day, i): [number, number] => [
      new Date(2026, 5, day, 8 + i).getTime(),
      8,
    ])
    const full = JSON.parse(plan(8, workouts, 'long'))
    full.routines[0].name = `Day 1: ${LONG_NAME}`
    full.routines[0].items.push({ exerciseId: 'word', targetSets: 10, targetReps: 100 })
    full.routines[7].name = `Day 8: ${'Chest'.repeat(12)}`
    await restore(page, JSON.stringify(full))
    await page.goto('./#/workout')
    await expect(heading(page, '8 workouts this week')).toBeVisible()
    await expect(button(page, /^Start Day 1/)).toBeInViewport({ ratio: 1 })
    await expectPhoneLayout(page, 'home')
    await button(page, /^Day 8/).click()
    await expect(page.getByRole('link', { name: /^Edit Day 8/ })).toBeVisible()
    await expectPhoneLayout(page, 'home, routine open')
    await page.getByRole('link', { name: 'Saturday, June 20, today: 2 workouts, latest Day 8' }).click()
    await expect(page).toHaveURL(/#\/history\/done-7$/)
  })
}

test('shows a logged workout in the calendar and the counts, and opens it from there', async ({ page }) => {
  // A Wednesday; the week starts on Sunday the 14th.
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12))
  const at = (day: number, hour: number, month = 5) => new Date(2026, month, day, hour).getTime()
  await restore(page, plan(2, [[at(10, 18), 1], [at(16, 7), 2], [at(28, 18, 3), 1]]))
  await tab(page, 'History').click()
  const calendar = page.getByRole('region', { name: 'June 2026' })
  const chest = page.getByRole('row', { name: /^Chest/ })
  await expect(calendar).toContainText('2 workouts')
  await expect(chest.getByRole('cell')).toHaveText(['1', '1'])
  await expect(calendar.getByText('17', { exact: true })).toBeVisible()
  await expect(calendar.getByRole('link', { name: /^Wednesday, June 17/ })).toHaveCount(0)

  await tab(page, 'Workout').click()
  await button(page, 'Start Day 1').click()
  await type(page, 'Weight, Bench press set 1', '135')
  await logSet(page, 1, 'Bench press')
  await settled(page)
  await button(page, 'Finish').click()
  await toHistory(page)

  await expect(calendar).toContainText('3 workouts')
  await expect(chest.getByRole('cell')).toHaveText(['2', '1'])
  await expect(page.getByRole('link', { name: /^Day 1.*Jun 17.*1 new best$/ })).toBeVisible()

  // Fast taps go back a month each, as far as the first with a workout.
  for (let i = 0; i < 2; i++) await button(page, 'Previous month').tap()
  await expect(page.getByRole('region', { name: 'April 2026' })).toContainText('1 workout')
  for (let i = 0; i < 2; i++) await button(page, 'Next month').tap()

  await calendar.getByRole('link', { name: 'Wednesday, June 17, today, 1 workout' }).click()
  await expect(heading(page, 'Day 1')).toBeVisible()
  await expect(page.getByText('135 lb × 12')).toBeVisible()
})

for (const [width, height] of [
  [320, 568],
  [390, 844],
]) {
  test(`history fits full weeks, long names and hundreds of workouts at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.clock.setFixedTime(new Date(2026, 4, 31, 12))
    const day = (back: number, hour: number) => new Date(2026, 4, 31 - back, hour).getTime()
    const daily = Array.from({ length: 300 }, (_, i): [number, number] => [day(i, 7), 1])
    const full = JSON.parse(plan(1, [...daily, [day(0, 9), 1]], 'long'))
    full.workouts.at(-1).name = 'Chest'.repeat(12)
    full.workouts.at(-1).finishedAt = day(0, 10)
    await restore(page, JSON.stringify(full))
    await tab(page, 'History').click()
    // May 2026 takes 6 weeks.
    await expect(page.getByRole('region', { name: 'May 2026' })).toContainText('32 workouts')
    await expect(page.getByRole('link', { name: /^Day 1/ })).toHaveCount(300)
    await expectPhoneLayout(page, 'history, full')
    await button(page, 'Sunday, May 31, today, 2 workouts').tap()
    const names = page.getByRole('list', { name: 'Sunday, May 31' }).getByRole('link')
    await expect(names).toHaveText(['Day 1', /^(Chest){12}9:00\sAM$/])
    await expectPhoneLayout(page, 'history, day open')
    await names.first().click()
    await expect(page).toHaveURL(/#\/history\/done-0$/)
  })
}

test('goes back from a workout to the month and the place in the list', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12))
  const daily = Array.from({ length: 300 }, (_, i): [number, number] => [new Date(2026, 5, 17 - i, 7).getTime(), 1])
  // Names of one to three lines, so that the rows differ in height.
  const long = JSON.parse(plan(1, daily))
  long.workouts.forEach((w: { name: string }, i: number) => (w.name = `Day ${i} ${'and more '.repeat((i % 3) * 6)}`))
  await restore(page, JSON.stringify(long))
  await tab(page, 'History').click()
  await button(page, 'Previous month').tap()
  await expect(page.getByRole('region', { name: 'May 2026' })).toBeVisible()

  const row = page.getByRole('link', { name: /^Day 220 / })
  const backs = [() => page.getByRole('link', { name: 'All workouts' }).click(), () => page.goBack()]
  for (const [i, back] of backs.entries()) {
    await row.evaluate((el, i) => el.scrollIntoView({ block: i === 0 ? 'center' : 'end' }), i)
    // Clear of the tab bar.
    await page.mouse.wheel(0, 150)
    await settled(page)
    const { y } = await box(row)
    await row.click()
    await expect(heading(page, 'All workouts')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'All workouts' })).toBeInViewport()
    await back()
    await expect(row).toBeInViewport()
    await settled(page)
    expect(Math.abs((await box(row)).y - y)).toBeLessThan(2)
    await expect(page.getByRole('region', { name: 'May 2026' })).toHaveCount(1)
  }

  await row.click()
  await tab(page, 'History').click()
  await expect(page.getByRole('region', { name: 'June 2026' })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollTop)).toBe(0)
})

test('edits a past workout and shows the change everywhere, also after a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12))
  const on = (day: number) => new Date(2026, 5, day, 7, 30).getTime()
  await restore(page, plan(2, [[on(9), 1], [on(11), 2]]))
  await page.goto('./#/history/done-1')
  await page.getByRole('link', { name: 'Edit workout' }).click()
  await button(page, 'Set 1: 100 lb × 12').click()
  await field(page, 'Weight, Bench press set 1').fill('122.5')
  // Before the other workout, so that the rotation changes too.
  await page.getByLabel('Date').fill('2026-06-08')
  // Save is in the place of Edit, where the second tap of a double tap is ignored.
  await settled(page)
  await button(page, 'Save').click()
  await expect(page.getByText('122.5 lb × 12')).toBeVisible()

  for (const reloaded of [false, true]) {
    if (reloaded) await page.reload()
    await expect(page.getByText('122.5 lb × 12')).toBeVisible()
    await expect(page.getByText('Mon, Jun 8, 2026')).toBeVisible()

    await tab(page, 'History').click()
    await expect(page.getByRole('link', { name: 'Monday, June 8, 1 workout' })).toBeVisible()
    await expect(page.getByRole('link', { name: /June 11/ })).toHaveCount(0)
    await expect(page.getByRole('list', { name: 'June 2026' }).getByRole('link').first()).toContainText('Day 1')

    await page.goto('./#/exercise/bench-press')
    const best = page.getByRole('region', { name: 'Personal best' })
    await expect(best).toContainText('122.5 lb × 12')
    await expect(best).toContainText('Jun 8, 2026')
    await expect(page.getByRole('img', { name: /per workout/ })).toHaveAccessibleName(/122\.5 lb/)

    await tab(page, 'Workout').click()
    await expect(heading(page, 'Next up: Day 2')).toBeVisible()
    await page.goto('./#/history/done-1')
  }
})

test('keeps the field being edited clear of Save and the keyboard, and Save in view', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await restore(page, madeUpBackup(599))
  await page.goto('./#/history/finished-3/edit')
  await button(page, 'Add set to Plank').click()
  // As the browser does when the keyboard takes its place.
  await page.setViewportSize({ width: 320, height: 300 })
  const time = field(page, 'Time, Plank set 3')
  await time.click()
  await settled(page)
  const [input, save, tabs] = await Promise.all([box(time), box(button(page, 'Save')), box(page.getByRole('navigation'))])
  expect(save.y).toBeGreaterThanOrEqual(0)
  expect(input.y).toBeGreaterThanOrEqual(save.y + save.height)
  expect(input.y + input.height).toBeLessThanOrEqual(tabs.y)
})

test('marks worked days also in forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12))
  await restore(page, plan(1, [[new Date(2026, 5, 16, 7).getTime(), 1]]))
  for (const path of ['workout', 'history']) {
    await page.goto(`./#/${path}`)
    await expect(page.getByRole('link', { name: /^Tuesday, June 16/ })).toBeVisible()
    const borders = await page
      .locator('.day-number')
      .evaluateAll((days) => days.filter((day) => getComputedStyle(day).borderTopWidth !== '0px').map((day) => day.textContent))
    expect(borders, path).toEqual(['16'])
  }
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
  await logSet(page, 1, 'Squat')
  await expect(restTimer(page)).toBeVisible()

  await page.reload()
  await expect(button(page, /^Set 1, done: 185 lb/)).toBeVisible()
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

test('opens every screen with the network off', async ({ page, context }) => {
  await restore(page, madeUpBackup(599))
  await serviceWorkerReady(page)
  const errors = collectErrors(page)
  await context.setOffline(true)
  for (const [path, shown] of [
    ['workout', page.getByRole('link', { name: /^Resume Upper/ })],
    ['workout/active', doneButton(page, 2, LONG_NAME)],
    ['routine/new', heading(page, 'New routine')],
    ['routine/upper', heading(page, 'Edit routine')],
    ['history', heading(page, 'Sets per muscle')],
    ['history/finished-0', button(page, 'Delete workout')],
    ['history/finished-0/edit', heading(page, 'Edit workout')],
    ['exercises', page.getByRole('link', { name: LONG_NAME })],
    ['exercise/long', heading(page, 'Recent sessions')],
    ['settings', button(page, 'Export backup')],
  ] as const) {
    await page.goto(`./#/${path}`)
    // The editor of a workout takes a moment to let go, and a reload before that opens it again.
    await expect(shown, path).toBeVisible()
    await page.reload()
    await expect(shown, `${path} after a reload`).toBeVisible()
  }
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
    await logSet(page, 1, 'Bench press')
    await field(page, 'Weight, Bench press set 2').fill('145')
    server.publishNewVersion()
    await returnToApp(page)
    await expect(updateMessage(page)).toBeVisible()
    expect(await notReloaded(page)).toBe(true)

    await button(page, 'Reload to update').click()
    await reloaded(page)
    await expect(field(page, 'Weight, Bench press set 2')).toHaveValue('145')
    await expect(doneLine(page, 1)).toBeVisible()
    await expect(updateMessage(page)).toBeHidden()
    expect(await page.evaluate(async () => !(await navigator.serviceWorker.ready).waiting)).toBe(true)
  })

  test('neither covers nor moves anything during a workout, and can be dismissed', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await logSet(page, 1, 'Bench press')
    await expect(restTimer(page)).toBeVisible()
    const places = async () => [await box(doneButton(page, 2, 'Bench press')), await box(field(page, 'Reps, Bench press set 2'))]
    const before = await places()
    server.publishNewVersion()
    await returnToApp(page)
    const reload = button(page, 'Reload to update')
    await expect(reload).toBeVisible()
    expect(await places()).toEqual(before)

    await expectPhoneLayout(page, 'update message')
    // A trial click fails when something else would receive it.
    await reload.click({ trial: true })
    await button(page, 'Add set to Bench press').click({ trial: true })
    await doneButton(page, 2, 'Bench press').click({ trial: true })
    await button(page, 'Skip rest').click({ trial: true })
    await page.getByRole('link', { name: 'Back' }).click({ trial: true })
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
    await page.reload()
    server.publishNewVersion()
    await returnToApp(page)
    await newVersionWaits(page)
    await expect(updateMessage(page)).toBeHidden()
    await page.getByRole('link', { name: 'Back' }).click()
    await expect(updateMessage(page)).toBeVisible()
  })

  test('is not offered while a past workout is being edited', async ({ page }) => {
    await page.goto(`${server.url}#/settings`)
    await chooseBackup(page, madeUpBackup())
    await answer(page, 'Replace everything')
    await expect(page.getByText('Backup restored.')).toBeVisible()
    await page.goto(`${server.url}#/history/finished-3/edit`)
    await page.reload()
    await expect(heading(page, 'Edit workout')).toBeVisible()
    server.publishNewVersion()
    await returnToApp(page)
    await newVersionWaits(page)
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
  await logSet(page, 1, 'Bench press')
  await expect(restTimer(page)).toBeVisible()
  await pickExercise(page, 'Swap Bench press', 'Squat')

  await expect(heading(page, 'Squat')).toBeVisible()
  await openList(page)
  await expect(button(page, 'Bench press 1 of 1 set done')).toBeVisible()
  await expect(button(page, 'Squat 0 of 2 sets done')).toBeVisible()
  await button(page, 'Close').click()
  await type(page, 'Weight, Squat set 1', '185')
  await logSet(page, 1, 'Squat')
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
  await logSet(page, 1, 'Plank')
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
  await logSet(page, 1, 'Bench press')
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
      await button(page, `Reps: auto, ${LONG_NAME}`).click()
      await check('routine, reps')
      // The second tap of a double tap is ignored there for a moment.
      await settled(page)
      await button(page, `Increase reps for ${LONG_NAME}`).click()
      await expect(field(page, `Reps for ${LONG_NAME}`)).toHaveValue('12')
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
      await page.getByRole('link', { name: 'Edit workout' }).click()
      await expect(heading(page, 'Edit workout')).toBeVisible()
      await check('edit workout')
      await button(page, 'Set 2: 1117.5 lb × 12').click()
      await check('edit workout, open set')
      await button(page, 'Add set to Plank').click()
      await check('edit workout, open timed set')
      await button(page, 'Remove exercise Plank').click()
      await check('edit workout, remove question')
      await page.getByLabel('Date').fill('')
      await settled(page)
      await button(page, 'Save').click()
      await expect(page.getByRole('alert')).toBeInViewport()
      await check('edit workout, error')
      await page.getByRole('link', { name: 'Back' }).click()
      await expect(button(page, 'Keep editing')).toBeInViewport()
      await check('edit workout, discard question')
      await answer(page, 'Discard')
      await expect(button(page, 'Delete workout')).toBeVisible()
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

      // Made to fail, as when the phone cannot read its storage.
      await page.evaluate(() => {
        IDBObjectStore.prototype.get = IDBObjectStore.prototype.getAll = () => {
          throw new Error('made up')
        }
      })
      await page.goto('./#/routine/upper')
      await expect(button(page, 'Try again')).toBeVisible()
      await check('could not be loaded')
      await page.reload()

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
      await expect(page.getByRole('link', { name: /^Resume Upper/ })).toBeVisible()
      await check('workout, resume')
      await page.getByRole('link', { name: /^Resume Upper/ }).click()
      await expect(page.getByText(/^Last time/)).toBeVisible()
      await check('logging, resting')
      await expect(button(page, 'Use 1122.5')).toBeVisible()
      await button(page, 'Use 1122.5').click()
      await expect(page.getByText('Using 1122.5')).toBeVisible()
      await check('logging, advice used')
      await doneLine(page, 1).click()
      await button(page, `Remove ${LONG_NAME} set 1`).click()
      await expect(button(page, 'Keep set')).toBeVisible()
      await check('logging, remove set question')
      await answer(page, 'Keep set')
      await button(page, `Close set 1, ${LONG_NAME}`).click()
      await logSet(page, 2, LONG_NAME)
      await expect(page.getByText(/^New best/)).toBeVisible()
      await check('logging, new best')
      await logSet(page, 3, LONG_NAME)
      await expect(heading(page, 'Plank')).toBeVisible()
      await check('logging, moved on')
      await settled(page)
      await button(page, 'Add note to Plank').click()
      await check('logging, timed, note')

      await openList(page)
      await expect(button(page, 'Finish')).toBeVisible()
      await check('exercise list')
      await button(page, `Remove ${LONG_NAME}`).click()
      await expect(button(page, 'Yes, remove')).toBeVisible()
      await check('list, remove question')
      await answer(page, 'Keep exercise')
      await button(page, 'Discard workout').click()
      await check('list, discard question')
      await answer(page, 'Keep going')
      await button(page, 'Finish').click()
      await expect(button(page, 'Finish workout')).toBeVisible()
      await check('list, finish question')
      await button(page, 'Close').click()
      // Swap comes up where Keep going was tapped a moment ago.
      await settled(page)
      await button(page, 'Swap Plank').click()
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
  // With so long a name and note, it starts a little further down, at the open set.
  await page.evaluate(() => window.scrollTo(0, 0))
  expect((await box(title)).y).toBeGreaterThanOrEqual(top)
  const done = await box(page.getByRole('button', { name: /^Done · set 2/ }))
  expect(done.y + done.height).toBeLessThanOrEqual(844 - bottom)
  const timer = await box(restTimer(page))
  expect(timer.y + timer.height).toBeLessThanOrEqual(done.y)

  // Scrolled content passes behind the status bar, not through its text.
  await page.setViewportSize({ width: 390, height: 500 })
  await button(page, `Add set to ${LONG_NAME}`).scrollIntoViewIfNeeded()
  const behindStatusBar = await page.evaluate(() => document.elementsFromPoint(195, 20)[0].tagName)
  expect(behindStatusBar).toBe('BODY')
  await page.setViewportSize({ width: 390, height: 844 })
  await openList(page)
  expect((await box(button(page, 'Close'))).y).toBeGreaterThanOrEqual(top)
  await button(page, 'Close').click()

  await page.getByRole('link', { name: 'Back' }).click()
  for (const name of ['Workout', 'Settings']) {
    const { y, height } = await box(tab(page, name))
    expect(y + height).toBeLessThanOrEqual(844 - bottom)
  }
  const above = await box(restTimer(page))
  expect(above.y + above.height).toBeLessThanOrEqual((await box(page.getByRole('navigation'))).y)
})

for (const [width, height] of [
  [390, 844],
  [320, 568],
]) {
  test(`keeps Done in reach and uncovered at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await restore(page, madeUpBackup(599))
    await page.goto('./#/workout/active')
    const done = doneButton(page, 2, LONG_NAME)
    await expect(done).toBeInViewport({ ratio: 1 })
    const place = await box(done)

    // The end of the page comes clear of the bar and the timer.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const last = await box(button(page, `Add set to ${LONG_NAME}`))
    expect(last.y + last.height).toBeLessThanOrEqual((await box(restTimer(page))).y)

    // Neither the rest timer nor a new best moves Done.
    await button(page, 'Skip rest').click()
    expect(await box(done)).toEqual(place)
    await button(page, 'Use 1122.5').click()
    await logSet(page, 2, LONG_NAME)
    await expect(page.getByText(/^New best/)).toBeVisible()
    expect(await box(doneButton(page, 3, LONG_NAME))).toEqual(place)
    await expect(page.getByRole('group', { name: `${LONG_NAME} set 3` })).toBeInViewport({ ratio: 1 })
  })

  test(`keeps Done above the keyboard at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await restore(page, madeUpBackup(599))
    await page.goto('./#/workout/active')
    const reps = field(page, `Reps, ${LONG_NAME} set 2`)
    await reps.click()
    // What a phone reports when its keyboard opens over the page.
    const visible = height - 260
    const reportHeight = (value: number) =>
      page.evaluate((value) => {
        Object.defineProperty(window.visualViewport, 'height', { value, configurable: true })
        window.visualViewport!.dispatchEvent(new Event('resize'))
      }, value)
    await reportHeight(visible)
    const done = await box(doneButton(page, 2, LONG_NAME))
    expect(done.y + done.height).toBeLessThanOrEqual(visible)
    const typing = await box(reps)
    expect(typing.y).toBeGreaterThanOrEqual(0)
    const bar = (await restTimer(page).isVisible()) ? await box(restTimer(page)) : done
    expect(typing.y + typing.height).toBeLessThanOrEqual(bar.y)

    await page.keyboard.type('9')
    await doneButton(page, 2, LONG_NAME).click()
    await expect(button(page, /^Set 2, done: .* × 9$/)).toBeVisible()
    await reportHeight(height)
    await expect(doneButton(page, 3, LONG_NAME)).toBeInViewport({ ratio: 1 })
  })
}

test('shows what became of a backup above the tabs on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('./#/settings')
  const clearOfTabs = async (message: Locator) => {
    await expect(message).toBeInViewport({ ratio: 1 })
    await expect
      .poll(async () => {
        const { y, height } = await box(message)
        return y + height - (await box(page.getByRole('navigation'))).y
      })
      .toBeLessThanOrEqual(0)
  }
  // As far as it takes to reach the button.
  const restoreButton = button(page, 'Restore from backup')
  const { y, height } = await box(restoreButton)
  const tabs = await box(page.getByRole('navigation'))
  await page.evaluate((by) => window.scrollBy(0, by), y + height - tabs.y)
  await page.getByLabel('Backup file').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not a backup'),
  })
  await clearOfTabs(page.getByRole('alert'))
  await restore(page, madeUpBackup())
  await clearOfTabs(page.getByText('Backup restored.'))
})

for (const [width, height] of [
  [390, 844],
  [320, 568],
]) {
  test(`logs a whole routine with Done alone at ${width} × ${height}`, async ({ page }) => {
    test.slow()
    await page.setViewportSize({ width, height })
    const backup = JSON.parse(madeUpBackup())
    const routine = [
      { exerciseId: 'press', name: 'Incline bench press', sets: 4, note: 'Close grip' },
      { exerciseId: 'row', name: 'Barbell row', sets: 4 },
      { exerciseId: 'plank', name: 'Plank', sets: 2 },
    ]
    backup.exercises = routine.map(({ exerciseId, name }) => ({
      id: exerciseId,
      name,
      muscle: 'Chest',
      custom: false,
      ...(exerciseId === 'plank' && { timed: true }),
    }))
    backup.routines = [
      {
        id: 'day-1',
        name: 'Day 1',
        items: routine.map(({ exerciseId, sets, note }) => ({ exerciseId, targetSets: sets, ...(note && { note }) })),
      },
    ]
    // Done before, so that the line with last time and the advice take their space.
    backup.workouts = backup.workouts.slice(-1).map((workout: object) => ({
      ...workout,
      name: 'Day 1',
      routineId: 'day-1',
      exercises: routine.map(({ exerciseId, sets, note }) => ({
        id: exerciseId,
        exerciseId,
        ...(note && { note }),
        sets: Array.from({ length: sets }, (_, i) => ({
          id: `${exerciseId}-${i}`,
          weight: exerciseId === 'plank' ? 0 : 135,
          unit: 'lb',
          reps: exerciseId === 'plank' ? 0 : 12,
          ...(exerciseId === 'plank' && { seconds: 60 }),
          done: true,
        })),
      })),
    }))
    await restore(page, JSON.stringify(backup))
    await tab(page, 'Workout').click()
    await button(page, 'Start Day 1').click()

    for (const [i, { name, sets }] of routine.entries()) {
      for (let set = 1; set <= sets; set++) {
        const done = doneButton(page, set, name)
        await expect(done).toBeInViewport({ ratio: 1 })
        const open = page.getByRole('group', { name: `${name} set ${set}` })
        await expect(open).toBeInViewport({ ratio: 1 })
        const resting = i > 0 || set > 1
        if (resting) await expect(restTimer(page)).toBeVisible()
        const end = (await box(resting ? restTimer(page) : done)).y
        const openBox = await box(open)
        expect(openBox.y + openBox.height).toBeLessThanOrEqual(end)
        if (height === 844) {
          // No set is out of view, nor was it scrolled there.
          expect(await page.evaluate(() => window.scrollY)).toBe(0)
          const allSets = await box(page.locator('.sets'))
          expect(allSets.y + allSets.height).toBeLessThanOrEqual(end)
        }
        await logSet(page, set, name)
      }
    }
    await settled(page)
    await button(page, 'Finish').click()
    await expect(page).toHaveURL(/#\/history\/.+\/summary$/)
    await expectPhoneLayout(page, 'summary')
    await toHistory(page)
    await expect(page.getByText(/ · 10 sets/)).toHaveCount(2)
  })
}

test('keeps the exercise name in view with the open set on a small phone, where both fit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const backup = JSON.parse(madeUpBackup(599).replaceAll(LONG_NAME, 'Incline bench press').replaceAll(LONG_NOTE, 'Close grip'))
  // Shorter numbers, so that no line wraps.
  for (const workout of backup.workouts) for (const set of workout.exercises[0].sets) set.weight = 135
  const active = backup.workouts.at(-1)
  // With a note too they do not fit during a rest. The row above Done still shows the name.
  delete active.exercises[0].note
  active.exercises[0].sets[0].done = false
  delete active.restEndsAt
  await restore(page, JSON.stringify(backup))
  await page.goto('./#/workout/active')
  const name = heading(page, 'Incline bench press')
  const openSet = (set: number) => page.getByRole('group', { name: `Incline bench press set ${set}` })
  const bothInView = async (set: number) => {
    await expect(name).toBeInViewport({ ratio: 1 })
    await expect(openSet(set)).toBeInViewport({ ratio: 1 })
    const top = (await restTimer(page).isVisible()) ? restTimer(page) : doneButton(page, set, 'Incline bench press')
    const { y, height } = await box(openSet(set))
    expect(y + height).toBeLessThanOrEqual((await box(top)).y)
  }
  await bothInView(1)

  // Back to the name also after scrolling away from it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await logSet(page, 1, 'Incline bench press')
  await expect(restTimer(page)).toBeVisible()
  await bothInView(2)

  // They no longer fit, and the set matters more.
  await logSet(page, 2, 'Incline bench press')
  await expect(openSet(3)).toBeInViewport({ ratio: 1 })
  const { y, height } = await box(openSet(3))
  expect(y + height).toBeLessThanOrEqual((await box(restTimer(page))).y)
})

test('a double tap on the last Done leaves the next exercise alone', async ({ page }) => {
  await restore(page, madeUpBackup(599))
  await page.goto('./#/workout/active')
  await logSet(page, 2, LONG_NAME)
  await settled(page)
  const { x, y, width, height } = await box(doneButton(page, 3, LONG_NAME))
  for (const pause of [200, 700]) {
    await page.touchscreen.tap(x + width / 2, y + height / 2)
    await page.waitForTimeout(pause)
  }
  await expect(heading(page, 'Plank')).toBeVisible()
  await expect(doneButton(page, 1, 'Plank')).toBeVisible()
})

test.describe('a double tap in the list or on a set', () => {
  const twoDone = () => {
    const backup = JSON.parse(madeUpBackup(599))
    const active = backup.workouts.at(-1)
    for (const exercise of active.exercises) for (const set of exercise.sets) set.done = true
    return JSON.stringify(backup)
  }

  const storedActive = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<{ status: string; exercises: { sets: { done: boolean }[] }[] }>((done) => {
          const opening = indexedDB.open('workout-tracker')
          opening.onsuccess = () => {
            const reading = opening.result.transaction('workouts').objectStore('workouts').get('active')
            reading.onsuccess = () => {
              opening.result.close()
              done(reading.result)
            }
          }
        }),
    )

  /** Makes every save wait for this long, as on a busy phone. */
  const delaySaves = (page: Page, ms: number) =>
    page.evaluate(
      (ms) =>
        new Promise<void>((started) => {
          const opening = indexedDB.open('workout-tracker')
          opening.onsuccess = () => {
            const store = opening.result.transaction('workouts', 'readwrite').objectStore('workouts')
            const end = performance.now() + ms
            const hold = () => {
              if (performance.now() > end) return opening.result.close()
              store.count().onsuccess = hold
            }
            hold()
            started()
          }
        }),
      ms,
    )

  for (const gap of [800, 1000]) {
    test(`on Finish in the list only asks, ${gap} ms apart and saving for 700 ms`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 })
      // Long enough to scroll: a question at the lower edge moves up under the finger when it takes the focus.
      const backup = JSON.parse(madeUpBackup(599))
      const { exercises } = backup.workouts.at(-1)
      const plank = exercises.at(-1)
      for (let i = 1; i <= 4; i++) {
        const sets = plank.sets.map((s: { id: string }) => ({ ...s, id: `${s.id}-${i}` }))
        exercises.push({ ...plank, id: `${plank.id}-${i}`, sets })
      }
      await restore(page, JSON.stringify(backup))
      for (const [across, down] of [0.25, 0.75].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [x, y]))) {
        await page.goto('./#/workout/active')
        await openList(page)
        await button(page, 'Finish').evaluate((finish) => finish.scrollIntoView({ block: 'end' }))
        const { x, y, width, height } = await box(button(page, 'Finish'))
        await delaySaves(page, 700)
        for (const pause of [gap, 300]) {
          await page.touchscreen.tap(x + width * across, y + height * down)
          await page.waitForTimeout(pause)
        }
        await expect(button(page, 'Finish workout')).toBeVisible()
        expect((await storedActive(page)).status).toBe('active')
        await page.goto('./#/workout')
        await settled(page)
      }
    })
  }

  // The last one comes just after a slow save has moved the page.
  for (const [gap, delay] of [
    [120, 0],
    [250, 0],
    [800, 700],
  ]) {
    test(`removes only the exercise, ${gap} ms apart and saving for ${delay} ms`, async ({ page }) => {
      await restore(page, twoDone())
      await page.goto('./#/workout/active')
      await openList(page)
      for (const name of [LONG_NAME, 'Plank']) {
        await button(page, `Remove ${name}`).click()
        await settled(page)
        if (delay) await delaySaves(page, delay)
        await doubleTap(page, button(page, 'Yes, remove'), gap)
        await expect(button(page, `Remove ${name}`)).toBeHidden()
        await expect(button(page, 'Discard workout')).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(1)
      }
      expect(await storedActive(page)).toMatchObject({ status: 'active', exercises: [] })
    })

    test(`removes only the done set, ${gap} ms apart and saving for ${delay} ms`, async ({ page }) => {
      await restore(page, twoDone())
      await page.goto('./#/workout/active')
      await openList(page)
      await button(page, /^Single-arm/).click()
      for (const left of [2, 1, 0]) {
        await settled(page)
        await doneLine(page, 1).click()
        await button(page, `Remove ${LONG_NAME} set 1`).click()
        await settled(page)
        if (delay) await delaySaves(page, delay)
        await doubleTap(page, button(page, 'Yes, remove'), gap)
        await expect(heading(page, LONG_NAME)).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page.getByRole('group', { name: /set \d/ })).toHaveCount(0)
        const { status, exercises } = await storedActive(page)
        expect(status).toBe('active')
        expect(exercises.map((e) => e.sets.length)).toEqual([left, 2])
      }
    })

    test(`removes only an exercise with nothing done, ${gap} ms apart and saving for ${delay} ms`, async ({ page }) => {
      await restore(page, madeUpBackup(599))
      await page.goto('./#/workout/active')
      await openList(page)
      if (delay) await delaySaves(page, delay)
      await doubleTap(page, button(page, 'Remove Plank'), gap)
      await expect(button(page, 'Remove Plank')).toBeHidden()
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await expect(button(page, 'Discard workout')).toBeVisible()
      expect((await storedActive(page)).exercises).toHaveLength(1)
    })
  }
})

for (const gap of [120, 250]) {
  // One set of the made-up workout is done, four are not.
  for (const [opener, keep] of [
    ['Discard workout', 'Keep going'],
    ['Finish', 'Keep going'],
    ['Remove Squat', 'Keep exercise'],
  ]) {
    test(`a double tap on ${opener} in the list only asks, ${gap} ms apart`, async ({ page }) => {
      // With a short name, the question about an exercise has an answer where its button was.
      await restore(page, madeUpBackup(599).replaceAll(LONG_NAME, 'Squat'))
      await page.goto('./#/workout/active')
      await openList(page)
      for (const [across, down] of [0.25, 0.5, 0.75].flatMap((x) => [0.05, 0.5, 0.95].map((y) => [x, y]))) {
        const { x, y, width, height } = await box(button(page, opener))
        for (const pause of [gap, 600]) {
          await page.touchscreen.tap(x + width * across, y + height * down)
          await page.waitForTimeout(pause)
        }
        await expect(button(page, keep), `${across} across, ${down} down`).toBeVisible()
        await button(page, keep).tap()
        await settled(page)
      }
      // What comes under the answer is left alone too: it would ask again.
      await button(page, opener).tap()
      await settled(page)
      await doubleTap(page, button(page, keep), gap)
      await expect(button(page, opener)).toBeVisible()
      await expect(button(page, keep)).toBeHidden()
    })
  }
}

for (const gap of [120, 250]) {
  test(`a double tap on a delete button only asks, ${gap} ms apart`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await restore(page, madeUpBackup())
    for (const [path, opener, keep] of [
      ['history/finished-3', 'Delete workout', 'Keep workout'],
      ['routine/upper', 'Delete routine', 'Keep routine'],
    ]) {
      // Every place on the button, because an answer comes up under only a part of it.
      for (const [across, down] of [0.25, 0.75].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [x, y]))) {
        await page.goto('./#/history')
        await page.goto(`./#/${path}`)
        await button(page, opener).scrollIntoViewIfNeeded()
        const { x, y, width, height } = await box(button(page, opener))
        for (const pause of [gap, 100]) {
          await page.touchscreen.tap(x + width * across, y + height * down)
          await page.waitForTimeout(pause)
        }
        await expect(button(page, keep)).toBeVisible()
      }
    }
    await answer(page, 'Yes, delete')
    await expect(heading(page, 'Workout')).toBeVisible()
    await expect(page.getByText('No routines yet', { exact: false })).toBeVisible()
  })
}

for (const gap of [120, 250]) {
  test(`a double tap on Remove in the routine editor removes one exercise, ${gap} ms apart`, async ({ page }) => {
    await page.goto('./#/routine/new')
    for (let i = 0; i < 3; i++) {
      // A tap in the place of the one before it is ignored for a moment.
      await settled(page)
      await pickExercise(page, 'Add exercise', 'Bench press')
    }
    const removes = button(page, /^Remove /)
    await expect(removes).toHaveCount(3)
    await settled(page)
    // The next card's Remove comes up in the same place.
    await doubleTap(page, button(page, 'Remove Bench press'), gap)
    await expect(removes).toHaveCount(2)
  })
}

for (const gap of [120, 250]) {
  test(`double taps in the editor of a past workout act once, ${gap} ms apart`, async ({ page }) => {
    await restore(page, madeUpBackup())
    const lines = button(page, /^Set \d: /)
    await page.goto('./#/history/finished-3')
    await doubleTap(page, page.getByRole('link', { name: 'Edit workout' }), gap)
    await expect(heading(page, 'Edit workout')).toBeVisible()
    await expect(lines).toHaveCount(5)

    await button(page, `Add set to ${LONG_NAME}`).scrollIntoViewIfNeeded()
    await doubleTap(page, button(page, `Add set to ${LONG_NAME}`), gap)
    // The new one is open.
    await expect(button(page, /^Remove .* set \d$/)).toHaveAccessibleName(`Remove ${LONG_NAME} set 4`)
    await expect(lines).toHaveCount(5)

    await doubleTap(page, button(page, `Remove ${LONG_NAME} set 4`), gap)
    await expect(lines).toHaveCount(5)
    await doubleTap(page, button(page, `Remove exercise ${LONG_NAME}`), gap)
    await expect(button(page, 'Keep exercise')).toBeVisible()
    await doubleTap(page, button(page, 'Yes, remove'), gap)
    await expect(page.getByRole('region', { name: 'Plank' })).toBeVisible()
    await expect(lines).toHaveCount(2)

    await doubleTap(page, button(page, 'Save'), gap)
    await expect(heading(page, 'Edit workout')).toHaveCount(0)
    await expect(button(page, 'Delete workout')).toBeVisible()
  })
}
