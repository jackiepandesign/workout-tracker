# Workout Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A phone-first, offline web app for logging strength workouts.

**Architecture:** A static single-page app. Pure functions hold the workout rules, a thin Dexie layer saves every change to IndexedDB, and React screens read it with live queries. A service worker caches the app for offline use.

**Tech Stack:** Vite 8, React 19, TypeScript, Dexie 4 + dexie-react-hooks, vite-plugin-pwa 2, Vitest + Testing Library + fake-indexeddb, @playwright/test 1.63.0 (matches the installed browser).

**Spec:** `docs/superpowers/specs/2026-12-30-workout-tracker-design.md`

## Global Constraints

- Designed at 390 px wide, usable at 320 px; tap targets at least 48 px; number inputs at least 16 px text (prevents iOS zoom).
- Works offline after first load. No network calls, accounts or tracking.
- Default unit `lb`; steps 5 lb / 2.5 kg / 1 rep; nothing below zero; default rest 90 seconds.
- Vite `base: './'` and hash URLs, so it works from any host or subfolder.
- Each set keeps its entered weight and unit. One active workout at a time.

## Review Focus

1. App killed mid-workout: reopening shows the same sets and correct remaining rest (Tasks 3, 5).
2. Bodyweight exercises at weight 0: best and chart use reps (Task 2).
3. Unit switched after months of logging: values convert for display and stored sets do not change (Task 2).
4. Typed input that is blank, negative or uses a decimal comma: never saves NaN or a negative (Task 2).
5. Wrong or damaged backup file: clear error, existing data untouched (Task 7).

## Files

| Path | Responsibility |
|---|---|
| `src/types.ts` | Shared data types |
| `src/domain/units.ts`, `workout.ts`, `stats.ts` | Pure rules |
| `src/data/db.ts`, `starterExercises.ts`, `store.ts`, `backup.ts` | Storage |
| `src/App.tsx`, `src/router.ts`, `src/styles.css` | Shell, tabs, styling |
| `src/screens/*.tsx` | One file per screen |
| `src/components/{Stepper,RestTimer,ExercisePicker,ProgressChart}.tsx` | Reused UI |
| `e2e/workout.spec.ts` | Phone flows in a real browser |

---

### Task 1: App shell

**Files:** Create `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `.gitignore`, `src/main.tsx`, `src/App.tsx`, `src/router.ts`, `src/styles.css`, `src/test/setup.ts`; test `src/App.test.tsx`.

**Produces:** `useRoute(): string[]` (hash split on `/`, default `['workout']`), `navigate(path: string): void`; scripts `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest run`), `e2e`.

- [ ] Install the stack above; Vitest uses `jsdom`, and setup imports `fake-indexeddb/auto`.
- [ ] Write the failing test:

```tsx
test('switches tabs', async () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Workout' })).toBeVisible()
  await userEvent.click(screen.getByRole('link', { name: 'History' }))
  expect(screen.getByRole('heading', { name: 'History' })).toBeVisible()
})
```

- [ ] Run `npm test`; expect FAIL.
- [ ] Implement a fixed bottom bar with Workout, History, Exercises, Settings; dark theme; safe-area padding; `viewport-fit=cover`.
- [ ] Run `npm test && npm run build`; expect PASS. Commit "Add app shell".

### Task 2: Workout rules

**Files:** Create `src/types.ts`, `src/domain/{units,workout,stats}.ts`; tests alongside as `*.test.ts`.

**Produces:**

```ts
// types.ts
type Unit = 'lb' | 'kg'
interface SetEntry { weight: number; unit: Unit; reps: number; done: boolean }
interface WorkoutExercise { exerciseId: string; sets: SetEntry[] }
interface Workout { id: string; name: string; status: 'active' | 'finished'; startedAt: number; finishedAt?: number; restEndsAt?: number; exercises: WorkoutExercise[] }
interface Exercise { id: string; name: string; muscle: string; custom: boolean }
interface Routine { id: string; name: string; items: { exerciseId: string; targetSets: number }[] }
interface Settings { id: 'settings'; unit: Unit; restSeconds: number }
// units.ts
convert(weight: number, from: Unit, to: Unit): number   // same unit returns input; otherwise rounds to 0.5
parseAmount(text: string): number | null                // null if blank, invalid or negative
step(value: number, delta: number): number              // floors at 0
// workout.ts
prefillSets(previous: SetEntry[] | undefined, count: number, unit: Unit): SetEntry[]
finishWorkout(w: Workout, now: number): Workout | null  // null when no set is done
// stats.ts
type Measure = 'weight' | 'reps'
personalBest(workouts: Workout[], exerciseId: string, unit: Unit): { measure: Measure; weight: number; reps: number; date: number } | null
progress(workouts: Workout[], exerciseId: string, unit: Unit): { measure: Measure; points: { date: number; value: number }[] }
```

- [ ] Write failing tests (`set(weight, reps, done = true)` and `workout(date, exerciseId, sets)` are local test helpers, unit `lb`):

```ts
expect(convert(135, 'lb', 'kg')).toBe(61)
expect(convert(132.3, 'lb', 'lb')).toBe(132.3)
expect(parseAmount('62,5')).toBe(62.5)
for (const bad of ['', 'abc', '-5']) expect(parseAmount(bad)).toBeNull()
expect(step(2, -5)).toBe(0)

