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
  // Failed changes of numbers or a note, by key: what is still to be put right, such as "<set id> weight", and
  // whether a Done or Finish has been held back for it.
  const failedEdits = useRef(new Map<string, { parts: string[]; asked: boolean }>())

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

  /**
   * Like save, for numbers or a note: after a failure, the next Done, Finish or the like is held back once. The
   * parts say what it is for, such as "<set id> weight". Saving the same part later in any way puts it right.
   */
  function saveNumbers(key: string, parts: string[], change: () => Promise<void>): Promise<boolean> {
    return save(key, async () => {
      failedEdits.current.set(key, { parts, asked: false })
      await change()
      for (const [other, edit] of failedEdits.current) {
        edit.parts = edit.parts.filter((part) => !parts.includes(part))
        if (edit.parts.length > 0) continue
        failedEdits.current.delete(other)
        setFailed((keys) => keys.filter((k) => k !== other))
      }
    })
  }

  function saveEdit(key: string, edit: Edit): Promise<boolean> {
    // At once, and not when its turn comes, because the page may be closing.
    const fields = 'note' in edit ? ['note'] : Object.keys(edit.set).filter((field) => field !== 'unit')
    return saveNumbers(
      key,
      fields.map((field) => `${edit.id} ${field}`),
      rememberEdit(edit),
    )
  }

  /**
   * True if an edit has failed, of one set or of any. Asking clears it: the action is held back once, and with
   * the message and the old number on screen the user can go on by tapping again.
   */
  function takeFailedEdit(id?: string): boolean {
    const found = [...failedEdits.current.values()].filter(
      ({ parts, asked }) => !asked && (id === undefined || parts.some((part) => part.startsWith(`${id} `))),
    )
    for (const edit of found) edit.asked = true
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
