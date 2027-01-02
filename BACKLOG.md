# Backlog

Friction found by doing whole workouts in the running app, by touch, on a 390 × 844 screen, with made-up workouts. Ranked
by the [principles](PRINCIPLES.md): the owner's real gym use first. Effort is counted in taps, typing and scrolling.

## Round 1: a whole Day 3, 2 January 2027

What was done: one deadlift set as planned, two at 185 instead of 155, the incline press swapped for bench because the
bench was free, 10 lb more on it, leg curls and dumbbell curls as a superset, an exercise the app does not have, one
wrong set corrected, and Finish. Nothing broke and a planned set is one tap. The friction is in everything else.

| # | Friction | Effort | Status |
| --- | --- | --- | --- |
| 1 | **A changed weight is forgotten after each set.** Set 2 at 185, and set 3 is back at 155. | 3 bench sets 10 lb heavier: 9 taps, 6 of them repeats. 2 deadlift sets at 185: 4 taps and typing it twice | Fixed in round 1 |
| 2 | **An exercise done for the first time forgets too.** Every set starts at 0 lb × 8. | 3 sets: 9 taps and 6 numbers typed | Fixed in round 1 |
| 3 | **The suggestion ignores what you did.** After 185, it still says "Try 160", and its button would lower the weight. | Wrong advice mid-set | Fixed in round 1 |
| 4 | **A superset needs a tap to change exercise after every set.** | 3 rounds: 5 extra taps | Fixed in round 2 |
| 5 | **Adding an exercise leaves the list open on top.** The new one has to be found in the list and tapped. | 1 extra tap, and it looks as if nothing happened | Open |
| 6 | **"New exercise" comes above the match.** Searching "Cable crunch" finds it, but the button above it opens a form that ends in "already exists", with no way to use it. | Dead end | Open |
| 7 | The muscle of a new exercise starts at Chest, so it is easy to save a wrong one. | Wrong counts later | Open |
| 8 | Long names are cut off in the row of exercises ("Incline dumbbel…"). | Slower to find | Open |
| 9 | The summary calls leg curl "Same" when one set had two reps fewer. | Less clear progress | Open |

![Set 2 changed to 185, then set 3 back at 155, with Try 160 above](docs/loop/r1-weight-forgotten.webp)
*1 and 3: set 2 is changed to 185. Set 3 is back at 155, and the suggestion still says 160.*

![A new exercise at 0 lb, and its second set at 0 lb again](docs/loop/r1-new-exercise.webp)
*2: the first set was 50 × 12. The second starts at 0 × 8 again.*

![Leg curl and dumbbell curl in turn](docs/loop/r1-superset.webp)
*4: after each set, the other exercise has to be picked in the row.*

![A search that finds the exercise, and the form that then refuses it](docs/loop/r1-already-exists.webp)
*6: the exercise is there, but the big button above it leads to "already exists".*

![The list still open after adding an exercise](docs/loop/r1-list-stays-open.webp)
*5: Sled push was just added. The list is still on top.*

### Pass/fail criteria, written before coding

The issue: **1**, with 2 and 3, because they are the same moment. It happens several times in a workout and is the owner's
worst friction: "changing it is quick".

1. Changing the weight of a set also changes the later sets of that exercise that are not done and had the same weight.
   You see it at once in their lines.
2. Sets with another weight (a warmup, a pyramid), earlier sets, done sets and other exercises never change.
3. Stepping past another set's weight does not pick that set up: 100, 110, 110 with the first raised to 115 gives 115, 110, 110.
4. Changed reps do not carry when there is a last time or a target, because fewer reps in one set is not a new plan.
   For an exercise with neither, they carry like the weight.
5. Three bench sets 10 lb heavier: at most 5 taps (9 before). Three first-time sets at 50 × 12: at most 5 taps (9 before).
6. A suggestion never offers to lower a weight that was set above it.
7. A set as planned is still one tap. A change survives a reload, and if it cannot be saved, the app says so as before.
8. All unit and browser tests pass, with new ones for 1 to 4 and 6.

### Test, try 1 of 3: failed

A fresh tester judged the criteria in the running app. Criteria 1 and 3 to 7 passed. **2 failed:** after "Use 115", correcting
set 1 pulled the other sets down to its weight. They also found that making set 1 a warmup (110 to 45) pulled every set
down to 45. That met criterion 1 as written, so the criterion was wrong: it made a silent wrong number likely.

Criterion 1 now reads: ... had the same weight, **unless the new weight is less than three quarters of it, which is a warmup or a
one-off.** The sets that follow are settled at the first change, and a set changed in any other way stops following.

### Test, try 2 of 3: failed

