import type { SetEntry } from '../types'
import { setNote, updateSet } from './store'

const KEY = 'workout-tracker-unsaved-edits'

/** A change of the active workout, of a set or of an exercise's note. The id is that of the set or exercise. */
export type Edit = { workoutId: string; id: string } & ({ set: Partial<SetEntry> } | { note: string })

let unsaved: Edit[] = []

function remember() {
  try {
    if (unsaved.length > 0) localStorage.setItem(KEY, JSON.stringify(unsaved))
    else localStorage.removeItem(KEY)
  } catch {
    // Blocked or full. The database still gets the edit, unless the page is closed at this very moment.
  }
}

const apply = (edit: Edit) =>
  'note' in edit ? setNote(edit.workoutId, edit.id, edit.note) : updateSet(edit.workoutId, edit.id, edit.set)

/**
 * Notes an edit until the database has it, and returns the function that saves it there. A page that is closed or
 * reloaded can only finish what takes no waiting, and a database write does.
 */
export function rememberEdit(edit: Edit): () => Promise<void> {
  unsaved.push(edit)
  remember()
  return async () => {
    try {
      await apply(edit)
    } finally {
      // After a failure too: the user is told, and sees the old value again.
      unsaved = unsaved.filter((e) => e !== edit)
      remember()
    }
  }
}

/** Saves the edits that the last closing of the page cut off. Call it once, before anything is shown. */
export async function saveCutOffEdits(): Promise<void> {
  try {
    const edits: Edit[] = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    for (const edit of edits) await apply(edit)
    localStorage.removeItem(KEY)
  } catch (e) {
    // The app must start all the same.
    console.error(e)
  }
}
