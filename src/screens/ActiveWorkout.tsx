import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { unlockBeep } from '../components/beep'
import { DOUBLE_TAP_MS, ignoreDoubleTap, ignoreTaps } from '../components/doubleTap'
import Elapsed from '../components/Elapsed'
import ExerciseCard, { type Actions } from '../components/ExerciseCard'
import ExerciseList from '../components/ExerciseList'
import ExercisePicker from '../components/ExercisePicker'
import Question from '../components/Question'
import SaveError from '../components/SaveError'
import { saveTyping } from '../components/saveTyping'
import { trackSave, useSaved } from '../components/useSaved'
import { db } from '../data/db'
import {
  activeWorkout,
  addExercise,
  completeSet,
  deleteWorkout,
  finish,
  finishedWorkouts,
  readSettings,
  removeExercise,
  setCurrent,
  swapExercise,
  updateSet,
} from '../data/store'
import { rememberEdit, type Edit } from '../data/unsavedEdits'
import { beatsBest } from '../domain/coach'
import { exerciseLabels, plural, setLabel, timeOfSet } from '../domain/labels'
import { sessions } from '../domain/stats'
import { convert } from '../domain/units'
import { countSets, isTimed, nextWithSetsLeft } from '../domain/workout'
import { navigate } from '../router'
import type { Exercise, Settings, StoredWorkout } from '../types'
import { useKeyboardInset } from '../useKeyboardInset'
import { useWakeLock } from '../useWakeLock'
import WorkoutHome from './WorkoutHome'

export default function ActiveWorkout() {
  const data = useLiveQuery(async () => ({
    workout: await activeWorkout(),
    settings: await readSettings(),
    exercises: new Map((await db.exercises.toArray()).map((e) => [e.id, e])),
  }))
  // Read once, not live: history cannot change on this screen, and reading it on every tap would be slow.
  const [finished, setFinished] = useState<StoredWorkout[]>()
  // Set while finishing or discarding, so that the home screen does not flash up before the next screen.
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    finishedWorkouts().then(setFinished, (e) => {
      // Logging works without advice.
      console.error(e)
      setFinished([])
    })
  }, [])

  if (!data || !finished) return null
  if (data.workout) {
    return (
      <Logger
        key={data.workout.id}
        workout={data.workout}
        finished={finished}
        settings={data.settings}
        exercises={data.exercises}
        onLeaving={setLeaving}
      />
    )
  }
  return leaving ? null : <WorkoutHome />
}

/** The button at the bottom. The key names what it acts on. */
interface MainAction {
  key: string
  text: string
  /** Starts with the text, so that it can also be found by voice. */
  label?: string
  plain?: boolean
  run: () => void
}