Another fresh tester. The failures of try 1 were gone, but numbers tried on the way still leaked: 135, then 45 for a warmup,
set every set to 45, and a retry after a failed save left the other sets behind. **1, 2 and 7 failed.**

Both tries carried a number while it was still being changed, and each fix needed another rule. So the design was dropped, not
patched. **Now the numbers go on when the set is marked done.** What was lifted counts, not what was typed on the way, and
correcting a done set changes that set only. Criterion 1 loses "at once": the next set opens with the new weight. In
criterion 3, the stepping only has an effect once the set is done. The rest stays as written.

### Test, try 3 of 3: passed

A third fresh tester: criteria 1 to 7 pass, and all failures of tries 1 and 2 are gone. 8 passes as well.

They found one more way to log a wrong number. Type 155 instead of 115, tap **Done**, correct set 1: sets 2 and 3 stayed at 155.
This was fixed before the commit, and is checked again by the tester of round 2: **correcting a done set also corrects the
sets that got their number from it,** until a later set is done. "Correcting a done set changes that set only" no longer holds.

| | Before | After |
| --- | --- | --- |
| Three bench sets 10 lb heavier | 9 taps | 5 taps |
| First-time exercise, 3 sets of 50 × 12 | 9 taps, 18 keys | 5 taps, 6 keys |
| Two deadlift sets at 185 | 4 taps, 8 keys | 3 taps, 4 keys |

![Before and after: the weight stays for the next set](docs/loop/r1-before-after.webp)

Found by the testers and left open:

