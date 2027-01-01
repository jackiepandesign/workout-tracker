import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ensureSeeded } from './data/store'
import { saveCutOffEdits } from './data/unsavedEdits'
import './styles.css'
import './look.css'
import { watchForUpdates } from './updates'

const root = createRoot(document.getElementById('root')!)

ensureSeeded().then(saveCutOffEdits).then(
  () => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    // Asks the browser not to evict the data. Refusal or failure changes nothing for the app.
    navigator.storage?.persist?.().catch(() => {})
    // The dev server has no service worker.
    if (import.meta.env.PROD) watchForUpdates()
  },
  (error) => {
    console.error(error)
    root.render(
      <main className="screen">
        <p role="alert">
          Your workouts cannot be saved here, so the app could not start. Private browsing can block storage: open
          this page in a normal window and reload.
        </p>
      </main>,
    )
  },
)
