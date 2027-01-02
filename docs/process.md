# Process log

How this app went from one sentence to a tool used in the gym: what was asked, what was tried, what was rejected and why.

**Roles.** The owner set the direction, used the app in real workouts, judged every design and made the decisions.
Claude Code, an AI coding agent, planned, designed options, wrote the code and tested it. Quotes are the owner's own
words, shortened in places. Times are left out; dates are in UTC.

![The logging screen in version 1, version 2 and the current design](images/evolution.webp)
*The same screen three times: version 1, version 2 and the current design. All screens show made-up workouts.*

## In short

| | |
| --- | --- |
| **Before** | Workouts were written down in a notes app |
| **Situation** | Mid-workout, out of breath, one hand, a few seconds |
| **Approach** | Publish early, use it in the gym, and let that feedback lead the design |
| **Turning points** | Two visual directions rejected; navigation rebuilt after one real workout; color chosen by meaning |
| **Result** | An offline web app, used for real workouts, with 643 unit tests and 69 browser tests passing |

## What the process shows

1. **Real use beats opinion.** Previous and Next looked fine on screen. One workout with supersets showed that they were not.
2. **Rejecting is progress.** Each "no" was specific, so each one became a rule in the [design brief](design/brief.md).
3. **References are for principles.** Copying a shape from an admired app was the clearest mistake, and was called out at once.
4. **Color has to earn its place.** The palette was picked by what each color tells you, not by how it looks.
5. **Safety before style.** Data, offline use, speed and 48 px tap targets were fixed limits for every design.

## The log

### 30 December 2026: version 1

**The request.** "build me a workout tracking app for the gym. Mostly going to access using my phone." Then: "before you
begin create a plan", and "Build with subagents".

- *Done:* a [design](superpowers/specs/2026-12-30-workout-tracker-design.md) and a
  [plan](superpowers/plans/2026-12-30-workout-tracker.md) first, then one agent for each part and a review of each.
- *Decided:* a web app that installs to the home screen, with all data on the phone. No account, no server, no app store.

**Real data, early.** The owner gave their past workouts from a notes app, to start with a history, and asked for
questions before any file was made. They also set a limit: "Don't commit them to the GitHub repo."

- *Done:* unclear entries were asked about, not guessed. The file went to the owner only.
- *Changed by it:* real logs showed needs that the plan had missed. Swapping an exercise mid-workout, notes for grips, and
  timed exercises were added (`5918ae0`, `07e5465`).

**Publishing.** "yes, merge and publish it once the fixes pass". The final review found issues, they were fixed
(`c44214c`), and the app went live on GitHub Pages.

### 1 January 2027: version 2

**The request.** "make this 100x way better in every way".

- *Read as:* less to do in each set, and help with what to do next. It became a
  [written design](superpowers/specs/2027-01-01-version-2-design.md) before any code.
- *Done:* one exercise on the screen at a time, suggestions from past sessions, a home screen that knows what is next,
  a calendar and charts, and editing past workouts.
- *Found while testing:* a fast double tap could answer a question that had only just appeared. It was fixed in the live
  version 1 at once and did not wait for version 2 (`181185c`).

**Trust before publishing.** The owner asked "can i preview this before publishing?" and whether a release could be undone.

- *Done:* a private preview with made-up workouts, and tests of both ways: updating a phone in the middle of a workout,
  and going back. Then: "Great, go ahead with v2".
- *Rule since then:* nothing goes live without the owner's yes.

### 1 January 2027: finding the look

**The brief.** The owner paused the build for a design phase: "calm and precise, like a good watch. Elegant and clean, but
alive." References were Apple, Hims and Anduril, "for their principles and not to copy".

**Direction 1: three studies. Rejected.** "way off from what I had in mind". Features came first again, and design moved to
its own branch.

**Direction 2: a mockup from screenshots the owner chose. Rejected.** "you took the screen shots too literally". Its weight
plates were "a direct attempt at copying", and "a lot of the features or functions were lost". The open feel was liked.

- *Learned:* take the principle, not the motif. Design on the real app, where no function can go missing.

**Direction 3: the real app, restyled. Kept** (`9855c15`). Light and open, large numbers, one dark button on a screen, every
function in place.

**Feedback on direction 3**, from looking at it and from using version 2 in the gym:

| What the owner said | What changed |
| --- | --- |
| "Everything reads as one long related scroll right now." | One card for each subject (`f17a447`) |
| Previous and Next "became an issue when i wanted to do supersets or when i needed to skip ahead while waiting for equipment" | A row with every exercise, one tap to any (`6234f5c`) |
| "lets see progress at the bottom of the page [accompanied] by a thin stepped progress indicator" | A thin line with a step for each exercise, above Done (`6234f5c`) |

### 1 January 2027: after the last set

