# Workout Tracker

A web app for logging strength workouts on your phone. It works offline and needs no account.

**[Open the app](https://jackiepandesign.github.io/workout-tracker/)** · [How it was made](docs/process.md) ·
[Design brief](docs/design/brief.md) · [Changelog](CHANGELOG.md)

![Four screens of the app: the next workout, logging a set with the rest timer running, the summary of a finished workout, and the history](docs/images/screens.webp)

*Shown with made-up workouts. The light look is on the design branch and is not in the live app yet.*

## Why it is the way it is

It is made for one moment: breathing hard, phone at arm's length, one thumb, a few seconds.

- **One exercise fills the screen**, with last time's numbers already filled in. Most sets take one tap.
- **Every exercise is one tap away**, for supersets and for skipping ahead when equipment is taken.
- **Color says one thing each:** green is done, blue is rest, violet is a suggestion, yellow is a new best.
- **Accidents do nothing.** The second tap of a double tap is ignored, and ending a workout early asks first.
- **Your data stays yours.** It lives on the phone, works without a signal, and comes out as a backup or a spreadsheet.

## What it does

**Before a workout**

- The app shows which routine is next, based on the last one you finished, and starts it in one tap.
- You see the days you worked out this week.
- A routine can hold the number of sets, a rep target and a note for each exercise.

**During a workout**

- One exercise fills the screen, with last time's numbers filled in. Tap **Done** after each set, and the
  app moves on to the next set or exercise.
- A rest timer starts after each set. Add or take off 15 seconds, or skip it.
- From your last sessions, the app suggests when to add weight, reps or time, and when to stay where you are. A
  suggestion changes nothing until you tap **Use**.
- Swap an exercise if the equipment is taken. Exercises for the same muscle that you have done before come first.
- A new personal best shows as soon as you log it.
- The row above **Done** goes to any exercise, and the line over it shows how far you are. Tap **1 of 4** next to it to
  add or remove an exercise, or to finish early.
- Exercises such as planks are logged by time.

**After a workout**

- A summary compares your time, sets, reps and volume with the last time you did that workout, and lists new bests.
- History shows a calendar, the sets per muscle this week and last week, and every workout.
- Fix a past workout: its date, sets, notes and exercises. Bests, charts and suggestions follow.
- Each exercise has its personal best, a chart and recent sessions.

Use pounds or kilograms.

## Built with

| Part | Choice | Why |
| --- | --- | --- |
| Interface | React, TypeScript, plain CSS | No UI kit, so that nothing looks like a template |
| Storage | IndexedDB through Dexie | Works offline, with no account or server |
| Offline | Service worker through vite-plugin-pwa | Installs to the home screen |
| Tests | Vitest, Testing Library, Playwright | The rules, the screens, and real taps on phone-sized screens |
| Hosting | GitHub Pages through GitHub Actions | Each push to `main` publishes |

The training rules are in `src/domain`, apart from the screens in `src/screens` and the storage in `src/data`.

## Your data

Everything you log stays on your device. Nothing is sent anywhere, so nothing syncs between devices, and clearing
browser data erases it. Export a backup in Settings now and then, and restore it there if you need it. Restoring
replaces everything in the app.

**Export CSV** in Settings makes a file for Excel, Numbers or Google Sheets, with a row for each set. The app cannot
restore from it.

Updating the app keeps your workouts, also one you are in the middle of. Backups made with version 1 still work.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later.

```sh
npm install
npm run dev
```

The dev server does not work offline. To try that, use `npm run build` and then `npx vite preview`.

## Test it

```sh
npm test                          # unit tests
npx playwright install chromium   # once, for the browser tests
npm run e2e                       # phone tests in a browser, on a fresh build
```

One of the browser tests updates an older version of the app that holds workouts. It builds that version from the
repository's history, so it needs a full clone, not a shallow one.

## Publish it

On GitHub, every push to `main` runs the unit tests, builds the app and publishes it to GitHub Pages. In the
repository's settings, under **Pages**, the source must be **GitHub Actions**. The browser tests do not run there, so
run them yourself first.

To host it somewhere else, build it:

```sh
npm run build
```

This puts the whole app in `dist/`. Copy its contents to any static web host. It works from the root of a site or
from a subfolder, such as `https://example.com/workout-tracker/`, with no settings to change.

The address must start with `https://`. Over plain `http://`, the app cannot work offline.

After you publish a new version, the app offers "Reload to update" the next time it is opened with a connection. It
never reloads by itself.

## Add it to your home screen

- **iPhone:** in Safari, tap Share, then **Add to Home Screen**. Do this before you log anything: the home screen app
  and Safari keep separate data.
- **Android:** in Chrome, open the menu, then tap **Add to Home screen** or **Install app**.

Then open it from the home screen once while you have a connection. After that it works offline.
