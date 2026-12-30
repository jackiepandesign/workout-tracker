/** Stays at the top of the screen while scrolling, because the change may have been made anywhere on it. */
export default function SaveError({
  text = 'The last change could not be saved. Try again.',
  onDismiss,
}: {
  text?: string
  onDismiss: () => void
}) {
  return (
    <div className="error save-error">
      <p role="alert">{text}</p>
      <button type="button" className="btn btn-ghost" aria-label="Dismiss message" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}
