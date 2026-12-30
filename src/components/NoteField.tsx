import { useState } from 'react'
import { cleanNote, NOTE_MAX } from '../domain/workout'
import { useOnLeave } from './useOnLeave'
import { useSaved } from './useSaved'

/** An exercise's note, or a small button to add one while it is blank. */
export function NoteField({
  exercise,
  value,
  onChange,
  onBlur,
}: {
  /** The exercise's label. */
  exercise: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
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
  return (
    // The attribute sizes the field to its text; see the styles.
    <div className="note-field" data-text={value}>
      <textarea
        className="input"
        rows={1}
        maxLength={NOTE_MAX}
        enterKeyHint="done"
        autoComplete="off"
        placeholder="Grip, machine…"
        aria-label={`Note for ${exercise}`}
        autoFocus={editing}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setEditing(true)}
        onBlur={() => {
          setEditing(false)
          onBlur?.()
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

/** A note that is saved on leaving the field or the screen, like a typed number. */
export default function SavedNoteField({
  exercise,
  note = '',
  onSave,
}: {
  exercise: string
  note?: string
  /** Saves the note; false if that failed. */
  onSave: (note: string) => Promise<boolean>
}) {
  const [current, change] = useSaved(note, onSave)
  // What is being typed; undefined when nothing is.
  const [draft, setDraft] = useState<string>()

  function commit() {
    if (draft === undefined) return
    setDraft(undefined)
    const typed = cleanNote(draft)
    if (typed !== current) change(typed)
  }
  useOnLeave(commit)

  return <NoteField exercise={exercise} value={draft ?? current} onChange={setDraft} onBlur={commit} />
}
