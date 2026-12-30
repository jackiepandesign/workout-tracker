/** Stays at the top of the screen while scrolling, because the change may have been made anywhere on it. */
export default function SaveError({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="error save-error">
      <p role="alert">The last change could not be saved. Try again.</p>
      <button type="button" className="btn btn-ghost" aria-label="Dismiss message" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}
