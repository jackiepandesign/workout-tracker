import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { exportBackup } from '../data/backup'
import { db } from '../data/db'
import { ensureSeeded, saveRoutine, saveSettings, startWorkout } from '../data/store'
import { answerable } from '../test/answerable'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeded()
})

afterEach(() => {
  vi.restoreAllMocks()
  delete (navigator as Partial<Navigator>).share
  delete (navigator as Partial<Navigator>).canShare
})

async function open() {
  window.location.hash = '/settings'
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole('button', { name: 'Pounds (lb)' })
  return user
}

const settings = async () => (await db.settings.get('settings'))!
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('preferences', () => {
  it('saves the unit at once', async () => {
    const user = await open()
    expect(button('Pounds (lb)')).toHaveAttribute('aria-pressed', 'true')
    await user.click(button('Kilograms (kg)'))

    expect(button('Kilograms (kg)')).toHaveAttribute('aria-pressed', 'true')
    expect(button('Pounds (lb)')).toHaveAttribute('aria-pressed', 'false')
    await vi.waitFor(async () => expect((await settings()).unit).toBe('kg'))
  })

  it('keeps the screen on while logging unless turned off', async () => {
    Object.defineProperty(navigator, 'wakeLock', { value: {}, configurable: true })
    try {
      const user = await open()
      const box = screen.getByRole('checkbox', { name: 'Keep screen on while logging' })
      expect(box).toBeChecked()
      await user.click(box)
      expect(box).not.toBeChecked()
      await vi.waitFor(async () => expect((await settings()).keepAwake).toBe(false))
    } finally {
      delete (navigator as { wakeLock?: unknown }).wakeLock
    }
  })

  it('explains when the phone cannot keep the screen on', async () => {
    await open()
    const box = screen.getByRole('checkbox', { name: 'Keep screen on while logging' })
    expect(box).toBeDisabled()
    expect(box).not.toBeChecked()
    expect(box).toHaveAccessibleDescription(/does not let an app keep the screen on/)
  })

  it('steps the rest by 15 seconds', async () => {
    const user = await open()
    expect(screen.getByText('1:30')).toBeVisible()
    await user.click(button('More rest'))
    await user.click(button('More rest'))
    expect(screen.getByText('2:00')).toBeVisible()
    await user.click(button('Less rest'))

    expect(screen.getByText('1:45')).toBeVisible()
    await vi.waitFor(async () => expect((await settings()).restSeconds).toBe(105))
  })

  it.each([
    [15, '0:15', 'Less rest'],
    [600, '10:00', 'More rest'],
  ])('stops at %i seconds', async (restSeconds, shown, name) => {
    await saveSettings({ restSeconds })
    await open()

    expect(await screen.findByText(shown)).toBeVisible()
    expect(button(name)).toBeDisabled()
  })

  it('says when a change could not be saved and shows the stored value', async () => {
    const user = await open()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db.settings, 'put').mockRejectedValue(new Error('full'))
    await user.click(button('Kilograms (kg)'))

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(button('Pounds (lb)')).toHaveAttribute('aria-pressed', 'true')
  })

  it('says where the data lives', async () => {
    await open()
    expect(screen.getByText(/only on this device/i)).toHaveTextContent(/clearing browser data erases it/i)
    expect(screen.getByText(/on iphone/i)).toHaveTextContent(/home screen.*before logging anything/i)
  })
})

/** Catches the download link's click, which jsdom cannot follow. */
function catchDownload() {
  const downloads: string[] = []
  URL.createObjectURL = vi.fn(() => 'blob:backup')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download)
  })
  return downloads
}

function shareWith(share: () => Promise<void>, canShare = true) {
  const spy = vi.fn(share)
  Object.assign(navigator, { share: spy, canShare: () => canShare })
  return spy
}

const NAME = /^workout-backup-\d{4}-\d\d-\d\d\.json$/

