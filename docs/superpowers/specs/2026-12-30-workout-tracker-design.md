# Workout tracker design

**Intent:** log strength workouts between sets, one-handed, on a phone. The request was "a workout tracking app for the gym, mostly going to access using my phone". The design below was proposed in conversation and accepted; items marked *(call)* were added while writing it up.

## What it does

- **Start:** tap a saved routine (such as "Push day") or start an empty workout. Routines can be created, edited and deleted.
- **Log:** each exercise shows the previous session's numbers, pre-filled. Adjust weight and reps with large − / + buttons, or tap the number to type *(call)*. Tap Done to finish a set. Sets and exercises can be added or removed.
- **Rest timer:** starts when a set is finished. Default 90 seconds, adjustable in Settings *(call)*.
- **Exercises:** about 40 common lifts included; users can add their own.
- **History:** past workouts, plus a progress chart and personal best per exercise. A past workout can be deleted, not edited *(call)*.
- **Interruptions:** closing the app or locking the phone never loses the active workout or the timer's place.
- **Units:** pounds by default, switchable to kilograms. Old sets are converted for display.
- **Backup:** export everything to a file, and restore from that file *(call: a backup is useless without restore)*. Restore replaces all current data after a confirmation.

### Added 2026-12-30 at the user's request

- **Swap:** replace an exercise mid-workout without changing the saved routine. Sets already done stay with the old exercise *(call)*.
- **Notes:** an optional note on an exercise, such as the grip or machine. Routines can hold one too, and last time's note shows beside last time's numbers *(call)*. Different grips count as one exercise.
- **Timed exercises:** such as planks, logged as a duration. The personal best is the longest. There is no built-in stopwatch *(call)*.

## Rules

- Each set stores the weight and unit it was entered in, so switching units back and forth never changes logged numbers.
- One active workout at a time.
- Finishing keeps only sets marked done. With none done, the app offers to discard instead.
- Personal best is the heaviest set, ties broken by reps. For exercises only ever logged at zero weight (pull-ups), it is the most reps. The chart uses the same measure per workout.
- − / + steps: 5 lb or 2.5 kg, and 1 rep. Nothing goes below zero.

## Constraints and known limits

- Phone first: designed at 390 px wide, usable at 320 px, tap targets at least 48 px.
- Works offline after the first load. No account, server or tracking.
- Data lives only on the device; clearing browser data erases it. No sync.
- On iPhone, the home-screen app and Safari keep separate data, so the app should be added to the home screen before logging anything. Settings says this.
- A web app cannot reliably sound an alert while the phone is locked. The timer is correct on return, and beeps only if the app is open.

**Not included:** cardio tracking, social features, meal logging, choosing or setting up a web host.

## Approaches

1. **Web app added to the home screen (chosen):** no app store, works offline, one codebase. Costs: no sync, no locked-phone alerts.
2. **Web app with accounts and a server:** syncs across devices, but needs sign-in, hosting and upkeep.
3. **Native app:** best timer alerts, but needs app-store or developer-account distribution.

**Left to the builder:** visual styling within the constraints, exact wording, starter exercise list.
