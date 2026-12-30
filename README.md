# Workout Tracker

A web app for logging strength workouts on your phone. It works offline and needs no account.

- Start a saved routine or an empty workout. Last time's numbers are filled in for you.
- Log weight and reps, or a time for exercises such as planks.
- A rest timer starts when you finish a set.
- Swap exercises mid-workout and add notes, such as the grip.
- See past workouts, personal bests and a progress chart for each exercise.
- Use pounds or kilograms.

## Your data

Everything you log stays on your device. Nothing is sent anywhere, so nothing syncs between devices, and clearing
browser data erases it. Export a backup in Settings now and then, and restore it there if you need it.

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

## Build and host it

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
