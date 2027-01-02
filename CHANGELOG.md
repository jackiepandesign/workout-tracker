# Changelog

What changed for the person using the app, newest first. The reasons are in the [process log](docs/process.md).

## Not live yet

On the branch `claude/principles-loop`. What was tested, and how, is in the [backlog](BACKLOG.md).

### Added
- **Supersets.** Link two or more exercises once, and **Done** shows the next one after every set. Starting the same routine
  again remembers it.
- **A clock for timed sets.** **Start** counts the hold, sounds at the planned time and goes on. **Done** logs the time held.

### Changed
- The weight of a done set goes on to the sets after it that had the same one. In an exercise done for the first time, the reps
  or time do too. Warmups and pyramids stay as they are, and correcting the set corrects the others.
- A suggestion no longer offers less weight than is already on the bar.

## Version 3 (1 January 2027, live)

### Added
- A summary after finishing a workout: time, sets, reps and volume against the last time, new bests, each exercise
  against its last time, and sets per muscle. It can be opened again from any past workout.
- **Export CSV** in Settings: every set in a row, for a spreadsheet.
- A row of all exercises above **Done**, each one tap away, with a thin line that shows progress.

### Changed
- A light, open look with one card for each subject, and the Instrument Sans typeface.
- The "Signals" colors: green is done, blue is rest, violet is a suggestion, yellow is a new best.

## Version 2 (1 January 2027)

### Added
- The home screen shows which routine is next and the days worked out this week.
- Suggestions for when to add weight, reps or time. They change nothing until accepted.
- A calendar, sets per muscle, charts and new bests in the history.
- Editing past workouts.
- Swapping an exercise puts ones done before, for the same muscle, first. Routines can have rep targets and notes.

### Changed
- Logging shows one exercise at a time, with one big **Done** button.

### Fixed
- The second tap of a double tap no longer answers a question that has just come up. This also went out as a fix to
  version 1.

## Version 1 (30 December 2026)

- Routines, logging with last time's numbers filled in, and a rest timer.
- Notes, swapping an exercise during a workout, and timed exercises.
- History, personal bests and a chart for each exercise.
- Backup and restore. Works offline from the home screen.