**The request.** A summary with metrics after Finish, a way to end a workout early that asks first, and a CSV export for
spreadsheets (`61ce2ba`).

- *Decided:* the summary answers "how did it go compared with last time?". A total alone says little, so each number comes
  with its change.
- *Dropped on purpose:* an End button was built, then removed. Ending early was already possible behind "1 of 4", and the
  owner chose a quieter screen over a second way to do it.
- *Details in the CSV:* a row for each set, weights as logged, and text that a spreadsheet could run as a formula made harmless.

### 1 January 2027: color

**The request.** "i like base white but i think there can be room for more meaningful use of color", with options to compare.

![Four color directions on the same five screens](images/color-options.webp)

| Option | What color means | Outcome |
| --- | --- | --- |
| Work & rest | Coral for effort, blue for rest | Not chosen |
| **Signals** | Green done, blue rest, violet suggestion, yellow new best | **Chosen:** "the strongest intuitive use of color" |
| Days | A color for each routine | Not chosen |
| Muscles | A color for each muscle group | Kept for later: "could be useful visual comparison tool" |

- *How they were compared:* on the real, working app with a switch between them, not as swatches.
- *Checked by calculation:* text contrast, and whether color-blind readers can tell neighboring colors apart. The Days and
  Muscles colors failed at first and were corrected.
- *Found while building it in:* Close, Back and the current exercise were green too, which read as "done". They became black,
  so that each color keeps its one meaning.

**This log.** The owner asked for a record of the process and for documentation fit to show others.

### 1 January 2027: version 3 goes live

**The decision.** "Publish new look", after trying it in the preview.

- *Done:* the look, the summary, the CSV export and this documentation went live together as version 3. How workouts are
  stored did not change, so the ones on the phone stay as they are.

### 1 January 2027: the app icon

**The request.** "Redesign the icon", because the first one was still neon green.

![The icons shown in each round](images/icon-rounds.webp)

| Round | Idea | What the owner said |
| --- | --- | --- |
| 1 | Symbols from the app: a W, sets, the rest timer | "i dont like any of the options" |
| 2 | Three directions: bold shape, depth, type | "still no good", with four icons they find strong |
| 3 | Things from the gym, with one heavy mark and few colors | "Refine the tally" |
| 4 | The tally in four drawings and six colors | "still dont like these. just rework the og icon for now to match the new aesthetic." |

- *Round 5:* the barbell from the first icon, slimmer and rounder, in white on the app's green (`017f8cf`). "still not
  good. skip for now. will revisit"
- *Outcome:* paused. The first icon stays until there is a better one, and nothing from these rounds went live.
- *Learned:* asking for icons the owner likes should have come before round 1, not after round 2.

### 2 January 2027: from principles to fixes, in a loop

**The request.** Write down who the app is for and what great feels like. Then, up to three times: do a whole workout, log what
gets in the way, fix the worst of it, and let someone else try to break the fix.

**The interview.** Four questions, and [PRINCIPLES.md](../PRINCIPLES.md) from the answers. It settles arguments: real use in the gym
comes first, then another lifter, then the portfolio. "It shouldn't get in the way, but it's there when I need it."

| Round | Worst friction found | Result | Tries |
| --- | --- | --- | --- |
| 1 | A changed weight was forgotten after every set | 3 sets 10 lb heavier: 9 taps, now 5 | 3 |
| 2 | A superset had to be steered by hand | 3 rounds: 11 taps, now 8, and 6 the next time | 1 |
| 3 | A plank had no clock | Start and Done, with the real time logged | 3 |

![Before and after: the weight stays for the next set](loop/r1-before-after.webp)

- *Criteria first:* what counts as passed was written in [BACKLOG.md](../BACKLOG.md) before any code. Taps were counted, not guessed.
- *A fresh tester each time:* an agent that had not seen the code being written. Each one found something real, also in the
  versions that passed.
- *Thrown away:* the first two designs of round 1. They passed on a weight while it was still being typed, and every fix needed
  another rule. Passing it on when the set is done needed fewer, because what was lifted is what counts.
- *Guide, not decide:* the app does not guess that two exercises are a superset. It is told once, and remembers.
- *Criteria that were wrong:* two were changed after a test, each with the reason next to it.
- *A wrong picture:* the first before-and-after image of round 1 showed the new version twice. It was found by looking at it, and
  taken again from the old code.
- *Commits:* `dc60796`, `dfc82e4`, and the one that adds this entry. Not merged and not live.

## Next

- Richer analytics, with the muscle colors for comparison.
- The app icon, when the owner returns to it. Start from the icons they find strong, not from these rounds.

## Keeping this log

Each round of work adds an entry: what was asked, what was decided and why, what was rejected, and the commits. No real
workout data, personal details or other apps' screenshots go in, because this repository is public.
