import { useState, type Ref } from 'react'
import { cleanNote, NOTE_MAX } from '../domain/workout'
import { isStillFocused } from './saveTyping'
import { useOnLeave } from './useOnLeave'
import { useSaved } from './useSaved'

function NoteInput({
  ref,
  exercise,
  value,
  autoFocus,
  onChange,
  onEditing,
  onBlur,
}: {
  ref?: Ref<HTMLTextAreaElement>
  /** The exercise's label. */
  exercise: string
  value: string
  autoFocus?: boolean
  onChange: (value: string) => void
  onEditing: (editing: boolean) => void
  /** With stay, the app was left and not the field. */
  onBlur?: (stay: boolean) => void
}) {
  return (
    // The attribute sizes the field to its text; see the styles.
    <div className="note-field" data-text={value}>
      <textarea
        ref={ref}
        className="input"
        rows={1}
        maxLength={NOTE_MAX}
        enterKeyHint="done"
        autoComplete="off"
        placeholder="Grip, machine…"
        aria-label={`Note for ${exercise}`}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => onEditing(true)}
        onBlur={(e) => {
          const stay = isStillFocused(e)
          if (!stay) onEditing(false)
          onBlur?.(stay)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.currentTarget.blur()
        }}
      />
    </div>
  )
}

/** An exercise's note, or a small button to add one while it is blank. */
export function NoteField({
  exercise,
  value,
  onChange,
}: {
  /** The exercise's label. */
  exercise: string
  value: string
  onChange: (value: string) => void
}) {
  // Keeps the field while it is being cleared or not yet filled in.
  const [editing, setEditing] = useState(false)

  if (!value && !editing) {
    return (
      <button
        type="button"
        className="btn btn-ghost note-add"
        aria-label={`Add note to ${exercise}`}
        onClick={() => setEditing(true)}
      >
        Add note
      </button>
    )
  }
  return <NoteInput exercise={exercise} value={value} autoFocus={editing} onChange={onChange} onEditing={setEditing} />
}

/**
 * A note that is saved on leaving the field or the screen, like a typed number. Shows nothing while it is blank and
 * not being edited; the caller has the button for that.
 */
export default function SavedNoteField({
  ref,
  exercise,
  note = '',
  editing,
  onEditing,
  onSave,
}: {
  ref: Ref<HTMLTextAreaElement>
  exercise: string
  note?: string
  editing: boolean
  onEditing: (editing: boolean) => void
  /** Saves the note; false if that failed. */
  onSave: (note: string) => Promise<boolean>
}) {
  const [current, change] = useSaved(note, onSave)
  // What is being typed; undefined when nothing is.
  const [draft, setDraft] = useState<string>()

  function commit(stay = false) {
    if (draft === undefined) return
    if (!stay) setDraft(undefined)
    const typed = cleanNote(draft)
    if (typed !== current) change(typed)
  }
  useOnLeave(commit)

  const value = draft ?? current
  if (!value && !editing) return null
  return (
    <NoteInput ref={ref} exercise={exercise} value={value} onChange={setDraft} onEditing={onEditing} onBlur={commit} />
  )
}