// repeats the last previous set when more are needed; all start not done
expect(prefillSets([set(135, 8), set(135, 7)], 3, 'lb').map(s => [s.reps, s.done]))
  .toEqual([[8, false], [7, false], [7, false]])
expect(prefillSets(undefined, 1, 'kg')).toEqual([{ weight: 0, unit: 'kg', reps: 8, done: false }])

// keeps done sets only, drops empty exercises, clears restEndsAt
expect(finishWorkout(workout(1, 'bench', [set(135, 8), set(135, 8, false)]), 9)!.exercises[0].sets).toHaveLength(1)
expect(finishWorkout(workout(1, 'bench', [set(135, 8, false)]), 9)).toBeNull()

const lifts = [workout(1, 'bench', [set(135, 8)]), workout(2, 'bench', [set(145, 5), set(145, 6)])]
expect(personalBest(lifts, 'bench', 'lb')).toEqual({ measure: 'weight', weight: 145, reps: 6, date: 2 })
expect(progress([workout(1, 'pullup', [set(0, 9), set(0, 7)])], 'pullup', 'lb'))
  .toEqual({ measure: 'reps', points: [{ date: 1, value: 9 }] })
expect(personalBest([], 'bench', 'lb')).toBeNull()
```

- [ ] Add a test that calling `personalBest` and `progress` in `kg` leaves the input workouts deep-equal to a copy.
- [ ] Run `npm test`; expect FAIL. Implement (1 kg = 2.2046226218 lb; prefilled sets convert to the current unit; stats ignore unfinished workouts and return points oldest first).
- [ ] Run `npm test`; expect PASS. Commit "Add workout rules".

### Task 3: Saving data on the phone

**Files:** Create `src/data/{db,starterExercises,store}.ts`; test `src/data/store.test.ts`.

**Consumes:** Task 2 types and functions.

**Produces:** `db` with tables `exercises`, `routines`, `workouts` (indexes `status`, `startedAt`), `settings`; and

```ts
ensureSeeded(): Promise<void>                     // adds missing starter lifts and default settings; safe to repeat
startWorkout(routineId?: string): Promise<string> // returns the active workout's id if one exists
addExercise(workoutId: string, exerciseId: string): Promise<void>  // 3 sets, prefilled
updateSet(workoutId: string, exerciseIndex: number, setIndex: number, patch: Partial<SetEntry>): Promise<void>
addSet(workoutId: string, exerciseIndex: number): Promise<void>    // copies last set, not done
removeSet(workoutId: string, exerciseIndex: number, setIndex: number): Promise<void>
removeExercise(workoutId: string, exerciseIndex: number): Promise<void>
setRest(workoutId: string, endsAt?: number): Promise<void>
finish(workoutId: string): Promise<boolean>       // false when no set is done; leaves workout active
deleteWorkout(id: string): Promise<void>
previousSets(exerciseId: string): Promise<SetEntry[] | undefined>  // most recent finished workout
saveRoutine(r: Routine): Promise<void>; deleteRoutine(id: string): Promise<void>
createExercise(name: string, muscle: string): Promise<string>      // trims; rejects blank or duplicate name, ignoring case
saveSettings(patch: Partial<Settings>): Promise<void>
```

- [ ] Write failing tests with a cleared database each time:
  - `ensureSeeded` twice leaves one copy of each lift and keeps a changed unit.
  - `startWorkout` twice returns the same id.
  - After `updateSet(id, 0, 0, { done: true })`, `db.close()` then `db.open()`: the set is still done and `restEndsAt` equals the timestamp set.
  - After finishing 135 × 8, starting a routine with that exercise prefills 135 × 8, not done.
  - Two `updateSet` calls to different sets via `Promise.all` both persist.
  - `finish` with nothing done returns `false` and the workout stays active.
  - `createExercise('bench press', 'Chest')` rejects when "Bench press" exists.
- [ ] Run `npm test`; expect FAIL. Implement; every read-then-write runs in a Dexie `rw` transaction. Call `ensureSeeded()` before first render, and request `navigator.storage.persist()` when available.
- [ ] Run `npm test`; expect PASS. Commit "Save workouts on device".

### Task 4: Exercises and routines

**Files:** Create `src/screens/{ExercisesScreen,RoutineEditor,WorkoutHome}.tsx`, `src/components/ExercisePicker.tsx`; modify `src/App.tsx`; test `src/screens/routines.test.tsx`.

**Consumes:** Task 3 store. **Produces:** `<ExercisePicker onPick={(exerciseId: string) => void} onClose={() => void} />`; routes `#/routine/new`, `#/routine/:id`.

