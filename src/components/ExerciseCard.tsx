import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { addSet, removeSet, updateSetsLeft } from '../data/store'
import { advise, type Advice } from '../domain/coach'
import { sessions, topSet } from '../domain/stats'
import { convert } from '../domain/units'
import { prefillSets, setsOfEntry, summarizeSets } from '../domain/workout'
import type { SetEntry, StoredExercise, StoredSet, StoredWorkout, Unit } from '../types'
import AdviceLine from './AdviceLine'
import { ignoreDoubleTap } from './doubleTap'
import SavedNoteField from './NoteField'
import { saveTyping } from './saveTyping'
import SetFocus, { type Holding } from './SetFocus'

/** What the exercise needs to change the workout. The functions return false when nothing was saved. */
export interface Actions {
  /** The key names what is changed, so that a failure is forgotten only when the same change succeeds. */
  save: (key: string, change: () => Promise<void>) => Promise<boolean>
  /** Like save, for numbers of the sets with these ids. */
  saveNumbers: (key: string, parts: string[], change: () => Promise<void>) => Promise<boolean>
  editSet: (setId: string, patch: Partial<SetEntry>) => Promise<boolean>
  /** Takes the id of the exercise within the workout, not its exerciseId. */
  editNote: (id: string, note: string) => Promise<boolean>
  undoSet: (setId: string) => void
  /** Like save, but ignores the second tap of a double tap, which can land on what moved into the gap. */
  remove: (key: string, change: () => Promise<void>) => Promise<boolean> | void
}

/**
 * Which sets the advice would change, and whether the sets not done follow it. The change leaves out the lighter ones,
 * such as warmups: those that still have a lighter weight they were filled in with, and those changed by hand from
 * one. What is said to follow is stricter and leaves out only weights that were a warmup last time.
 */
function compareWithAdvice(advice: Advice, lastSets: SetEntry[], previous: SetEntry[], sets: StoredSet[], unit: Unit) {
  const weightOf = (s: SetEntry) => convert(s.weight, s.unit, unit)
  const working = weightOf(topSet('weight', lastSets))
  const filledIn = prefillSets(previous, Math.max(sets.length, previous.length), unit).map(weightOf)
  const unmatched = filledIn.filter((weight) => weight < working)
  const warmup = Math.max(...unmatched)
  const isLighter = (s: StoredSet, index: number) => {
    const match = unmatched.indexOf(weightOf(s))
    if (match >= 0) return unmatched.splice(match, 1).length > 0
    if (weightOf(s) >= working || filledIn[index] >= working) return false
    // With sets removed, the places no longer match, so it must also be nearer to a warmup.
    return sets.length >= previous.length || weightOf(s) - warmup < working - weightOf(s)
  }
  const follows = (s: StoredSet) => {
    if (advice.kind === 'time') return s.seconds === advice.seconds
    if (weightOf(s) !== advice.weight) return false
    return advice.kind === 'heavier' || (s.done ? s.reps >= advice.reps : s.reps === advice.reps)
  }
  const counting = sets.filter((s) => weightOf(s) > warmup)
  const left = counting.filter((s) => !s.done)
  return {
    toChange: sets.filter((s, i) => !isLighter(s, i) && !s.done && !follows(s)).map((s) => s.id),
    // With none left, the last one says what was used.
    follows: counting.length > 0 && (left.length > 0 ? left : counting.slice(-1)).every(follows),
  }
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
  holding,
  supersetLabels,
  onOpenSet,
  onSwap,
  onSuperset,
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
  holding: Holding
  /** The exercises done in turn with it, the next one first. */
  supersetLabels: string[]
  onOpenSet: (set: StoredSet) => void
  onSwap: () => void
  /** Missing when there is no other exercise to do it with. */
  onSuperset?: () => void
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
    const change = () => updateSetsLeft(workoutId, setIds, numbers)
    // The number it is about. Setting that one by hand instead is as good.
    const aim = advice.kind === 'heavier' ? 'weight' : advice.kind === 'time' ? 'seconds' : 'reps'
    const parts = setIds.map((setId) => `${setId} ${aim}`)
    if (await actions.saveNumbers(`use advice ${id}`, parts, change)) setUsed((n) => n + 1)
  }

  function adviceLine() {
    if (!advice || !previous) return null
    // Someone already lifting more than it says needs no advice, least of all a button that takes weight off.
    if (
      (advice.kind === 'heavier' || advice.kind === 'reps') &&
      sets.some((s) => convert(s.weight, s.unit, unit) > advice.weight)
    ) {
      return null
    }
    const { toChange, follows } = compareWithAdvice(advice, lastSets, previous.sets, sets, unit)
    // With the exercise in the workout twice, the advice is about the heavier entry.
    if (lastEntry !== undefined && toChange.length === 0 && !follows) return null
    return (
      <AdviceLine
        advice={advice}
        longest={Math.max(...lastSets.map((s) => s.seconds ?? 0))}
        using={follows}
        onUse={toChange.length > 0 ? () => use(advice, toChange) : undefined}
      />
    )
  }

  return (
    <section className="exercise" aria-label={label}>
      <div>
        <h2 className="exercise-title">{label}</h2>
        {supersetLabels.length > 0 && <p className="superset-with">Superset with {supersetLabels.join(', ')}</p>}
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
        holding={holding}
        onOpen={(set) => {
          saveTyping()
          onOpenSet(set)
        }}
        onChange={actions.editSet}
        onUndo={actions.undoSet}
        onRemove={(setId) => {
          saveTyping()
          return actions.remove(`remove ${setId}`, () => removeSet(workoutId, setId))
        }}
      />
      <div className="actions exercise-actions">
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
        {onSuperset && (
          <button
            type="button"
            className="btn"
            aria-label={`Superset ${label}`}
            onClick={(event) => {
              ignoreDoubleTap(event)
              onSuperset()
            }}
          >
            Superset
          </button>
        )}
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
