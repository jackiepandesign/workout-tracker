import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type ReactNode } from 'react'
import LoadBoundary from './components/LoadBoundary'
import RestTimer from './components/RestTimer'
import SaveError from './components/SaveError'
import { useSaveTypingOnHide } from './components/saveTyping'
import UpdateMessage from './components/UpdateMessage'
import { activeWorkout, setRest } from './data/store'
import { useRoute } from './router'
import ActiveWorkout from './screens/ActiveWorkout'
import ExerciseDetail from './screens/ExerciseDetail'
import ExercisesScreen from './screens/ExercisesScreen'
import HistoryScreen, { forgetHistoryView } from './screens/HistoryScreen'
import RoutineEditor from './screens/RoutineEditor'
import SettingsScreen from './screens/SettingsScreen'
import WorkoutDetail from './screens/WorkoutDetail'
import WorkoutEditor from './screens/WorkoutEditor'
import WorkoutHome from './screens/WorkoutHome'
import WorkoutSummary from './screens/WorkoutSummary'

type Tab = 'workout' | 'history' | 'exercises' | 'settings'

/** Back names the tab's own screen, for the ones opened from it. */
const TABS: { id: Tab; label: string; back?: string; icon: ReactNode }[] = [
  { id: 'workout', label: 'Workout', back: 'Back to workouts', icon: <path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12" /> },
  { id: 'history', label: 'History', back: 'Back to history', icon: <path d="M12 7v5l3 2M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4" /> },
  {
    id: 'exercises',
    label: 'Exercises',
    back: 'Back to exercises',
    icon: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  },
  { id: 'settings', label: 'Settings', icon: <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4v6M8 14v6" /> },
]

/** First route segment to the tab it belongs under; anything else is Workout. */
const TAB_FOR: Record<string, Tab> = {
  history: 'history',
  exercises: 'exercises',
  exercise: 'exercises',
  settings: 'settings',
}

export default function App() {
  const [section, id, action] = useRoute()
  // hasOwn, so that "#/constructor" does not find an inherited key.
  const tab = Object.hasOwn(TAB_FOR, section) ? TAB_FOR[section] : 'workout'
  const current = TABS.find((t) => t.id === tab)!

  // Here and not in ActiveWorkout, so that a rest still counts down and beeps on the other tabs.
  const [attempt, setAttempt] = useState(0)
  const stored = useLiveQuery(async () => {
    try {
      return { active: await activeWorkout() }
    } catch (e) {
      // The screen below says what could not be loaded. Its Try again reads this again too.
      console.error(e)
      return { active: undefined }
    }
  }, [attempt])
  const active = stored?.active
  const restEndsAt = active?.restEndsAt
  const [restFailed, setRestFailed] = useState(false)

  async function changeRest(workoutId: string, endsAt?: number) {
    try {
      await setRest(workoutId, endsAt)
      setRestFailed(false)
      return true
    } catch (e) {
      console.error(e)
      setRestFailed(true)
      return false
    }
  }

  useSaveTypingOnHide()

  const editing = section === 'history' && action === 'edit'
  const summing = section === 'history' && action === 'summary'
  const logging = section === 'workout' && id === 'active'
  // The space goes to the set. Shown if it turns out that there is no workout to log.
  const hideTabs = logging && (!stored || active !== undefined)

  // A new screen starts at the top, not where the last one was scrolled to.
  useEffect(() => {
    // History goes back to its place by itself, once its workouts are read.
    document.documentElement.scrollTop = 0
    if (!id && section !== 'history') forgetHistoryView()
  }, [section, id, action])

  return (
    <>
      <main className={restEndsAt === undefined ? 'screen' : 'screen screen-resting'}>
        {restFailed && <SaveError onDismiss={() => setRestFailed(false)} />}
        {/* Not in the editors, where a reload would lose the draft. */}
        {section !== 'routine' && !editing && !logging && <UpdateMessage />}
        <LoadBoundary
          key={[section, id, action].join('/')}
          onRetry={() => setAttempt((n) => n + 1)}
          header={<h1 className="page-title">{current.label}</h1>}
          back={
            (id ?? section === 'routine') && (
              <a className="btn btn-block" href={`#/${tab}`}>
                {current.back}
              </a>
            )
          }
        >
          {renderScreen(tab, section, id, editing, summing)}
        </LoadBoundary>
        {/* Last, so that it moves no button under a thumb when it appears during a workout. */}
        {logging && <UpdateMessage />}
      </main>
      {active && restEndsAt !== undefined && (
        <RestTimer key={active.id} endsAt={restEndsAt} onChange={(endsAt) => changeRest(active.id, endsAt)} />
      )}
      {!hideTabs && (
        <nav className="tabbar" aria-label="Main">
          {TABS.map(({ id, label, icon }) => (
            <a
              key={id}
              className="tab"
              href={`#/${id}`}
              aria-current={id === tab ? 'page' : undefined}
              onClick={forgetHistoryView}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {icon}
              </svg>
              {label}
            </a>
          ))}
        </nav>
      )}
    </>
  )
}

function renderScreen(tab: Tab, section: string, id: string | undefined, editing: boolean, summing: boolean) {
  if (section === 'routine') {
    return <RoutineEditor key={id} id={id === 'new' ? undefined : id} />
  }
  if (section === 'workout' && id === 'active') return <ActiveWorkout />
  if (id && editing) return <WorkoutEditor key={id} id={id} />
  if (id && summing) return <WorkoutSummary key={id} id={id} />
  if (section === 'history' && id) return <WorkoutDetail key={id} id={id} />
  if (section === 'exercise' && id) return <ExerciseDetail key={id} id={id} />
  if (tab === 'workout') return <WorkoutHome />
  if (tab === 'history') return <HistoryScreen />
  if (tab === 'exercises') return <ExercisesScreen />
  return <SettingsScreen />
}
