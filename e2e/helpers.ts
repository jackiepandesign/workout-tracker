import { expect, type Page } from '@playwright/test'

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
export const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
export const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, exact: true })
export const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })
export const restTimer = (page: Page) => page.getByRole('region', { name: 'Rest timer' })
export const updateMessage = (page: Page) => page.getByText('A new version is ready.')

export async function type(page: Page, name: string, value: string) {
  await field(page, name).fill(value)
  await field(page, name).press('Enter')
}

// The button at the bottom ignores taps for half a second after it has changed, and so does the whole screen after
// moving on by itself.
export const settled = (page: Page) => page.waitForTimeout(600)

export const doneButton = (page: Page, set: number, exercise: string) => button(page, `Done · set ${set}, ${exercise}`)
export const doneLine = (page: Page, set: number) => button(page, new RegExp(`^Set ${set}, done: `))

/** Marks the set that is open done. */
export async function logSet(page: Page, set: number, exercise: string) {
  await settled(page)
  await doneButton(page, set, exercise).click()
  await expect(doneButton(page, set, exercise)).toBeHidden()
}

/** Answers a question, which ignores taps just after it has come up. */
export async function answer(page: Page, name: string) {
  await expect(button(page, name)).toBeVisible()
  await settled(page)
  await button(page, name).click()
}

export const serviceWorkerReady = (page: Page) =>
  page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready
    if (active!.state === 'activated') return
    await new Promise((done) => active!.addEventListener('statechange', done, { once: true }))
  })

/** What the browser reports when the app comes back from the background. */
export const returnToApp = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

/**
 * Waits until a new version is installed and waits for the app to be reloaded or closed. The page must have been
 * loaded with a version installed, or the new one does not wait. Not with waitForFunction, which takes the promise of
 * an async function for a yes.
 */
export const newVersionWaits = (page: Page) =>
  expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state)).toBe('installed')

export function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}
