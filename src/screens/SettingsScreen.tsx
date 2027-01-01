import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState, type ChangeEvent } from 'react'
import Question from '../components/Question'
import SaveError from '../components/SaveError'
import { useSaved } from '../components/useSaved'
import { backupFileName, exportBackup, importBackup, parseBackup } from '../data/backup'
import { readSettings, saveSettings } from '../data/store'
import { clockLabel, plural } from '../domain/labels'
import type { Settings, Unit } from '../types'
import { canKeepAwake } from '../useWakeLock'

const UNITS: { unit: Unit; label: string }[] = [
  { unit: 'lb', label: 'Pounds (lb)' },
  { unit: 'kg', label: 'Kilograms (kg)' },
]
const REST_STEP = 15
const MIN_REST = 15
const MAX_REST = 600
// The iOS file picker can grey out .json files when asked for less.
const ACCEPT = 'application/json,.json,text/plain'

export default function SettingsScreen() {
  const settings = useLiveQuery(readSettings)

  return (
    <>
      <h1 className="page-title">Settings</h1>
      {/* Nothing until loaded, so that the defaults never flash up in place of the saved choices. */}
      {settings && <Preferences settings={settings} />}
      <Backup />
      <section className="card" aria-labelledby="data-title">
        <h2 id="data-title" className="section-title">
          Your data
        </h2>
        <p>Your workouts are saved only on this device. Clearing browser data erases it all.</p>
        <p>
          On iPhone, the home screen app and Safari keep separate data, so add the app to your home screen before
          logging anything.
        </p>
      </section>
    </>
  )
}

function Preferences({ settings }: { settings: Settings }) {
  const [failed, setFailed] = useState(false)

  async function save(patch: Partial<Settings>) {
    try {
      await saveSettings(patch)
      setFailed(false)
      return true
    } catch (e) {
      console.error(e)
      setFailed(true)
      return false
    }
  }

  const [unit, setUnit] = useSaved(settings.unit, (unit) => save({ unit }))
  const [rest, setRest] = useSaved(settings.restSeconds, (restSeconds) => save({ restSeconds }))
  const [keepAwake, setKeepAwake] = useSaved(settings.keepAwake !== false, (keepAwake) => save({ keepAwake }))
  const changeRest = (by: number) => setRest(Math.min(MAX_REST, Math.max(MIN_REST, rest + by)))

  return (
    <>
      {failed && <SaveError onDismiss={() => setFailed(false)} />}
      <section className="group" aria-labelledby="units-title">
        <h2 id="units-title" className="section-title">
          Units
        </h2>
        <div className="actions">
          {UNITS.map((option) => (
            <button
              key={option.unit}
              type="button"
              className={option.unit === unit ? 'btn btn-primary' : 'btn'}
              aria-pressed={option.unit === unit}
              onClick={() => setUnit(option.unit)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>
      <section className="group" aria-labelledby="rest-title">
        <h2 id="rest-title" className="section-title">
          Rest between sets
        </h2>
        <div className="row">
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Less rest"
            disabled={rest <= MIN_REST}
            onClick={() => changeRest(-REST_STEP)}
          >
            −
          </button>
          <span className="count" aria-live="polite">
            {clockLabel(rest)}
          </span>
          <button
            type="button"
            className="btn btn-icon"
            aria-label="More rest"
            disabled={rest >= MAX_REST}
            onClick={() => changeRest(REST_STEP)}
          >
            +
          </button>
        </div>
      </section>
      <section className="group" aria-labelledby="screen-title">
        <h2 id="screen-title" className="section-title">
          Screen
        </h2>
        <div>
          <label className="check">
            <input
              type="checkbox"
              aria-describedby={canKeepAwake() ? undefined : 'awake-hint'}
              disabled={!canKeepAwake()}
              checked={keepAwake && canKeepAwake()}
              onChange={(e) => setKeepAwake(e.target.checked)}
            />
            Keep screen on while logging
          </label>
          {!canKeepAwake() && (
            <p id="awake-hint" className="muted">
              This phone or browser does not let an app keep the screen on. You can set a longer time before it locks in
              the phone's own settings.
            </p>
          )}
        </div>
      </section>
    </>
  )
}

/** Opens the share sheet where the file can be shared, and downloads it everywhere else. */
async function exportFile() {
  const name = backupFileName()
  const file = new File([await exportBackup()], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] })
    } catch (e) {
      // The user closed the share sheet.
      if ((e as Error).name === 'AbortError') return
      console.error(e)
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  // Not at once: the browser may not have read the file yet.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** "1 workout and 2 routines". */
function contents(json: string): string {
  const { workouts, routines } = parseBackup(json)
  return `${plural(workouts.length, 'workout', 'workouts')} and ${plural(routines.length, 'routine', 'routines')}`
}

/** The message comes up below the button, where the tabs may cover it. */
function scrollToMessage(message: HTMLElement | null) {
  // jsdom has no scrollIntoView.
  message?.scrollIntoView?.({ block: 'nearest' })
}

function Backup() {
  const picker = useRef<HTMLInputElement>(null)
  // A file that passed the checks and waits for the user to confirm.
  const [chosen, setChosen] = useState<{ json: string; contents: string }>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function reset() {
    setChosen(undefined)
    setError('')
    setNotice('')
  }

  async function exportTapped() {
    setError('')
    setNotice('')
    try {
      await exportFile()
    } catch (e) {
      console.error(e)
      setError('The backup could not be made. Try again.')
    }
  }

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    reset()
    try {
      let json: string
      try {
        json = await file.text()
      } catch (e) {
        console.error(e)
        throw new Error('That file could not be read. Try again.')
      }
      setChosen({ json, contents: contents(json) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      // So that choosing the same file again is noticed.
      input.value = ''
    }
  }

  async function restore(json: string) {
    reset()
    try {
      await importBackup(json)
      setNotice('Backup restored.')
    } catch (e) {
      console.error(e)
      setError('The backup could not be restored. Nothing was changed.')
    }
  }

  return (
    <section className="group" aria-labelledby="backup-title">
      <h2 id="backup-title" className="section-title">
        Backup
      </h2>
      <p className="muted">Save a copy of everything to a file now and then, and keep it somewhere else.</p>
      <button type="button" className="btn btn-block" onClick={exportTapped}>
        Export backup
      </button>
      {chosen ? (
        <Question
          text={`This backup holds ${chosen.contents}. Restoring it replaces everything now in the app.`}
          confirm="Replace everything"
          cancel="Cancel"
          danger
          onConfirm={() => restore(chosen.json)}
          onCancel={reset}
        />
      ) : (
        <button type="button" className="btn btn-block" onClick={() => picker.current!.click()}>
          Restore from backup
        </button>
      )}
      <input ref={picker} type="file" accept={ACCEPT} aria-label="Backup file" hidden onChange={choose} />
      {error && (
        // The key, so that it also scrolls to a message that takes the place of another.
        <p key={error} ref={scrollToMessage} className="error" role="alert">
          {error}
        </p>
      )}
      {/* Always present, so that screen readers announce the text when it appears. */}
      <p role="status">{notice && <span ref={scrollToMessage}>{notice}</span>}</p>
    </section>
  )
}
