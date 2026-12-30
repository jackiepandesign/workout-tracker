import { useEffect, useState } from 'react'

const GIVE_UP_MS = 500

/**
 * A stored value that changes on screen at once. Live queries report a save a moment later, and by then the
 * next tap may already have happened, so the new value is shown and built on until the stored one catches up.
 */
export function useSaved<T>(stored: T, save: (value: T) => void | Promise<void>): [T, (value: T) => void] {
  const [ahead, setAhead] = useState<{ value: T }>()
  const [saving, setSaving] = useState(0)

  useEffect(() => {
    if (!ahead || saving > 0) return
    // A save that failed, or was overtaken by another change, never shows up here. Then the stored value wins.
    const timer = setTimeout(() => setAhead(undefined), ahead.value === stored ? 0 : GIVE_UP_MS)
    return () => clearTimeout(timer)
  }, [ahead, saving, stored])

  async function change(value: T) {
    setAhead({ value })
    setSaving((n) => n + 1)
    try {
      await save(value)
    } finally {
      setSaving((n) => n - 1)
    }
  }

  return [ahead ? ahead.value : stored, change]
}