| # | Friction | Status |
| --- | --- | --- |
| 10 | A lighter day, more than a quarter below last time, has to be entered for every set, because it looks like a warmup. | Open, for the owner |
| 11 | "Use" can lower a weight that was typed but not confirmed yet, or a longer plank. | Open, rare |
| 12 | Impossible weights such as 999999 are accepted. | Open, rare |
| 13 | A lifter type that wants more decided for them could be an option one day (the owner's idea). | Idea |

## Round 2

Day 1 on a small phone (375 × 667), with a superset, a note, a look at the history and a plank, ended early. Made-up data.

| # | Friction | Cost | Status |
| --- | --- | --- | --- |
| 4 | **A superset has to be steered by hand.** The app stays on the exercise after each set, so the other one has to be found in the row and tapped, out of breath, five times. | 3 rounds: 11 taps, 5 of them only to get around | Fixed in round 2 |
| 14 | **No clock for a plank.** The set says 0:55, but nothing counts it. The rest timer runs instead. | Needs another app, mid-set | Fixed in round 3 |
| 15 | On a small phone the rest timer covers Swap, Note and Add set. | A scroll for each | Open |
| 16 | Older numbers of the current exercise are four taps away, and one more to come back. | 5 taps | Open |
| 17 | Starting a day other than the next one: its Start button opens below the edge. | 2 taps, 2 scrolls | Open |
| 9 | Again "Same" in the summary: 16, 18, 17 after 18, 18, 18. | Unclear progress | Open |

![Each round of a superset needs a tap in the row after every set](docs/loop/r2-superset-before.webp)

### Pass/fail criteria, written before coding

The issue: **4**, the owner's second-worst friction ("swaps and supersets"), and it repeats after every set.

Guide, not decide: the app does not guess that two exercises belong together. The user says so once, and the app remembers.

1. From an exercise, at most 2 taps make a superset with any other exercise of the workout. More than two can be in it.
2. After **Done** the app shows the next exercise of the superset that has sets left, round and round. When one has none left
   it goes on with the others, and after the last set to the next exercise, as before.
3. Three rounds of two exercises: at most 8 taps the first time (11 before), and 6 the next time, because starting the same
   routine again remembers it. It is always visible that it is a superset, and with what.
4. Ending the superset is at most 2 taps and changes no numbers. Going to another exercise by hand still works at any time.
5. Swapping an exercise keeps its place in the superset. Removing one leaves no superset of one.
6. Without a superset, nothing moves differently and nothing takes more taps.
7. It survives a reload, and a backup and restore. Older backups and workouts still open. A failed save says so.
8. Nothing is cut off at 320 px wide, and every target is at least 48 px high. All unit and browser tests pass, with new ones.

### Test, try 1 of 3: passed

A fresh tester: 1 to 7 and the layout in 8 pass, and so do all tests. Nothing they tried marked a set of the wrong exercise,
including double taps across the move. The last fix of round 1 holds too. Three gaps they found were closed before the
commit, and are checked again in round 3:

- One swap made the app forget the superset the next time.
- After correcting a set by hand, the app stayed there and lost the turn.
- "Next" went past a superset that still had sets left.

| | Before | After |
| --- | --- | --- |
| Three rounds of two exercises | 11 taps | 8 taps, and 6 the next time |

![Before: each exercise has to be found. After: said once, and the app moves on](docs/loop/r2-before-after.webp)

| # | Friction | Status |
| --- | --- | --- |
| 18 | The full rest starts after every set of a superset, also between the two exercises. | Open, for the owner |
| 19 | Picking an exercise that is already in another superset moves it without saying so. | Open, rare |

## Round 3

A phone with no history: an empty workout, built on the go from squats, pulldowns and a plank. Made-up data.

| # | Friction | Cost | Status |
| --- | --- | --- | --- |
| 14 | **No clock for a plank.** Seen again: the screen says 0:30 and nothing counts it, while the rest timer counts something else. | Another app or a guess, every timed set | Fixed in round 3 |
| 20 | **Adding an exercise is hidden once all sets are done.** The big button says Finish, and the way to add is behind "1 of 1". | 2 taps to find it | Open |
| 5 | Again: after adding, the list stays open on top. | 1 extra tap, every time | Open |
| 21 | A first set starts at 0 lb, and **Done** accepts it. | A set of 0 lb is easily logged | Open |

![A plank that says 0:30, with no way to time it](docs/loop/r3-plank-before.webp)

![After the last set only Finish is offered, and an added exercise stays behind the list](docs/loop/r3-add-before.webp)

### Pass/fail criteria, written before coding

The issue: **14**. 5 and 20 cost taps, but this one cannot be done in the app at all. The owner: "it'd also suck to need
something in the moment only to discover its not there mid workout".

1. A timed set that is not done has **Start**, without scrolling at 375 × 667. One tap starts a clock, in large numbers.
2. It sounds once when the planned time is reached and then goes on counting, so that a longer hold counts.
3. **Done** logs the time that was held, at the moment of the tap. Start and Done: 2 taps for a set with the right time.
4. Without Start, **Done** logs the planned time in one tap, as before.
5. Cancel stops the clock and leaves the planned time as it was. Nothing is logged without **Done**.
6. Starting ends the rest, so that only one clock runs and no rest sound comes in the middle of a hold.
7. The clock goes by the time of day: leaving the screen, a locked phone or a reload does not stop it or make it drift.
   It ends when the set is removed, swapped away or done.
8. Exercises with weight and past workouts look and work as before. A failed save says so and loses no held time.
9. All unit and browser tests pass, with new ones. Nothing is cut off at 320 px, and targets are at least 48 px high.

### Test, try 1 of 3: failed

A fresh tester: 1 to 6, 8 and the layout in 9 pass, and the three fixes at the end of round 2 hold. **7 failed on its last
clause:** logging another set ended the clock as well. Worse, with set 2 held out of order, a reload showed set 1 instead,
and **Done** then logged set 1 and dropped the real time. One unit test failed too: two tests shared one fake sound player.

- Fixed: the set being held is the one that opens, also after a reload.
- Fixed: Cancel asks first once a hold is longer than 10 seconds. A stray tap could lose it.
- **Criterion 7 changed,** not the app: the clock also ends when another set is logged. Someone logging a bench set is no longer
  in a plank, and a clock left running would give the plank a time of many minutes. This is a judgement the owner can overrule.

### Test, try 2 of 3: failed, narrowly

Another fresh tester: all nine criteria pass, and in two whole workouts every stored number matched what was entered. But the fix
"the set being held is the one that opens" **missed Undo**: undoing set 1 while set 2 was held hid the clock, and **Done** then
lost the real time. Fixed, with two relatives: closing a corrected set in a superset moved away from the plank, and **Remove**
dropped a running hold without asking.

### Test, try 3 of 3: passed

A third fresh tester: all nine criteria and every fix from try 2 pass. All 673 unit tests and 69 browser tests pass on the same code.

![Before: no clock. After: Start, counting, and reached](docs/loop/r3-before-after.webp)

Left open, because the code that was tested should be the code that is kept:

| # | Friction | Status |
| --- | --- | --- |
| 22 | Opening another set or exercise hides a running clock without a sign, and it makes no sound there. Logging a set there ends it. | Open, unlikely |
| 23 | Removing the whole exercise from the list drops a running hold without asking. | Open, rare |
| 24 | With sets done out of order and a plank held elsewhere, Undo opens the first set left, not the undone one. | Open, very rare |
| 25 | Trying **Done** again after a failed save adds the seconds in between. | Open, very rare |
| 26 | No time to get into position after **Start**. | Open, for the owner |

## Not tested

A real phone: its keyboard, the sound in iOS, a locked screen. All of this was done in a phone-sized Chromium, by touch.