function Logger({
  workout,
  finished,
  settings,
  exercises,
  onLeaving,
}: {
  workout: StoredWorkout
  finished: StoredWorkout[]
  settings: Settings
  exercises: Map<string, Exercise>
  onLeaving: (leaving: boolean) => void
}) {
  const [listOpen, setListOpen] = useState(false)
  const [picking, setPicking] = useState<'add' | { swap: string; label: string }>()
  const [asking, setAsking] = useState<'finish' | 'discard'>()
  const [failed, setFailed] = useState<string[]>([])
  const { unit } = settings
  const labels = exerciseLabels(
    workout.exercises.map((e) => e.exerciseId),
    new Map(Array.from(exercises.values(), (e) => [e.id, e.name])),
  )
  const labelOf = (id: string) => labels[workout.exercises.findIndex((e) => e.id === id)]
  const { done, notDone } = countSets(workout.exercises)

  useWakeLock(settings.keepAwake !== false)
  useKeyboardInset()

  // Changes are saved one at a time in the order of the taps. Settles when the latest one is saved.
  const saved = useRef(Promise.resolve(true))
  // Failed changes of a weight, reps or note that no Done or Finish has been held back for yet.
  const failedEdits = useRef(new Set<string>())
  const lastRemoval = useRef(-Infinity)

  const save: Actions['save'] = (key, change) => {
    saved.current = saved.current.then(change).then(
      () => {
        setFailed((keys) => keys.filter((k) => k !== key))
        return true
      },
      (e) => {
        console.error(e)
        setFailed((keys) => [...keys.filter((k) => k !== key), key])
        return false
      },
    )
    return trackSave(saved.current)
  }

  function saveEdit(key: string, edit: Edit) {
    // At once, and not when its turn comes, because the page may be closing.
    const change = rememberEdit(edit)
    return save(key, async () => {
      failedEdits.current.add(key)
      await change()
      failedEdits.current.delete(key)
    })
  }

  const editSet: Actions['editSet'] = (setId, patch) =>
    saveEdit(`${setId} ${Object.keys(patch)}`, { workoutId: workout.id, id: setId, set: patch })

  const editNote: Actions['editNote'] = (id, note) =>
    saveEdit(`${id} note`, { workoutId: workout.id, id, note })

  /**
   * True if an edit has failed, of one set or of any. Asking clears it: the action is held back once, and with
   * the message and the old number on screen the user can go on by tapping again.
   */
  function takeFailedEdit(setId = ''): boolean {
    const keys = [...failedEdits.current].filter((key) => key.startsWith(setId))
    for (const key of keys) failedEdits.current.delete(key)
    return keys.length > 0
  }

  // The exercise to show when none is stored, as in a workout from version 1. Fixed, so that undoing a set of an
  // earlier exercise does not move there.
  const [fallbackId, setFallbackId] = useState(
    () => (nextWithSetsLeft(workout.exercises) ?? workout.exercises.at(-1))?.id,
  )
  const [shownId, setShownId] = useSaved(workout.currentId ?? fallbackId, (id) =>
    save('current exercise', () => setCurrent(workout.id, id!)),
  )
  const find = (id?: string) => workout.exercises.find((e) => e.id === id)
  const current =
    find(shownId) ?? find(fallbackId) ?? nextWithSetsLeft(workout.exercises) ?? workout.exercises.at(-1)
  const index = current ? workout.exercises.indexOf(current) : -1

  // The set the user opened by tapping it. One that was not done then closes once it is.
  const [opened, setOpened] = useState<{ id: string; wasDone: boolean }>()
  const openSet =
    current?.sets.find((s) => s.id === opened?.id && (opened.wasDone || !s.done)) ?? current?.sets.find((s) => !s.done)

  // The latest set marked done, which may be a new best.
  const [latestId, setLatestId] = useState<string>()

  // Whether the user asked for the exercise now shown. If not, the screen has moved on by itself.
  const askedToMove = useRef(false)
  const lastShown = useRef(current?.id)
  useLayoutEffect(() => {
    if (lastShown.current === current?.id) return
    lastShown.current = current?.id
    document.documentElement.scrollTop = 0
    if (!askedToMove.current) ignoreTaps()
    askedToMove.current = false
  }, [current?.id])

  // Whether the user opened the set now open by tapping its line.
  const choseSet = useRef(false)
  useLayoutEffect(() => {
    const open = document.querySelector<HTMLElement>('.set-open')
    open?.scrollIntoView?.({ block: 'nearest' })
    // The line that had the focus is gone.
    if (choseSet.current) open?.focus({ preventScroll: true })
  }, [openSet?.id])

  function show(id: string) {
    askedToMove.current = true
    setOpened(undefined)
    setShownId(id)
  }

  /** Not after a failed edit, because the message and the old number should be seen first. */
  async function moveTo(id: string) {
    if (await typingSaved()) show(id)
  }

  function markDone(setId: string) {
    const restEndsAt = Date.now() + settings.restSeconds * 1000
    saveTyping()
    unlockBeep()
    askedToMove.current = false
    setOpened({ id: setId, wasDone: false })
    setLatestId(setId)
    save(`${setId} done`, async () => {
      if (!takeFailedEdit(setId)) await completeSet(workout.id, setId, restEndsAt)
    })
  }

  function undoSet(setId: string) {
    saveTyping()
    save(`${setId} done`, () => updateSet(workout.id, setId, { done: false }))
  }

  const remove: Actions['remove'] = (key, change) => {
    const now = performance.now()
    if (now - lastRemoval.current <= DOUBLE_TAP_MS) return
    lastRemoval.current = now
    save(key, change)
  }

  function leave(path: string, change: () => Promise<unknown>) {
    return save('leave', async () => {
      onLeaving(true)
      try {
        // False means there was nothing to finish; the workout is still here.
        if ((await change()) !== false) return navigate(path)
      } catch (e) {
        onLeaving(false)
        throw e
      }
      onLeaving(false)
    })
  }

  const finishNow = () => leave('/history', () => finish(workout.id))
  const discard = () => leave('/workout', () => deleteWorkout(workout.id))

  /** Saves what is being typed and waits for all changes. False if an edit was lost. */
  async function typingSaved(): Promise<boolean> {
    saveTyping()
    await saved.current
    return !takeFailedEdit()
  }

  // Not opened after a failed edit, because the picker would cover the message.
  async function openSwap(id: string, label: string) {
    if (await typingSaved()) setPicking({ swap: id, label })
  }

  async function openList() {
    if (await typingSaved()) setListOpen(true)
  }

  function closeList() {
    setListOpen(false)
    setAsking(undefined)
  }

  function pick(exerciseId: string) {
    setPicking(undefined)
    askedToMove.current = true
    if (typeof picking === 'object') {
      const { swap } = picking
      save(`swap ${swap}`, async () => {
        // The new exercise is shown only if the old one is stored as the one being shown.
        await setCurrent(workout.id, swap)
        await swapExercise(workout.id, swap, exerciseId)
      })
    } else {
      save('add exercise', () => addExercise(workout.id, exerciseId))
    }
  }

  function removeFromList(id: string, hasDoneSets: boolean) {
    askedToMove.current = true
    if (id === current?.id) {
      const others = workout.exercises.filter((e) => e.id !== id)
      const before = workout.exercises[index - 1]?.id
      setFallbackId((nextWithSetsLeft(others, before) ?? others[index] ?? others.at(-1))?.id)
    }
    const change = () => removeExercise(workout.id, id)
    if (hasDoneSets) save(`remove ${id}`, change)
    else remove(`remove ${id}`, change)
  }

  async function tapFinish() {
    if (!(await typingSaved())) return
    // A set marked done just now may not be on screen yet, so count what is stored.
    const latest = countSets((await activeWorkout())?.exercises ?? [])
    if (latest.done > 0 && latest.notDone === 0) return finishNow()
    setAsking('finish')
    setListOpen(true)
  }

  function mainAction(): MainAction {
    if (!current) {
      return {
        key: 'add',
        text: 'Add exercise',
        run: () => setPicking('add'),
      }
    }
    if (openSet) {
      const { id, done } = openSet
      const name = `set ${current.sets.indexOf(openSet) + 1}`
      const exercise = labels[index]
      if (!done) {
        return {
          key: `done ${id}`,
          text: `Done · ${name}`,
          label: `Done · ${name}, ${exercise}`,
          run: () => markDone(id),
        }
      }
      return {
        key: `close ${id}`,
        text: `Close ${name}`,
        label: `Close ${name}, ${exercise}`,
        plain: true,
        run: () => {
          saveTyping()
          setOpened(undefined)
        },
      }
    }
    const next = nextWithSetsLeft(workout.exercises, current.id)
    if (next) return { key: `next ${next.id}`, text: `Next: ${labelOf(next.id)}`, run: () => moveTo(next.id) }
    return { key: 'finish', text: 'Finish', run: tapFinish }
  }
  const main = mainAction()

  // A tap just after the button has changed was meant for what it did before. Not when the user chose the set.
  const lastKey = useRef(main.key)
  const heldUntil = useRef(-Infinity)
  useLayoutEffect(() => {
    if (lastKey.current === main.key) return
    lastKey.current = main.key
    if (!choseSet.current) heldUntil.current = performance.now() + DOUBLE_TAP_MS
    choseSet.current = false
  }, [main.key])

  function tapMain(event: MouseEvent) {
    const now = performance.now()
    if (now <= heldUntil.current) return
    heldUntil.current = now + DOUBLE_TAP_MS
    // It may also open something over this place.
    ignoreDoubleTap(event)
    main.run()
  }

  /** "New best: 125 lb × 12", with the exercise when another one is shown by now. */
  function newBest(): string {
    const exercise = workout.exercises.find((e) => e.sets.some((s) => s.id === latestId))
    const set = exercise?.sets.find((s) => s.id === latestId)
    if (!exercise || !set?.done) return ''
    const { exerciseId } = exercise
    if (sessions(finished, exerciseId).length === 0) return ''
    const withoutSet = {
      ...workout,
      exercises: workout.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s !== set) })),
    }
    const timed = isTimed(exercises.get(exerciseId), exercise.sets)
    if (!beatsBest(set, [...finished, withoutSet], exerciseId, timed)) return ''
    const what = timed ? timeOfSet(set) : setLabel(convert(set.weight, set.unit, unit), set.reps, unit)
    return `New best: ${what}${exercise === current ? '' : ` · ${labelOf(exercise.id)}`}`
  }

  const error = failed.length > 0 && (
    <SaveError
      onDismiss={() => {
        setFailed([])
        failedEdits.current.clear()
      }}
    />
  )

  const neighbourButton = (way: 'Previous' | 'Next', to: number) => {
    const exercise = workout.exercises[to]
    if (!exercise) return <span />
    return (
      <button
        type="button"
        className={`btn btn-ghost step step-${way.toLowerCase()}`}
        aria-label={`${way} exercise: ${labels[to]}`}
        onClick={(event) => {
          ignoreDoubleTap(event)
          moveTo(exercise.id)
        }}
      >
        <span className="step-way">{way}</span>
        <span className="step-name">{labels[to]}</span>
      </button>
    )
  }

  return (
    <>
      <header className="log-header">
        <a className="btn btn-ghost log-back" href="#/workout">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Back
        </a>
        <div className="log-heading">
          <h1 className="log-title">{workout.name}</h1>
          <Elapsed workout={workout} />
        </div>
        <button
          type="button"
          className="btn log-list"
          aria-label={current ? `Exercise ${index + 1} of ${labels.length}, show all` : 'Show all exercises'}
          onClick={(event) => {
            ignoreDoubleTap(event)
            openList()
          }}
        >
          {current ? `${index + 1} of ${labels.length}` : 'List'}
        </button>
      </header>
      {!listOpen && error}
      {/* Always present, so that screen readers announce the text when it appears. */}
      <p className="new-best" role="status">
        {newBest()}
      </p>
      {current ? (
        <ExerciseCard
          key={current.id}
          workoutId={workout.id}
          exercise={current}
          label={labels[index]}
          timed={isTimed(exercises.get(current.exerciseId), current.sets)}
          unit={unit}
          finished={finished}
          openId={openSet?.id}
          actions={{ save, editSet, editNote, undoSet, remove }}
          onOpenSet={(set) => {
            choseSet.current = true
            setOpened({ id: set.id, wasDone: set.done })
          }}
          onSwap={() => openSwap(current.id, labels[index])}
        />
      ) : (
        <p className="muted">Add your first exercise to start logging.</p>
      )}
      {workout.exercises.length > 1 && (
        <nav className="steps" aria-label="Exercises">
          {neighbourButton('Previous', index - 1)}
          {neighbourButton('Next', index + 1)}
        </nav>
      )}

      <div className="log-bar">
        <button
          type="button"
          className={main.plain ? 'btn log-main' : 'btn btn-primary log-main'}
          aria-label={main.label}
          onClick={tapMain}
        >
          <span>{main.text}</span>
        </button>
      </div>

      {listOpen && (
        <ExerciseList
          title={workout.name}
          exercises={workout.exercises}
          labels={labels}
          currentId={current?.id}
          error={error}
          onJump={(id) => {
            closeList()
            if (id !== current?.id) show(id)
          }}
          onAdd={() => setPicking('add')}
          onRemove={removeFromList}
          onClose={closeList}
        >
          {asking === undefined && (
            <>
              {/* The questions come up in the same place. */}
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={(event) => {
                  ignoreDoubleTap(event)
                  tapFinish()
                }}
              >
                Finish
              </button>
              <button
                type="button"
                className="btn btn-danger btn-block"
                onClick={(event) => {
                  ignoreDoubleTap(event)
                  setAsking('discard')
                }}
              >
                Discard workout
              </button>
            </>
          )}
          {asking === 'finish' && done === 0 && (
            <Question
              text="No sets are done, so there is nothing to save."
              confirm="Discard workout"
              danger
              onConfirm={discard}
              onCancel={() => setAsking(undefined)}
            />
          )}
          {asking === 'finish' && done > 0 && (
            <Question
              text={
                notDone > 0
                  ? `${plural(notDone, 'set is', 'sets are')} not done and will be dropped.`
                  : 'All sets are done.'
              }
              confirm="Finish workout"
              onConfirm={async () => {
                if (await typingSaved()) finishNow()
              }}
              onCancel={() => setAsking(undefined)}
            />
          )}
          {asking === 'discard' && (
            <Question
              text="Discard this workout? None of its sets will be saved."
              confirm="Yes, discard"
              danger
              onConfirm={discard}
              onCancel={() => setAsking(undefined)}
            />
          )}
        </ExerciseList>
      )}
      {picking && (
        <ExercisePicker
          title={picking === 'add' ? undefined : `Swap ${picking.label}`}
          onPick={pick}
          onClose={() => setPicking(undefined)}
        />
      )}
    </>
  )
}
