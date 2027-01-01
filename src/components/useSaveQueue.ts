import { useRef, useState } from 'react'
import { rememberEdit, type Edit } from '../data/unsavedEdits'
import { saveTyping } from './saveTyping'
import { trackSave } from './useSaved'

/** Saves the changes of the active workout one at a time in the order of the taps, and keeps track of failed ones. */
export function useSaveQueue() {
  // What could not be saved, by key, until the same change succeeds or the message is dismissed.
  const [failed, setFailed] = useState<string[]>([])
  // Settles when the latest change is saved.
  const saved = useRef(Promise.resolve(true))
  // Failed changes of numbers or a note that no Done or Finish has been held back for yet, by key, with the ids of
  // the sets or the exercise they were for.
  const failedEdits = useRef(new Map<string, string[]>())

  /** The key names what is changed. The promise reports false on failure and never rejects. */
  function save(key: string, change: () => Promise<void>): Promise<boolean> {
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

  /** Like save, for numbers or a note: after a failure, the next Done, Finish or the like is held back once. */
  function saveNumbers(key: string, ids: string[], change: () => Promise<void>): Promise<boolean> {
    return save(key, async () => {
      failedEdits.current.set(key, ids)
      await change()
      failedEdits.current.delete(key)
    })
  }

  function saveEdit(key: string, edit: Edit): Promise<boolean> {
    // At once, and not when its turn comes, because the page may be closing.
    return saveNumbers(key, [edit.id], rememberEdit(edit))
  }

  /**
   * True if an edit has failed, of one set or of any. Asking clears it: the action is held back once, and with
   * the message and the old number on screen the user can go on by tapping again.
   */
  function takeFailedEdit(id?: string): boolean {
    const found = [...failedEdits.current].filter(([, ids]) => id === undefined || ids.includes(id))
    for (const [key] of found) failedEdits.current.delete(key)
    return found.length > 0
  }

  /** Saves what is being typed and waits for all changes. False if an edit was lost. */
  async function typingSaved(): Promise<boolean> {
    saveTyping()
    await saved.current
    return !takeFailedEdit()
  }

  function dismissFailures() {
    setFailed([])
    failedEdits.current.clear()
  }

  return { hasFailed: failed.length > 0, save, saveNumbers, saveEdit, takeFailedEdit, typingSaved, dismissFailures }
}
