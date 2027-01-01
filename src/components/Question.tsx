import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { DOUBLE_TAP_MS, ignoreDoubleTap } from './doubleTap'

/** An in-page confirmation that takes the place of the button that asked for it. A double tap on an answer acts once. */
export default function Question({
  text,
  confirm,
  cancel = 'Keep going',
  danger = false,
  onConfirm,
  onCancel,
}: {
  text: string
  confirm: string
  cancel?: string
  danger?: boolean
  /** May return a promise that settles when the change is saved. */
  onConfirm: () => unknown
  onCancel: () => void
}) {
  // It comes up where the button that opened it was, and the second tap of a double tap must not answer it.
  const shownAt = useRef(Infinity)
  useLayoutEffect(() => {
    shownAt.current = performance.now()
  }, [])
  const ignoreEarlyTap = (event: MouseEvent) => {
    if (performance.now() - shownAt.current <= DOUBLE_TAP_MS) event.stopPropagation()
  }

  return (
    <div className="card" role="group" aria-label={text} onClickCapture={ignoreEarlyTap}>
      <p>{text}</p>
      <div className="actions">
        <button type="button" className="btn" autoFocus onClick={(event) => ignoreDoubleTap(event, onCancel())}>
          {cancel}
        </button>
        <button
          type="button"
          className={danger ? 'btn btn-danger' : 'btn btn-primary'}
          onClick={(event) => ignoreDoubleTap(event, onConfirm())}
        >
          {confirm}
        </button>
      </div>
    </div>
  )
}
