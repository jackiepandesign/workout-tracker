/** An in-page confirmation that takes the place of the button that asked for it. */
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
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="card" role="group" aria-label={text}>
      <p>{text}</p>
      <div className="actions">
        <button type="button" className="btn" autoFocus onClick={onCancel}>
          {cancel}
        </button>
        <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm}>
          {confirm}
        </button>
      </div>
    </div>
  )
}
