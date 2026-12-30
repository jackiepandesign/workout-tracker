import { dismissUpdate, reloadToUpdate, useUpdateOffered } from '../updates'

/** Offers a new version of the app. Part of the page and never fixed, so that it covers nothing. */
export default function UpdateMessage() {
  if (!useUpdateOffered()) return null
  return (
    <div className="card">
      <p role="status">A new version is ready.</p>
      <div className="actions">
        <button type="button" className="btn" aria-label="Dismiss update" onClick={dismissUpdate}>
          Dismiss
        </button>
        <button type="button" className="btn btn-primary" onClick={reloadToUpdate}>
          Reload to update
        </button>
      </div>
    </div>
  )
}
