# Ordinary Hours cookbook

Start with the [first painting](../README.md#first-painting) to install the package and draw a ferry. Each recipe below stands alone and works with alpha.9. The last comment shows the expected output.

- **JavaScript** — Save one block as `scene.mjs` and run `node scene.mjs`.
- **Offline kit** — In a copy of the kit, replace `world.js` with one JavaScript block. Replace its import with a destructuring assignment using the same names, for example `const { createWorld, HOUR } = OrdinaryHours`. Open `index.html` and check the data panel. Each recipe draws one result. The surrounding observatory labels belong to the starter.
- **TypeScript** — Save one typed example as `choice.mts`. With TypeScript installed locally, run `npx tsc --strict --target ES2022 --module NodeNext choice.mts`, then `node choice.mjs`.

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
const result = [boat?.progress, starts.length, arrived.active.length].join(' ')
console.log(result)
if (typeof document !== 'undefined') document.getElementById('data').textContent = result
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
const result = [resumed.at(2 * MINUTE).state.rings, resumed.deeds.length].join(' ')
console.log(result)
if (typeof document !== 'undefined') document.getElementById('data').textContent = result
// => 1 1
```

The checkpoint already contains the input. Recording it again would ring twice. Restore only trusted saves. For automatic browser saves, [reload a visit on the same origin](../README.md#try-a-reload).

## Keep previews read-only after reload

A visitor reaches noon, then rewinds to 11. The live world blocks a click at 11. A fresh world knows the saved actions, but it has no record of how far the visitor looked ahead. If the game should still block that click tomorrow, store the furthest successful read alongside the checkpoint.

```js
import { createWorld, HOUR } from 'ordinary-hours'

const options = {
  seed: 'Pier', epoch: 0, rules: { ring: {} },
  checkpoints: { key: 'pier/preview', revision: '1' }
}
const game = createWorld(options)
const furthest = game.at(12 * HOUR).time
const preview = game.at(11 * HOUR).time
const saved = JSON.stringify({ point: game.save(), furthest, preview })

const visit = JSON.parse(saved)
const resumed = createWorld(options)
if (!resumed.restore(visit.point)) throw new Error('Cannot restore the visit')
resumed.at(visit.furthest)
resumed.at(visit.preview)
try {
  resumed.record('ring', null, visit.preview)
} catch (error) {
  if (!(error instanceof RangeError)) throw error
}
resumed.record('ring', null, visit.furthest)
const result = [resumed.deeds.length, resumed.deeds[0].time / HOUR].join(' ')
console.log(result)
if (typeof document !== 'undefined') document.getElementById('data').textContent = result
// => 1 12
```

For a scrubber, update the saved time with `Math.max(furthest, frame.time)` after each successful read. A checkpoint can describe an earlier preview. A later recorded action still prevents input before that action.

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

## Type a reusable world definition

For an inline definition, let TypeScript infer the fields from `initial` and `signals`. For a definition you share, use `WorldOptions` or `OpenWorldOptions`. The 1.0 declarations check each option separately. A shop that promises a lamp count needs `initial`. A shop that promises a light reading needs `signals`.

```ts
import { createWorld, type WorldOptions } from 'ordinary-hours'

type WindowScene = WorldOptions<{ lamps: number }, { lit: boolean }>

const definition: WindowScene = {
  seed: 'Brass', epoch: 0,
  initial: { lamps: 2 },
  signals: ({ state }) => ({ lit: state.lamps > 0 })
}
const frame = createWorld(definition).at(0)
console.log(frame.state.lamps, frame.signals.lit)
// => 2 true
```

With the 1.0 declarations, delete either provider to see the compiler catch the omission. A type with only optional fields, such as `{ lamps?: number }`, accepts the empty default.

**Still pinned to RC1?** Its declarations allow either omission. Use `WindowScene & Required<Pick<WindowScene, 'initial' | 'signals'>>` as the type of `definition` to require both in this example.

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
const result = [today.entries[0]?.outcome, tomorrow.entries[0]?.outcome].join(' ')
console.log(result)
if (typeof document !== 'undefined') document.getElementById('data').textContent = result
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
const result = [log.at(0).arrivals, log.state.total, backup.day].join(' ')
console.log(result)
if (typeof document !== 'undefined') document.getElementById('data').textContent = result
// => 1 6 2
```

Days 0, 1 and 2 add one, two and three arrivals. Treat returned records as read-only. [History saves](api.md#daily-history) preserve structured data and shared references.
