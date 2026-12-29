# Ordinary Hours cookbook

Start with the [first painting](../README.md#first-painting) to install the package and draw a ferry. Each recipe below stands alone and works with alpha.9. The last comment shows the expected output.

- **JavaScript** — Save one block as `scene.mjs` and run `node scene.mjs`.
- **Offline kit** — In a copy of the kit, replace `world.js` with one JavaScript block. Replace its import with a destructuring assignment using the same names, for example `const { createWorld, HOUR } = OrdinaryHours`. Open `index.html` and look in the browser console.
- **TypeScript** — Save the typed example as `choice.mts`. With TypeScript installed locally, run `npx tsc --strict --target ES2022 --module NodeNext choice.mts`, then `node choice.mjs`.

[Choose an API](api.md) · [Troubleshoot a scene](troubleshooting.md)

## Schedule a crossing

The ferry leaves at 11 every day. At noon the ferry is active, even though no crossing starts between noon and 1. This clock begins at a specific UTC midnight.

```js
import { createWorld, HOUR } from 'ordinary-hours'

const epoch = Date.UTC(2026, 0, 1)
const harbour = createWorld({
  seed: 'Pier', epoch,
  rules: { ferry: { at: 11 * HOUR, duration: 2 * HOUR } }
})

const noon = epoch + 12 * HOUR
const arrival = noon + HOUR
const boat = harbour.at(noon).active[0]
const starts = harbour.events(noon, arrival)
const arrived = harbour.at(arrival)
console.log(boat?.progress, starts.length, arrived.active.length)
// => 0.5 0 0
```

Try changing the departure to `12 * HOUR`. The output becomes `0 1 1`. The start now falls exactly on the lower bound and the ferry is still at sea at 1.

## Reload a game from a manual save

The visitor rings a bell. Store the checkpoint with your game's save data, then load it into a fresh world. This example uses an in-memory JSON string to simulate the round trip.

```js
import { createWorld, MINUTE } from 'ordinary-hours'

const definition = {
  seed: 'Pier', epoch: 0,
  checkpoints: { key: 'harbour/bell', revision: '1' },
  initial: { rings: 0 },
  rules: { ring: { start({ state }) { state.rings++ } } }
}
const game = createWorld(definition)
game.record('ring', null, MINUTE)
const saved = JSON.stringify(game.save())

const resumed = createWorld(definition)
const point = JSON.parse(saved)
const status = resumed.inspectCheckpoint(point)
if (!status.ok) throw new Error(status.reason)
if (!resumed.restore(point)) throw new Error('Could not restore the bell')
console.log(resumed.at(2 * MINUTE).state.rings, resumed.deeds.length)
// => 1 1
```

The checkpoint already contains the input. Recording it again would ring twice. Restore only trusted saves. For automatic browser saves, [reload a visit on the same origin](../README.md#try-a-reload).

## Record a choice in TypeScript

The player visited at noon, then scrubbed back to 11. A click on that preview cannot change the past. Keep the furthest time in your host and let the player confirm a choice in the live scene.

```ts
import { createWorld, HOUR } from 'ordinary-hours'

type Choice = { pier: 'east' | 'west' }
type State = { destination: Choice['pier'] | null }

const game = createWorld<State, {}, Choice>({
  seed: 'Pier', epoch: 0,
  initial: { destination: null },
  rules: { choose: { start({ state, event }) {
    if (event.data) state.destination = event.data.pier
  } } }
})

const live = game.at(12 * HOUR)
const preview = game.at(11 * HOUR)
try {
  game.record('choose', { pier: 'east' }, preview.time)
} catch (error) {
  if (!(error instanceof RangeError)) throw error
}
game.record('choose', { pier: 'west' }, live.time)
console.log(game.at(live.time).state.destination, game.deeds.length)
// => west 1
```

The type arguments describe state, signals and event data. Change `'west'` in the call to `'north'` to see the compiler reject it. Rule names are checked at runtime. Guard `event.data` because a caller can omit the payload.

## Diagnose a skipped departure

A ferry can leave only when the gate is open. Inspect decisions to find the failed check, then open the gate for the next sailing.

```js
import { createWorld, DAY, HOUR } from 'ordinary-hours'

const harbour = createWorld({
  seed: 'Pier', epoch: 0,
  initial: { open: false },
  rules: {
    ferry: { at: 11 * HOUR, when: ({ state }) => state.open },
    unlock: { start({ state }) { state.open = true } }
  }
})

const today = harbour.trace(0, DAY)
harbour.record('unlock', null, 12 * HOUR)
const tomorrow = harbour.trace(DAY, 2 * DAY)
console.log(today.entries[0]?.outcome, tomorrow.entries[0]?.outcome)
// => when accepted
```

A trace leaves the live clock alone, so you can still record the noon action after inspecting the whole day. [Other outcomes](troubleshooting.md#missing-events) identify chance and cooldown checks.

## Keep a daily count in your own simulation

Use a history when your host already computes a record per day. Here `day` is a day number. Returning to an earlier day reads its record and leaves the latest model in place.

```js
import { createHistory } from 'ordinary-hours'

const log = createHistory({
  key: 'harbour/ledger', seed: 'Pier', revision: '1',
  initial: () => ({ total: 0 }),
  step(state, day) {
    state.total += day + 1
    return { arrivals: state.total }
  }
})
log.at(2)
const backup = structuredClone(log.save())
console.log(log.at(0).arrivals, log.state.total, backup.day)
// => 1 6 2
```

Days 0, 1 and 2 add one, two and three arrivals. Treat returned records as read-only. [History saves](api.md#daily-history) preserve structured data and shared references.