- [ ] Write failing tests:
  - Searching "bench" shows "Bench press" and hides "Deadlift".
  - Creating an exercise from a search with no match makes it available immediately.
  - Creating "Push day" with Bench press × 4 sets shows it on the Workout tab; starting it creates an active workout with 4 sets.
  - Saving a routine with no name or no exercises shows a message and saves nothing.
- [ ] Run `npm test`; expect FAIL. Implement; items can be moved up/down and removed. The Workout tab lists routines and "Start empty workout", or "Resume workout" when one is active.
- [ ] Run `npm test`; expect PASS. Commit "Add exercises and routines".

### Task 5: Logging screen and rest timer

**Files:** Create `src/screens/ActiveWorkout.tsx`, `src/components/{Stepper,RestTimer}.tsx`; modify `src/App.tsx`; test `src/screens/ActiveWorkout.test.tsx`.

**Consumes:** Tasks 2–4. **Produces:** `<Stepper label value step onChange />`, `<RestTimer endsAt onChange={(endsAt?: number) => void} />`; route `#/workout/active`.

- [ ] Write failing tests:
  - A prefilled 135 lb set, "Increase weight", then "Done" stores 140 and done.
  - Clearing the typed weight and leaving the field restores the old value.
  - "Done" with 90-second rest shows `1:30`; with the clock moved 30 seconds and the screen remounted it shows `1:00`; past the end it shows "Rest over".
  - Tapping a done set again makes it not done.
  - "Finish" with no done sets offers "Discard workout" and "Keep going".
- [ ] Run `npm test`; expect FAIL. Implement: "last: 135 × 8, 8, 7" beside each exercise, timer fixed above the tab bar with −15 s, +15 s and Skip. Compute remaining time from `endsAt - Date.now()`, refreshed on `visibilitychange`; beep once through an AudioContext unlocked by the Done tap. Finish asks for confirmation if some sets are not done.
- [ ] Run `npm test`; expect PASS. Commit "Add workout logging and rest timer".

### Task 6: History and progress

**Files:** Create `src/screens/{HistoryScreen,WorkoutDetail,ExerciseDetail}.tsx`, `src/components/ProgressChart.tsx`; modify `src/App.tsx`; test `src/screens/history.test.tsx`.

**Consumes:** `personalBest`, `progress`, `deleteWorkout`. **Produces:** `<ProgressChart points measure unit />`; routes `#/history/:id`, `#/exercise/:id`.

- [ ] Write failing tests:
  - Finished workouts list newest first; the active one is absent.
  - Exercise detail for the Task 2 bench data shows "145 lb × 6"; pull-ups at zero weight show "9 reps".
  - Switching to kg shows "66 kg × 6".
  - Deleting a workout asks first, then removes it and updates the personal best.
  - An exercise with no history shows "No workouts yet", without a chart.
- [ ] Run `npm test`; expect FAIL. Load the `dataviz` skill, then implement an SVG line chart that handles a single point and labels its latest value.
- [ ] Run `npm test`; expect PASS. Commit "Add history and progress".

### Task 7: Settings and backup

**Files:** Create `src/screens/SettingsScreen.tsx`, `src/data/backup.ts`; modify `src/App.tsx`; test `src/data/backup.test.ts`.

**Produces:** `exportBackup(): Promise<string>` (JSON `{ app: 'workout-tracker', version: 1, exercises, routines, workouts, settings }`), `importBackup(json: string): Promise<void>`.

- [ ] Write failing tests:
  - Export, clear, import, export gives identical data.
  - `importBackup` rejects `'not json'`, `'{}'`, version 2, and a file whose set has weight `"abc"`; after each, all tables are unchanged.
