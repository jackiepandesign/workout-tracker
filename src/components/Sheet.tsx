import { useEffect, useRef, type ReactNode } from 'react'
import { ignoreDoubleTap } from './doubleTap'

/** A full-screen dialog. The caller unmounts it from onClose. */
export default function Sheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    // StrictMode runs effects twice, and showModal throws on an open non-modal dialog.
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])

  return (
    <dialog ref={dialog} className="sheet" aria-label={title} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">{title}</h2>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={(event) => {
            ignoreDoubleTap(event)
            onClose()
          }}
        >
          Close
        </button>
      </div>
      <div className="sheet-body">{children}</div>
    </dialog>
  )
}
