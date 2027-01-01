# Design brief

How the directions came about and why two were dropped is in the [process log](../process.md).

## Current direction: the real app, restyled

After the mockup, the owner said: too literal a copy of the references, the weight plates have no place here, the open
feel is right, and features were missing. So:

- No motif taken from another app. Nothing is drawn that does not say something about the workout.
- Every screen and function of version 2 stays. The look is `src/look.css` on top of `src/styles.css`.
- Open, but not one long scroll: each subject on a page has its own white card (the next workout, the week, the
  routines, a month), with thin lines between the rows in it. While logging, only the open set is a card.
- Size and tone carry the order, not weight. One dark button on a screen.
- Motion is short and never in the way: the rest field empties, a new best arrives. None with reduced motion.
- Type: Instrument Sans (SIL Open Font License), bundled in `src/fonts` so that it works offline.
- Moving between exercises: a row of all of them above Done, one tap to any, with a thin step for each exercise. In the gym,
  Previous and Next meant a lot of back and forth in supersets and when skipping ahead.
- Finishing a workout leads to its summary: totals against the last time of the same workout, new bests, each exercise
  against its last time, and sets per muscle. Ending early stays in the list of exercises, at the owner's wish.
- Color, chosen by the owner out of four directions: "Signals". On near-white, each color says one thing: green is done,
  blue is rest, violet is a suggestion, yellow is a new best. The main buttons stay black.
- Kept for richer analytics later, as the owner likes the idea: a color for each muscle group, always beside its name.
  Chest #cf3f5c, Back #2a69d0, Shoulders #c9660c, Arms #7a4bd0, Legs #3f8a1e, Core #0087a8. In this order, neighbors stay
  apart for color-blind readers. Only for comparing muscles in charts, where they cannot be taken for the signals.
- Green is never used for links, buttons or the current exercise, which would read as done. Those are ink.

# Earlier directions, kept for the record

## Second direction (from the screenshots the owner chose)
This replaces what it contradicts below: the app is light, and glass is allowed where something floats over content.

*What they like:* clean and open; elegant shapes; a clear grid and clean type. And: modern, still elegant, but more industrial; a simple palette with soft accents.

- **Open light space.** One calm two-tone headline per screen: the fact in ink, the detail in gray.
- **Tall rounded shapes.** Weight and reps are two capsules, plus on top, minus below, the number in the middle.
- **One solid object.** Each routine day is a weight plate with its number cut into it, in its own soft color.
- **One signature.** A pearl riding a curve: it shows progress, and it is the rest timer.
- **Color means state.** Quiet while lifting, a full color field while resting, another for a new best.
- **Two finishes to choose from.** Sand: warm, soft, Figtree. Steel: white, tighter, more industrial, Inter Tight. Both fonts are under the SIL Open Font License.

The clickable study is `mockup.html`, with made-up workouts.

## First direction

**The feeling:** calm and precise, like a good watch. Elegant and clean, but alive.
**The moment that matters:** breathing hard, phone at arm's length, one thumb, a few seconds. If a choice looks beautiful but is slower there, it loses.

Studied 1 January 2027, on the references' live sites at phone size (Anduril also at desktop size).

### Apple: clarity
*Seen:* one idea per screen. A 32 px semibold name, one short line, one filled action and one quiet one. Three text sizes do nearly all the work. Sentences are two to four words. Color comes from the product, not the page. Transitions of 0.24 to 0.32 s. The watch faces carry very large numerals with small supporting readings around them.
- **One job per screen, one loud action.** Everything else gets quiet.
- **Hierarchy comes from size and space,** not from boxes and borders.
- **Motion explains what changed,** then stops.

### Hims: warmth
*Seen:* whole sections flood with one unexpected color: clay brown, deep ink blue, brick red, amber. Buttons take a darker or lighter tone of the field they sit on. Large, light-weight headlines with tight spacing. Very generous space and large soft corners. Two-tone headlines. Plain, confident words.
- **Color is the room, not the accent.** Use a full field with tones of itself.
- **Space reads as confidence.** Fewer things, each with room.
- **Talk like a calm person,** never like a coach shouting.

### Anduril: precision
*Seen:* everything hangs on one strict grid with hairline rules. Near-square 2 px corners. One typeface: bold name, regular line beneath, tiny spaced labels. Fields of black, mineral grey, bone and olive. Markings on the hardware itself (numbers, ticks, station labels) are the only ornament, and each means something.
- **Every mark carries information.** If a line or tick measures nothing, remove it.
- **Alignment is the decoration.** Shared edges, shared baselines.
- **Technical detail stays small and true,** next to something very large.

### What that makes ours
1. **The number is the hero.** Weight and reps are the largest things on the logging screen; time is the largest thing while resting.
2. **The rest timer is the app's face,** the thing you'd recognise it by.
3. **Color has a job:** it tells you which state you are in (working, resting, done) before you read.
4. **Alive means it answers you.** Numbers roll, the finished set settles, a new best has its own moment. Under 400 ms, never blocking the next tap, and still clear with motion off.
5. **Few containers.** Space, alignment and type separate things first; a filled shape is for something you touch.

### We reject
Default dark cards, neon green, stacks of outlined boxes, decorative gradients, glow and glass, template dashboards, hype words, emoji, confetti. Also the easy cliche of each idea: black and gold "luxury watch", cream with a serif and terracotta "wellness", black with a monospace font "hacker terminal".
