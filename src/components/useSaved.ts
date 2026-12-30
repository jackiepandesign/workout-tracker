import { useEffect, useState } from 'react'

const GIVE_UP_MS = 500

const unsettled = new Set<Promise<boolean>>()

/** Makes allSaved wait for a change. The promise reports false on failure and never rejects. */
export function trackSave(result: Promise<boolean>): Promise<boolean> {
  unsettled.add(result)
  result.then(() => unsettled.delete(result))
  return result
}

/** Waits for the changes now being saved. False if one of them failed. */
export async function allSaved(): Promise<boolean> {
  return (await Promise.all(unsettled)).every(Boolean)
}

/**
 * A stored value that changes on screen at once. Live queries report a save a moment later, and by then the
 * next tap may already have happened, so the new value is shown and built on until the stored one catches up.
 * When save reports false, nothing was stored and the stored value shows again.
 */
export function useSaved<T>(stored: T, save: (value: T) => Promise<boolean>): [T, (value: T) => void] {
  const [ahead, setAhead] = useState<{ value: T }>()
  const [saving, setSaving] = useState(0)

  useEffect(() => {
    if (!ahead || saving > 0) return
    // A value that was overtaken by another change never shows up here. Then the stored value wins.
    const timer = setTimeout(() => setAhead(undefined), ahead.value === stored ? 0 : GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [ahead, saving, stored])

  async function change(value: T) {
    const mine = { value }
    setAhead(mine)
    setSaving((n) => n + 1)
    const ok = await trackSave(save(value))
    setSaving((n) => n - 1)
    // A later tap may have gone on from this value; that one is saved on its own.
    if (!ok) setAhead((latest) => (latest === mine ? undefined : latest))
  }

  return [ahead ? ahead.value : stored, change]
}
