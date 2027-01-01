import { ignoreDoubleTap } from './doubleTap'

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
  return (
    <div className="card" role="group" aria-label={text}>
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