- [ ] Run `npm test`; expect FAIL. Implement: validate the whole file first, then replace all tables in one transaction. Settings has units, rest seconds, export (share sheet where supported, otherwise download), restore with a replace-all confirmation, and the iPhone home-screen note from the spec.
- [ ] Run `npm test`; expect PASS. Commit "Add settings and backup".

### Task 8: Exercise notes and mid-workout swap

Added 2026-12-30 at the user's request.

**Files:** Modify `src/types.ts`, `src/data/{store,backup}.ts`, `src/screens/{ActiveWorkout,RoutineEditor,WorkoutDetail,ExerciseDetail,HistoryScreen}.tsx`; tests beside each.

**Produces:** optional `note?: string` on `WorkoutExercise` and on routine items; and

```ts
setNote(workoutId: string, workoutExerciseId: string, note: string): Promise<void>  // trims; blank removes it; 200 characters at most
swapExercise(workoutId: string, workoutExerciseId: string, exerciseId: string): Promise<void>
```

- [ ] Write failing store tests:
  - Starting a routine copies each item's note into the workout; changing it there leaves the routine unchanged.
  - Swapping with no done sets replaces the exercise in the same position, with the same number of sets, prefilled from the new exercise's history and with no note.
  - Swapping with 1 of 3 sets done keeps the old exercise with its done set and inserts the new one directly after it with 2 sets.
  - Swapping with every set done inserts the new one after it with 1 set. Swapping to the same exercise changes nothing.
  - After any swap the saved routine is deep-equal to before, and all exercise and set ids are unique.
- [ ] Write failing screen tests: "Swap" opens the ExercisePicker and shows the new exercise; a typed note is still there after a reload and appears in the workout's history and the exercise's recent sessions; the "last" line includes last time's note, as "last (wide grip): 135 × 8, 8, 7".
- [ ] Write failing backup tests: notes survive export and restore; a note that is not text, or is over 200 characters, is rejected.
- [ ] Write a failing history test: a finished workout with no `finishedAt` shows its date and sets but no duration, and can be restored.
- [ ] Run `npm test`; expect FAIL. Implement, then run again; expect PASS. Commit "Add exercise notes and mid-workout swap".

### Task 9: Timed exercises

Added 2026-12-30 at the user's request.

**Files:** Modify `src/types.ts`, `src/domain/{workout,stats,labels}.ts`, `src/data/{store,starterExercises,backup}.ts`, `src/components/{Stepper,ExercisePicker,ProgressChart}.tsx`, `src/screens/{ActiveWorkout,WorkoutDetail,ExerciseDetail}.tsx`; tests beside each.

**Produces:** `Exercise.timed?: boolean`; `SetEntry.seconds?: number`, present only on sets of timed exercises, which store `reps: 0`; `Measure` gains `'time'`.

- [ ] Write failing tests:
  - "Plank" and "Side plank" are starter exercises and timed; the add-exercise form has a "Timed" choice.
  - A new timed set starts at 0:30, or at last time's duration, and is logged in 5-second steps, shown as m:ss, from 0:05 to 60:00. Typing accepts "90" and "1:30" as the same duration.
  - Timed exercises show no weight or reps controls. "last: 1:00, 1:00, 0:45" shows previous durations.
  - Personal best is the longest duration ("1:30"), and the chart plots the longest per workout.
  - Swapping between timed and untimed exercises gives sets of the right kind.
  - Backups keep durations; a timed set with missing, zero or negative seconds is rejected, and so are seconds on an untimed exercise.
- [ ] Run `npm test`; expect FAIL. Implement, then run again; expect PASS. Commit "Add timed exercises".

### Task 10: Install, offline and phone check

**Files:** Modify `vite.config.ts`, `index.html`, `README.md`; create `public/` icons (192, 512, maskable 512, Apple 180), `playwright.config.ts`, `e2e/workout.spec.ts`.

- [ ] Write failing browser tests against `vite preview`, viewport 390 × 844:
  - Create a routine, log a set, reload mid-workout, finish, and see it in History.
  - After the service worker is ready, go offline, reload, and log a set.
  - At 320 px, no screen scrolls sideways and every visible button and link is at least 48 px high.
- [ ] Run `npm run e2e -- --trace off`; expect FAIL. Configure vite-plugin-pwa: name "Workout Tracker", `display: 'standalone'`, all assets precached. Updates use `registerType: 'prompt'` with a "Reload to update" message, so a workout is never interrupted.
- [ ] Run `npm test && npm run build && npm run e2e -- --trace off`; expect PASS. Screenshot each screen at 390 px and fix visual problems.
- [ ] Document running, building and adding to a home screen in `README.md`. Commit "Add offline support and phone tests".