describe('export', () => {
  it('downloads the file when it cannot be shared', async () => {
    const downloads = catchDownload()
    const share = shareWith(async () => {}, false)
    const user = await open()
    await user.click(button('Export backup'))

    await vi.waitFor(() => expect(downloads).toEqual([expect.stringMatching(NAME)]))
    expect(share).not.toHaveBeenCalled()
  })

  it('shares the file where it can', async () => {
    const downloads = catchDownload()
    const share = shareWith(async () => {})
    const user = await open()
    await user.click(button('Export backup'))

    await vi.waitFor(() => expect(share).toHaveBeenCalled())
    const [{ files }] = share.mock.calls[0] as unknown as [{ files: File[] }]
    expect(files[0].name).toMatch(NAME)
    expect(await files[0].text()).toBe(await exportBackup())
    expect(downloads).toEqual([])
  })

  it('does nothing more when the user cancels the share sheet', async () => {
    const downloads = catchDownload()
    const share = shareWith(() => Promise.reject(new DOMException('cancelled', 'AbortError')))
    const user = await open()
    await user.click(button('Export backup'))

    await vi.waitFor(() => expect(share).toHaveBeenCalled())
    await act(async () => {})
    expect(downloads).toEqual([])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('downloads when sharing fails', async () => {
    const downloads = catchDownload()
    shareWith(() => Promise.reject(new DOMException('no', 'NotAllowedError')))
    const user = await open()
    await user.click(button('Export backup'))

    await vi.waitFor(() => expect(downloads).toHaveLength(1))
  })
})

describe('spreadsheet', () => {
  it('shares the finished workouts as CSV', async () => {
    await db.workouts.put({
      id: 'w', name: 'Push', status: 'finished', startedAt: Date.now() - 60_000, finishedAt: Date.now(),
      exercises: [{ id: 'e', exerciseId: 'bench-press', sets: [{ id: 's', weight: 100, unit: 'lb', reps: 5, done: true }] }],
    })
    const share = shareWith(async () => {})
    const user = await open()
    await user.click(button('Export CSV'))
    await vi.waitFor(() => expect(share).toHaveBeenCalled())
    const [{ files }] = share.mock.calls[0] as unknown as [{ files: File[] }]
    expect(files[0].name).toMatch(/^workouts-\d{4}-\d\d-\d\d\.csv$/)
    expect(await files[0].text()).toContain('Push,Bench press,Chest,1,100,lb,5,,')
  })

  it('says so when there is nothing to export', async () => {
    const share = shareWith(async () => {})
    const user = await open()
    await user.click(button('Export CSV'))
    expect(await screen.findByText('There are no finished workouts to export yet.')).toBeVisible()
    expect(share).not.toHaveBeenCalled()
  })
})

describe('restore', () => {
  /** A backup with one routine and one workout, taken and then deleted from the app. */
  async function backup() {
    await saveRoutine({ id: 'push', name: 'Push day', items: [{ exerciseId: 'dip', targetSets: 3 }] })
    await startWorkout('push')
    const json = await exportBackup()
    await db.routines.clear()
    await db.workouts.clear()
    return new File([json], 'workout-backup-2026-12-30.json', { type: 'application/json' })
  }

  const picker = () => screen.getByLabelText<HTMLInputElement>('Backup file')

  it('accepts json and plain text files', async () => {
    await open()
    expect(picker()).toHaveAttribute('accept', 'application/json,.json,text/plain')
  })

  it('says what the file holds and changes nothing until confirmed', async () => {
    const file = await backup()
    const user = await open()
    await user.upload(picker(), file)

    const question = await screen.findByRole('group', { name: /replaces everything now in the app/i })
    expect(question).toHaveTextContent('1 workout and 1 routine')
    expect(await db.routines.count()).toBe(0)

    await user.click(await answerable('Cancel'))
    expect(await db.routines.count()).toBe(0)
    expect(button('Restore from backup')).toBeVisible()
  })

  it('restores once confirmed', async () => {
    const file = await backup()
    const user = await open()
    await user.upload(picker(), file)
    await user.click(await answerable('Replace everything'))

    expect(await screen.findByText('Backup restored.')).toBeVisible()
    expect(await db.routines.count()).toBe(1)
    expect(await db.workouts.count()).toBe(1)
  })

  it('explains a wrong file and reads the same one again', async () => {
    const user = await open()
    const read = vi.spyOn(File.prototype, 'text')
    const file = new File(['nonsense'], 'notes.json', { type: 'application/json' })
    await user.upload(picker(), file)

    expect(await screen.findByRole('alert')).toHaveTextContent("This file isn't a Workout Tracker backup.")
    expect(picker().value).toBe('')
    await user.upload(picker(), file)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('button', { name: 'Replace everything' })).not.toBeInTheDocument()
  })

  it('says the data is unchanged when restoring fails', async () => {
    const file = await backup()
    const user = await open()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await user.upload(picker(), file)
    const confirm = await answerable('Replace everything')
    vi.spyOn(db.workouts, 'bulkAdd').mockRejectedValue(new Error('full'))
    await user.click(confirm)

    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed')
    expect(await db.routines.count()).toBe(0)
  })
})
