# Version 2 design

**Intent:** version 1 records sets well, but asks for too much scrolling and gives no guidance. Version 2 guides a 4-day plan one exercise at a time, for someone who changes exercises on the fly. The user approved the sketch in conversation; items marked *(call)* were settled while writing it up. Everything in the version 1 design still holds unless changed here.

## What changes

- **Logging, one exercise at a time:** the current set is large, finished sets shrink to one line, and a single Done button stays within thumb reach. After an exercise's last set, the app moves to the next one with sets left. A list of the workout's exercises lets the user jump anywhere. Tapping a finished set reopens it to correct or undo.
- **Tab bar:** hidden while logging, with a clear way back to the other screens *(call: the space goes to the set)*.
- **When to go heavier:** each exercise has a rep target. The app suggests the next step and the reason. Suggestions are never filled in by themselves; one tap applies them to the sets not yet done *(call: an ignored suggestion must not end up in the record)*.
- **Faster swaps:** the same muscle first, and within it exercises done before, most recent first.
- **Home:** the next routine in the rotation first, with one large Start button; then this week's workouts; then the other routines. Starting an empty workout becomes a secondary action.
- **Progress:** a message when a set beats the personal best, sets per muscle this week and last week, and a month calendar.
- **Screen stays on** during logging where the phone supports it, with a setting to turn it off.
- **Past workouts can be edited:** date, sets, notes, adding and removing sets and exercises.
- **Look:** cleaner, with less on each screen.

## Suggestion rules *(call)*

Based on recent sessions of that exercise. The working weight is the heaviest weight of the last session; only sets at that weight count.

- **Target:** the routine's rep target. If it has none, the reps done most often, and on a tie the higher number. A target that is too high only keeps the weight the same; one that is too low pushes it up, so every doubt goes to the higher number. So 10, 8, 6 means 10; 6, 12, 11 means 12; 12, 12, 25 means 12; 12, 15, 20 means 20. Someone who wants to move up sooner sets a target in the routine. This is read from the first of the latest unbroken run of sessions at this working weight, so that following the advice does not raise the target. If the weight had just gone up to this run by no more than one step or 10%, whichever is larger, the target of the run before it still holds when it is higher: falling reps after an increase mean "stay", never "add more".
- **Heavier:** at least two sets at the working weight, all at or above target: suggest one step more (5 lb or 2.5 kg).
- **Reps first:** if that step is more than 10% of the working weight, suggest 3 more reps than the target instead, until every working set reaches that; then the step.
- **No weight:** once every set reaches the target, suggest 2 more than the lowest set of the last session. Timed: once every set matches the longest, suggest 5 more seconds.
- **Otherwise:** keep the weight and aim for the target on every set.
- **None:** no history, or the last session is more than 28 days old.

## Constraints

- The app is in use. Data already on the phone, including a workout in progress during the update, and version 1 backup files must keep working without any step from the user.
- All earlier guarantees about saving, double taps, units and offline use still hold.
- At 390 × 844, an exercise with 4 sets fits without scrolling while the rest timer runs. At 320 × 568, Done is always visible.

**Not included:** accounts, syncing, cardio, reordering routines (they sort by name).

## Approaches

1. **Rework the screens on the existing storage and rules (chosen):** keeps the tested saving logic and the user's data.
2. **Rewrite from scratch:** more freedom, but risks the parts that protect logged sets.
3. **Restyle only:** quick, but leaves the scrolling and the lack of guidance.
