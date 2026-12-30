import { useEffect, useRef } from 'react'

/** Runs the latest action on unmount. Leaving the screen, unlike leaving a field, reports no blur. */
export function useOnLeave(action: () => void) {
  const latest = useRef(action)
  useEffect(() => {
    latest.current = action
  })
  useEffect(() => () => latest.current(), [])
}
