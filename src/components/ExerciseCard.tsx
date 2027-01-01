import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { addSet, removeSet, updateSetsLeft } from '../data/store'
import { advise, type Advice } from '../domain/coach'
import { sessions, topSet } from '../domain/stats'
import { convert } from '../domain/units'
import { setsOfEntry, summarizeSets } from '../domain/workout'
import type { SetEntry, StoredExercise, StoredSet, StoredWorkout, Unit } from '../types'
import AdviceLine from './AdviceLine'
import { ignoreDoubleTap } from './doubleTap'
import SavedNoteField from './NoteField'
import { saveTyping } from './saveTyping'
import SetFocus from './SetFocus'

/** What the exercise needs to change the workout. The functions return false when nothing was saved. */
export interface Actions {
  /** The key names what is changed, so that a failure is forgotten only when the same change succeeds. */
  save: (key: string, change: () => Promise<void>) => Promise<boolean>
  editSet: (setId: string, patch: Partial<SetEntry>) => Promise<boolean>
  /** Takes the id of the exercise within the workout, not its exerciseId. */
  editNote: (id: string, note: string) => Promise<boolean>
  undoSet: (setId: string) => void
  /** Like save, but ignores the second tap of a double tap, which can land on what moved into the gap. */
  remove: (key: string, change: () => Promise<void>) => void
}

/** Which sets the advice still has to change, and whether the sets follow it already. */
function compareWithAdvice(advice: Advice, lastSets: SetEntry[], sets: StoredSet[], unit: Unit) {
  const weightOf = (s: SetEntry) => convert(s.weight, s.unit, unit)
  const working = weightOf(topSet('weight', lastSets))
  const follows = (s: SetEntry) => {
    if (advice.kind === 'time') return s.seconds === advice.seconds
    return weightOf(s) === advice.weight && (advice.kind === 'heavier' || s.reps === advice.reps)
  }
  const left = sets.filter((s) => !s.done)
  const toChange = left.filter((s) => weightOf(s) === working && !follows(s))
  // Not the lighter warmup sets.
  const counting = (left.length > 0 ? left : sets).filter((s) => weightOf(s) >= working)
  return { toChange: toChange.map((s) => s.id), follows: counting.length > 0 && counting.every(follows) }
}

/** The exercise being done, with its sets. Remount it (key) for another exercise. */
export default function ExerciseCard({
  workoutId,
  exercise,
  label,
  timed,
  unit,
  finished,
  openId,
  actions,
  onOpenSet,
  onSwap,
}: {
  workoutId: string
  exercise: StoredExercise
  label: string
  /** Its sets are durations. */
  timed: boolean
  unit: Unit
  finished: StoredWorkout[]
  /** The set shown with its controls. */
  openId?: string
  actions: Actions
  onOpenSet: (set: StoredSet) => void
  onSwap: () => void
}) {
  const { id, exerciseId, lastEntry, note, sets, targetReps } = exercise
  const [editingNote, setEditingNote] = useState(false)
  const noteInput = useRef<HTMLTextAreaElement>(null)
  // How often the advice was used. The set's controls start afresh each time, with the new numbers.
  const [used, setUsed] = useState(0)

  const { previous, history } = useMemo(() => {
    const history = sessions(finished, exerciseId)
    const last = finished.find((w) => w.id === history.at(-1)?.id)
    return { history, previous: last && setsOfEntry(last, exerciseId, lastEntry) }
  }, [finished, exerciseId, lastEntry])
  const advice = useMemo(
    () => advise(history, targetReps, timed, unit, Date.now()),
    [history, targetReps, timed, unit],
  )
  const lastSets = history.at(-1)?.sets ?? []

  async function use(advice: Advice, setIds: string[]) {
    saveTyping()
    const { kind: _, ...numbers } = advice
    if (await actions.save(`use advice ${id}`, () => updateSetsLeft(workoutId, setIds, numbers))) {
      setUsed((n) => n + 1)
    }
  }

  function adviceLine() {
    if (!advice) return null
    const { toChange, follows } = compareWithAdvice(advice, lastSets, sets, unit)
    return (
      <AdviceLine
        advice={advice}
        longest={Math.max(...lastSets.map((s) => s.seconds ?? 0))}
        using={used > 0 || follows}
        onUse={toChange.length > 0 ? () => use(advice, toChange) : undefined}
      />
    )
  }

  return (
    <section className="exercise" aria-label={label}>
      <div>
        <h2 className="exercise-title">{label}</h2>
        {previous && previous.sets.length > 0 && (
          <p className="muted note">
            {previous.notes ? `Last time (${previous.notes})` : 'Last time'}:{' '}
            {summarizeSets(previous.sets, unit, timed)}
          </p>
        )}
      </div>
      <SavedNoteField
        ref={noteInput}
        exercise={label}
        note={note}
        editing={editingNote}
        onEditing={setEditingNote}
        onSave={(text) => actions.editNote(id, text)}
      />
      {adviceLine()}
      <SetFocus
        key={used}
        label={label}
        sets={sets}
        openId={openId}
        timed={timed}
        unit={unit}
        onOpen={(set) => {
          saveTyping()
          onOpenSet(set)
        }}
        onChange={actions.editSet}
        onUndo={actions.undoSet}
        onRemove={(setId) => {
          saveTyping()
          actions.remove(`remove ${setId}`, () => removeSet(workoutId, setId))
        }}
      />
      <div className="actions">
        <button
          type="button"
          className="btn"
          aria-label={`Swap ${label}`}
          onClick={(event) => {
            ignoreDoubleTap(event)
            onSwap()
          }}
        >
          Swap
        </button>
        <button
          type="button"
          className="btn"
          aria-label={note ? `Edit note for ${label}` : `Add note to ${label}`}
          onClick={(event) => {
            ignoreDoubleTap(event)
            // Within the tap, or the phone does not open its keyboard.
            flushSync(() => setEditingNote(true))
            noteInput.current?.focus()
          }}
        >
          Note
        </button>
        <button
          type="button"
          className="btn"
          aria-label={`Add set to ${label}`}
          onClick={(event) => {
            ignoreDoubleTap(event)
            saveTyping()
            actions.save(`add set ${id}`, () => addSet(workoutId, id))
          }}
        >
          Add set
        </button>
      </div>
    </section>
  )
}
