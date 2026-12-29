# Ordinary Hours

**A small JavaScript library for worlds that carry on while you’re away.** A ferry crosses the harbour, fog rolls in and the next sailing stays in port.

Write the rules for your game or living artwork, then ask `world.at(time)` what to draw. Rewind or reload with the same seed, start time and rules to see the same scene. Nothing needs to run while the page is closed.

**[Play Little Harbour →](https://dills122.github.io/ordinary-hours/)** · Official playground · [Source and offline build](https://github.com/dills122/ordinary-hours/blob/main/examples/harbour/README.md)

[![Play Little Harbour. A ferry crosses the water at sunset between a lighthouse and a village.](https://dills122.github.io/ordinary-hours/sunset.png)](https://dills122.github.io/ordinary-hours/)

Select the striped **06:00** ferry on the timeline. Open **Inspect state → Decisions** to see why it stayed in port. Close the panel, set **Fog** to **Clear** and jump to **09:00**. The ferry now leaves from the opposite shore.

[Quick start](#install-ordinary-hours) · [API reference](docs/api.md) · [Cookbook](docs/cookbook.md) · [Troubleshooting](docs/troubleshooting.md)

## Install Ordinary Hours

Choose one way to try the first example. Both use **1.0.0-rc.1**, the first release candidate.

**With npm** · Use Node.js 20.11+ or a browser project with a bundler. The package includes TypeScript declarations and has no runtime dependencies. Pin RC1 because a plain install still gets alpha.4.

```sh
npm install --save-exact ordinary-hours@1.0.0-rc.1
```

**With just a browser** · [Download the offline starter kit](https://github.com/dills122/ordinary-hours/releases/download/v1.0.0-rc.1/ordinary-hours-jam-kit-v1.0.0-rc.1.zip), unzip it and open `index.html`. Edit `world.js` and reload to see your changes. The [kit guide](https://github.com/dills122/ordinary-hours/blob/main/jam/README.md) explains the files and how to save a visit.

### First painting

Let’s give a ferry one crossing a day, from 11:00 to 13:00. How far across is it at noon?

- **Node.js** — Save this as `ferry.mjs` and run `node ferry.mjs`.
- **Offline kit** — Replace `world.js` with this example. Change the import line to `const { createWorld, HOUR } = OrdinaryHours` and reload `index.html`.

```js
import { createWorld, HOUR } from 'ordinary-hours'

const harbour = createWorld({
  seed: 'Pier',
  epoch: 0,
  initial: ({ pick }) => ({ hull: pick('paint', ['blue', 'green', 'red']) }),
  rules: { ferry: { at: 11 * HOUR, duration: 2 * HOUR } },
  signals: ({ dayProgress }) => ({ daylight: dayProgress >= 0.25 && dayProgress < 0.75 })
})

const { state, active, signals } = harbour.at(12 * HOUR)
const boat = active.find(event => event.type === 'ferry')
const sky = signals.daylight ? 'Day' : 'Night'
const scene = boat ? `${sky} · ${state.hull} ferry ${Math.round(boat.progress * 100)}% across` : sky

console.log(scene)
const panel = typeof document === 'undefined' ? null : document.getElementById('data')
if (panel) panel.textContent = scene
```

You should see **`Day · blue ferry 50% across`**. The seed (`'Pier'`) makes the hull color repeatable. With `epoch: 0`, the first day starts at zero and noon is `12 * HOUR`.

Change the lookup to `harbour.at(11.5 * HOUR)` and run it again for **25%**. At `13 * HOUR` the ferry has arrived, so you’ll see just **`Day`**. Rewind to noon and the same blue ferry is halfway across again.

To draw the crossing on a canvas, use `state.hull` for the color and `boat.progress * canvas.width` for the ferry’s horizontal position while it’s active.

### Which call answers my question?

| Question | Method | In this example |
| --- | --- | --- |
| What’s happening now? | `at(time)` | At noon the ferry is halfway across. |
| What started in this interval? | `events(from, to)` | Nothing starts between noon and 13:00. The ferry left at 11:00. |
| When does it happen again? | `next(type, { within })` | After sampling noon, look ahead 24 hours to find tomorrow’s 11:00 ferry. |
| Why did it happen or get skipped? | `trace(from, to)` | The 11:00 start was accepted. In Little Harbour, fog can block it. |

Times are **integer milliseconds**. A rule’s `at` is an offset from the start of each day. The argument to `world.at(time)` is an absolute time. For a calendar start, use `harbour.at(harbour.epoch + 12 * HOUR)`. Calling `at()` without a time uses the world’s clock, which defaults to `Date.now()`.

## Where to go next

- **Draw a scene** with [a scheduled crossing](docs/cookbook.md#schedule-a-crossing) or explore [the playground’s rules](https://github.com/dills122/ordinary-hours/blob/main/examples/harbour/world.js).
- **Remember a visitor** by [choosing what to save](docs/api.md#choose-what-to-remember) or [reloading a game](docs/cookbook.md#reload-a-game-from-a-manual-save).
- **Add interaction** with [a typed player choice](docs/cookbook.md#record-a-choice-in-typescript) or [a reusable TypeScript definition](docs/cookbook.md#type-a-reusable-world-definition).
- **Upgrade an existing painting** with the [upgrade and rollback checklist](https://github.com/dills122/ordinary-hours/blob/main/docs/upgrading.md#from-alpha-to-10). Keep the original jam edition pinned.

## In-depth guides

Select a topic to open its guide.

[Rules and state](#rules-and-state) · [Return visits](#return-visits) · [Game clocks and saves](#game-clocks-and-saves) · [Towns and residents](#towns-and-residents) · [Scheduling](#scheduling) · [Long-running worlds](#long-running-worlds) · [Versions and jam kits](#versions-and-jam-kits)

## Rules and state

<details>
<summary>

### Write a world

</summary>

This one has a daily chance of wind. Wind leaves a mark on the landscape. Some time after it dies down, loose seeds settle.

```js
import { createWorld, HOUR, MINUTE, DAY } from 'ordinary-hours'

const world = createWorld({
  seed: 'North ridge',
  epoch: Date.UTC(2026, 0, 1),
  initial: { seedBanks: 0, lastGust: null },
  rules: {
    gust: {
      at: [10 * HOUR, 17 * HOUR],
      chance: 0.65,
      duration: [5 * MINUTE, 40 * MINUTE],
      end({ state, time, after }) {
        state.lastGust = time
        after('settle', 2 * HOUR)
      }
    },
    settle: {
      start({ state }) { state.seedBanks++ }
    }
  },
  signals: ({ phase, drift }) => ({
    sun: Math.max(0, -Math.cos(2 * Math.PI * phase(DAY))),
    wind: drift('wind', 15 * MINUTE)
  })
})

const frame = world.at(Date.UTC(2026, 0, 10, 12))
const week = world.events(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 8))
console.log(frame, week)
```

Create the world once. Read `world.at()` whenever you draw. The caller owns the clock and can pass an exact time for previews, recordings or tests. When nobody is watching, no process needs to run.

</details>

<details>
<summary>

### Read the result

</summary>

| Field | Meaning |
| --- | --- |
| `time`, `day`, `dayProgress` | Timestamp, zero-based day since the epoch and fraction of the current day in [0, 1). |
| `state` | Lasting facts generated at creation or changed by rules. |
| `active` | Events visible at this instant, each with `id`, `type`, `start`, `end`, `data` and `progress` in [0, 1). The ID is local to this world's timeline. |
| `signals` | Values computed at the requested instant, such as a tide or a signal level. |

A snapshot is detached from the live state. Keep state, payloads and signals JSON-compatible if you plan to send them over the wire. `world.events(from, to)` returns events **starting** in the half-open interval [from, to). It includes instantaneous events and omits progress. Use `at(from).active` to see what was already underway.

</details>

<details>
<summary>

### Find out why a visit is missing

</summary>

[Run a rejected departure](docs/cookbook.md#diagnose-a-skipped-departure) or [look up a trace outcome](docs/troubleshooting.md#missing-events).

**Alpha.8.** In a source checkout, add `--trace 48` to the inspector command above for the next 48 hours. In the Flint garden, a bloom and moths are already visible. The next two rain attempts are still on cooldown. The report separates ongoing events and their progress, starts at the chosen instant, upcoming starts and rejected attempts. Without the flag the command prints the original snapshot.

```js
import { garden } from './examples/worlds.js'
import { HOUR } from './src/index.js'

const world = garden('Flint')
const from = Date.parse('2026-01-04T22:00:00Z')
const report = world.trace(from, from + 48 * HOUR, { limit: 50 })
console.table(report.entries.filter(e => e.type === 'rain'))
```

`trace(from, to)` samples `active` at `from` and lists decisions in `[from, to)`. A timed start exactly at `from` belongs to both. An instant event appears only in `entries`. Each row has `time`, `type`, `id` and `outcome`. The outcome is `accepted` or the first failed check in evaluation order (`cooldown`, `chance`, `keyedCooldown`, `when`). Canceled attempts never reach selection.

The default `limit` is 100 entries. Set a positive integer to change it. If `truncated` is true, narrow the interval or raise the limit. The replay still covers the interval and shares one `maxSteps` budget across catch-up and inspection. A checkpoint strictly before `from` can reduce the work. Callbacks run on a private replay, so keep them deterministic and free of external effects. Inspection leaves the live world and storage alone.

</details>

## Return visits

<details>
<summary>

### Choose how a visitor returns

</summary>

[Choose an API](docs/api.md#choose-what-to-remember) or [reload a game from a manual save](docs/cookbook.md#reload-a-game-from-a-manual-save).

In a browser, use `openSeed` to remember just a seed when replay from a known epoch is cheap. For a personal starting date or a costly catch-up, [resume with checkpoints](#resume-a-long-running-painting) using `openWorld`. It can remember a seed for you. Both helpers require a browser window.

Give each painting its own storage key. Two copies opened in the same browser can share a seed even from different folders.

In Node or a browser, use `createWorld` with an explicit `epoch` and optional [manual saves](#ship-a-checkpoint-with-a-shared-piece). If your own code already simulates each day, [keep its model and recent daily records](#keep-a-bounded-history-for-a-host-simulation) with `createHistory`.

| Experience | How to choose the seed |
| --- | --- |
| A different world every time the piece starts | Omit `seed` from `createWorld`. Read `world.seed` to replay it later. |
| One world shared by everyone | Pass the same string, such as `seed: 'Flint'`. |
| Same world on reload in this tab | Use `await openSeed('jam/garden/v1', 'session')`. |
| Same world on later visits in this browser | Use `await openSeed('jam/garden/v1')`. Persistent storage is the default **for this helper**. |

</details>

<details>
<summary>

### Remember just the seed

</summary>

In a browser project with an npm bundler, pass the handle's seed to the ferry. Reload on the same origin. If the mode is `persistent`, the seed and hull color will match the first visit.

```js
import { createWorld, openSeed, HOUR } from 'ordinary-hours'

const visit = await openSeed('jam/ferry-color/v1')
const harbour = createWorld({
  seed: visit.seed, epoch: 0,
  initial: ({ pick }) => ({ hull: pick('paint', ['blue', 'green', 'red']) }),
  rules: { ferry: { at: 11 * HOUR, duration: 2 * HOUR } }
})
console.log(visit.mode, harbour.seed, harbour.at(12 * HOUR).state.hull)
```

Open the handle once when mounting a painting. To start over, call `await visit.clear()`, then open a new handle and construct a new world. Clearing removes only the matching seed. It returns false if the stored seed has already changed or disappeared. A storage error while clearing rejects the promise. Already open worlds continue using their original seeds.

Use a unique, stable key per painting. Everyone returning to the same world needs the same epoch. `createWorld` works without browser storage. No server or account is needed.

- Persistent `openSeed` stores only the seed under that key in IndexedDB on the current origin. Simultaneous first visits share a transactionally selected seed. Clearing site data, switching browser profiles or storage eviction can end continuity.
- Session mode uses `sessionStorage`. It survives reloads. Independent tabs have separate sessions. A duplicated tab may inherit a copy of its opener's session.
- If reading or saving is unavailable, `visit.mode` is `'memory'`. The seed lasts only in this loaded module. A piece can use that value to explain the limitation to the visitor.
- The seed reconstructs the timeline at the current clock time. It does not pause the world, save player input or synchronize across devices.

</details>

<details>
<summary>

### Try a reload

</summary>

Use a copy of the kit on a stable origin. For example, run `python3 -m http.server 8080 --bind 127.0.0.1` in the kit folder and open `http://127.0.0.1:8080`. Replace `world.js` with this script and reload. The first ferry departs when this visitor arrives, then once every 24 hours.

```js
async function visitHarbour() {
  const world = await OrdinaryHours.openWorld({
    checkpoints: { key: 'jam/ferry', revision: '1' },
    initial: { trips: 0 },
    rules: { ferry: { at: 0, start({ state }) { state.trips++ } } }
  })
  const frame = await world.atAsync(Date.now())
  document.getElementById('seed').textContent = world.seed
  document.getElementById('data').textContent = `Departures · ${frame.state.trips}`
  document.getElementById('storage').textContent = await world.flush() ? 'Saved' : 'Page memory only'
}
visitHarbour().catch(console.error)
```

On a fresh visit expect **Departures · 1**. After **Saved** appears, reload immediately and check that the seed and count match. If storage is unavailable, the page still runs and shows **Page memory only**. A reload can start a fresh world.

Keep the origin and key stable. Change the revision when the rules change. For player progress, keep the original save and [migrate it](#upgrade-an-existing-save) deliberately. Only [restore checkpoints](#check-a-saved-world) from a trusted source.

</details>

## Game clocks and saves

<details>
<summary>

### Run on a game clock

</summary>

Give `createWorld` a synchronous `clock` that returns integer milliseconds. Both `at()` and `atAsync()` sample it once when called without a time. An explicit timestamp always wins. The default is `Date.now()`. With `openWorld`, a new first visit also uses this clock when you omit `epoch`. Keep a saved world's clock units and origin consistent.

For a preview that starts at the world's epoch, subtract the first animation timestamp before rounding. This keeps fractional frame intervals from accumulating drift.

```js
const preview = createWorld({ seed: 'Porch', epoch: 0 })
let first
function paint(stamp) {
  first ??= stamp
  const frame = preview.at(preview.epoch + Math.floor(stamp - first))
  document.title = `Day ${frame.day + 1}`
  requestAnimationFrame(paint)
}
requestAnimationFrame(paint)
```

For a world on wall time, use `world.at()` with the default clock. Animation timestamps are relative to the page's time origin. To express one in Unix milliseconds use `Math.floor(performance.timeOrigin + stamp)` and ensure it is at or after the world epoch.

</details>

<details>
<summary>

### Run a painting at a fixed speed

</summary>

**New in 1.0.0-rc.1.** Import `worldTime` from `ordinary-hours/helpers` in a Node or browser module project. The helper stays separate from the main import and the offline global.

```js
import { createWorld, MINUTE } from 'ordinary-hours'
import { worldTime } from 'ordinary-hours/helpers'

const rate = { epoch: Date.parse('2026-01-01T00:00:00Z'), speed: 24 }
let now = rate.epoch
const pier = createWorld({ seed: 'Pier', epoch: rate.epoch, clock: () => worldTime(rate, now) })
now += MINUTE
console.log(pier.at().time - rate.epoch) // 1440000, or 24 world minutes
```

For live playback, pass `Date.now()` in place of `now`. The helper returns `epoch + Math.floor((now - epoch) * speed)`. A speed of `0.5` runs at half speed. Use safe integer milliseconds for both timestamps and a finite positive rate. A time before the epoch, an invalid rate or an unsafe timestamp or span throws `RangeError`.

An explicit `pier.at(time)` takes world time directly. For pause or speed controls, keep the world time reached at each change and scale the elapsed wall time from that new anchor. Changing the rate from the original epoch would also rescale the past.

**Clock errors in alpha.8.** The engine still throws `RangeError` for bad timestamps and never rounds inputs. For example, `world.at(0.5)` now reports “time must use integer milliseconds. Convert fractional times before calling the engine.” Messages identify the field (such as `clock time`, `from` or `to`) and distinguish non-finite values, unsafe integers, unsafe elapsed spans and times before the epoch. Negative epochs remain valid. Update any UI that matches the old message text.

This game counts calendar days at midnight. Its simulation days start at 05:00. The preceding dawn was at −19 hours, so even an old save at 02:00 on day zero is valid.

```js
import { createWorld, HOUR, DAY } from 'ordinary-hours'

const game = { day: 0, hour: 2.25 }
const world = createWorld({
  seed: 'harbour', epoch: -19 * HOUR,
  clock: () => game.day * DAY + Math.floor(game.hour * HOUR),
  checkpoints: { key: 'harbour/weather', revision: '1' },
  rules: { bell: { at: 0 } }
})
const frame = world.at()
const forecast = world.next('bell', { within: DAY })
console.log(frame.day, forecast?.start) // 0, 18000000 (05:00)
```

Use the game's forward clock for scheduling. Keep a player-editable calendar separate. Validate day and hour fields on load. If a read fails in an animation loop, pause simulation, retain the last good frame and show a recovery option. Avoid writing a failed read over a good save.

`next` searches **(last sampled time, last sampled time + within]**. It returns a detached event or `null`. Supply a known rule and a nonnegative integer horizon in milliseconds. Call `at` or `atAsync` first, including after restoring a checkpoint. A paused clock stays paused. Forecasting clones the current cursor once, stops on the first accepted match and leaves the live state, checkpoints and browser storage alone. The usual step limit applies. Keep callbacks deterministic and free of external effects, since forecasting runs future rules. Use `events(from, to)` for a history that includes starts at `from`.

In alpha.8, add a synchronous [`where` predicate](#choose-a-stay-and-forecast-one-residents-visit) to find a particular visit. It receives a separate copy of each accepted event of the requested type. Return `true` to stop or `false` to keep searching. Earlier visits still affect the forecast, even if the predicate skipped them. All attempts share one replay budget.

</details>

<details>
<summary>

### Check a saved world

</summary>

For a game with its own save, use `createWorld` with manual checkpoints. Keep the game state and `world.save()` in the same save operation. Inspect a candidate without loading it or evicting any cached point.

```js
const status = world.inspectCheckpoint(savedPoint)
if (status.ok) world.restore(savedPoint)
else console.warn('Keeping the original save', status.reason)
```

A refusal reports `disabled`, `invalid`, `checksum`, `format`, `key`, `revision`, `seed`, `epoch`, `dayLength`, `definition`, `deeds` (conflicting inputs) or `boundary` (different migration baseline). With checkpoints enabled, `restore` returns a boolean. Version changes to callback bodies and external inputs yourself.

</details>

<details>
<summary>

### Record a player action

</summary>

Make each action a named rule. Keep the player's choices in its data so replay can reproduce them. See the [runnable post office](examples/post-office.js).

```js
const definition = {
  seed: 'harbour', epoch: 0, initial: { delivery: null },
  checkpoints: { key: 'post', revision: '1' },
  rules: {
    send: { start({ event, cancel, after }) {
      cancel('deliver')
      after('deliver', 2 * HOUR, event.data)
    } },
    deliver: { start({ state, event }) { state.delivery = event.data } }
  }
}
const world = createWorld(definition)
const deed = world.record('send', 'Meet me at the pier', 20 * HOUR)
const checkpoint = world.save()
const again = createWorld({ ...definition, checkpoint })
console.log(again.at(22 * HOUR).state.delivery) // Meet me at the pier
```

- `record(type, data = null, time = clock())` advances through the action and returns a detached `{ id, type, time, data }` entry. Use JSON data. A deed is an attempt. Chance, cooldown and `when` still apply, and rejected attempts stay in the log. The input supplies the payload directly. For guaranteed actions use a rule without filters.
- Each attempt costs one replay step. Scheduled events at the same time run first, followed by deeds in recording order. Deed IDs use a separate sequence. You can append at the same instant. You cannot backdate before the furthest successful sample or an existing deed, even after rewinding. Wait for asynchronous reads before recording. A failed action leaves state and inputs unchanged.
- The furthest sample belongs to the current world instance. A restored checkpoint carries the input log, but a new instance starts its own read history. To [keep previews read-only across visits](docs/cookbook.md#keep-previews-read-only-after-reload), save the furthest time in your host and sample it before allowing input.
- In any `start` hook, `end(id)` immediately runs the active event's end hook once with its new end time. It returns false for a missing ID. The start log keeps the original planned end. `cancel(type, matches?)` removes queued starts of that type and returns the count. The optional synchronous predicate receives a copy of `{ type, time, data, duration }`. Active events, player inputs and plans for ungenerated days are unaffected.
- Persist `world.deeds` and supply it as `createWorld({ ...definition, deeds })` for full replay. A checkpoint already includes the known log, even when saved during a rewind. For actions recorded since a save, pass the **whole** updated list alongside the checkpoint. A saved prefix must match. Restore on a fresh world before sampling. An incompatible extended checkpoint supplied to the constructor throws to protect the game.
- With `openWorld`, recording queues an immediate IndexedDB write. Check `await world.flush()` before closing. A storage failure or conflicting write from a stale tab leaves that tab in memory mode. Prefer one writer. For games with their own saves, use `createWorld` and store the checkpoint atomically with the rest of the game.

</details>

<details>
<summary>

### Upgrade an existing save

</summary>

Keep the original save for rollback. On a fresh, checkpoint-enabled `createWorld`, specify the exact source revision. Use a synchronous transform if the state shape changed.

```js
const revised = { ...definition, initial: { delivery: null, stamps: 0 },
  checkpoints: { key: 'post', revision: '2' } }
const upgraded = createWorld(revised)
const migrated = upgraded.migrate(checkpoint, {
  from: '1', migrateState: old => ({ ...old, stamps: 0 })
})
const nextVisit = createWorld({ ...revised, checkpoint: migrated })
```

The key, seed, epoch and day length must match. The new rules handle future starts and finishes, including queued work. Active durations, pending payloads and cooldown timestamps survive. The next daily plan runs at the next day boundary. Keep handlers for unfinished work and later deeds. Missing handlers, an unexpected revision or an invalid transform stop migration.

The returned checkpoint pins the state **after** the saved instant. Earlier reads throw, and earlier starts are unavailable in the history. Applied deeds fold into that baseline. Later entries keep their IDs. Retain a migrated checkpoint along with any additional deeds. The baseline survives cache eviction. The log grows between migrations, so budget for its size when saving.

Existing definitions without actions or migrations continue writing the original checkpoint bytes. Extended game saves use a separate browser cache and require alpha.6 or newer. Definitions with keyed cooldowns require alpha.7.

</details>

## Towns and residents

<details>
<summary>

### Share a rule across a town

</summary>

Each resident can visit once every two days. May is away on day zero. The player brings her home the next morning, while the other residents are still on cooldown. Run this as an ES module with alpha.7 or newer.

```js
import { createWorld, DAY, HOUR } from 'ordinary-hours'

const street = createWorld({
  seed: 'harbour', epoch: 0,
  initial: { people: { May: { home: false }, Otto: { home: true }, Len: { home: true } } },
  plan({ state, after }) {
    for (const who of Object.keys(state.people)) after('visit', 9 * HOUR, { who })
  },
  rules: {
    returnHome: { start({ state, event }) { state.people[event.data.who].home = true } },
    visit: {
      cooldown: { every: 2 * DAY, by: ({ data }) => data.who },
      when: ({ read, data }) => read('people', data.who, 'home') === true
    }
  }
})
const morning = DAY + 8 * HOUR
street.record('returnHome', { who: 'May' }, morning)
street.at(morning)
console.log(street.next('visit', { within: HOUR })?.data.who) // May
const log = await street.eventsAsync(0, 3 * DAY, { batchSize: 8, budget: 20 })
console.log(log.filter(event => event.type === 'visit').map(event => event.data.who).join(', '))
// Otto, Len, May, Otto, Len
```

Try `when: ({ state, data }) => state.people[data.who].home === true`. It produces the same five visits but copies the entire population for each predicate call. Selective reads keep that cost down in a busy town. The log query above yields after eight steps and stops with an error if the total exceeds 20. [Estimate the work](#scope-and-cost) before scaling up.

- **Selecting state.** In `when`, `data` and the duration selector, `read(...path)` follows own properties using strings or integer indexes. Missing fields yield `undefined`. Objects and arrays are detached copies. Each call reads the current world independently of edits to a callback's local copy. Keep paths narrow in busy rules. Destructuring `state` still creates a full private copy, even if you access just one field. Accessing `active` copies the visible events.
- **Choosing a key.** `every` is a positive integer in milliseconds. `by({ type, time, data })` runs synchronously on a detached payload after chance and data generation, before `when`. Return a stable nonempty string or safe integer. Numeric and string keys are distinct. Only accepted starts advance the timer. Attempts at the same instant follow normal event order. Integer cooldowns still apply to the entire rule.
- **Saving.** Each keyed rule retains one timestamp per distinct accepted key. Use a stable resident ID, never a unique visit ID. Bump the checkpoint revision when changing rules or key logic. Migration preserves keyed times for the same rule name, even when `every` changes. Use a new rule name for unrelated keys. Switching from a global timer to keys starts with no per-resident history. Switching back uses the latest accepted start across all keys.

TypeScript exports `SelectionContext<S, D>` and `KeyedCooldown<D>`. Run `npm run benchmark:town` to compare your machine with alpha.6.

</details>

<details>
<summary>

### Choose a stay and forecast one resident's visit

</summary>

**Requires alpha.8 or newer.** In this TypeScript example, Ada and Bea arrive at the same instant. Ada takes the first seat. Bea's visit lasts one minute longer because the duration selector sees the updated count. Looking ahead leaves both seats empty in the live scene.

```ts
import { createWorld, MINUTE } from 'ordinary-hours'

type Cafe = { seated: number }
type Lights = { busy: boolean }
type Guest = { who: string }

const cafe = createWorld<Cafe, Lights, Guest>({
  seed: 'Juniper', epoch: 0, initial: { seated: 0 },
  plan({ after }) {
    for (const who of ['Ada', 'Bea']) after('visit', MINUTE, { who })
  },
  rules: {
    visit: {
      duration: ({ read }) => (5 + (read('seated') ?? 0)) * MINUTE,
      start({ state }) { state.seated++ },
      end({ state }) { state.seated-- }
    }
  },
  signals: ({ state }) => ({ busy: state.seated > 0 })
})

cafe.at(0)
const visit = cafe.next('visit', { within: MINUTE, where: e => e.data?.who === 'Bea' })
if (visit) console.log((visit.end - visit.start) / MINUTE) // 6
console.log(cafe.at(0).signals.busy) // false
```

The selector runs once per accepted start in each replay, after `when` and before `start`. It sees the selected `data`, current state and active events through detached values. Use `random` and `pick` with named keys. Reusing a key across the selection callbacks of one event repeats its draw. Return a nonnegative integer number of milliseconds with a safe finish time. A duration supplied to `after` or `handoff` wins, including zero.

Give a saved world a new revision when changing duration logic. A selector has a distinct checkpoint definition from a number or range. [Migration](#upgrade-an-existing-save) preserves active finishes and explicit overrides. Pending visits without an override use the new rule when they start.

</details>

<details>
<summary>

### TypeScript in a host

</summary>

Explicit types alone do not initialize a world. The 1.0 declarations require `initial` when state needs fields and `signals` when the signal result needs fields. The published RC1 compiler types still allow omissions. See the [shared definition recipe and RC1 guard](docs/cookbook.md#type-a-reusable-world-definition).

- State and signals usually follow from `initial` and `signals`. Use `createWorld<State, Signals, Data>` or `openWorld<State, Signals, Data>` for a planned payload, as above. If a rule builds its payload, a return type such as `data({ pick }): Guest` can supply it instead. Unspecified payloads default to `unknown`. Check for `null` on events and for `undefined` on unsupplied scheduled data.
- Standalone callbacks can import `DurationContext<Cafe, Guest>`, `NextOptions<Guest>` and `WorldEvent<Guest>` as types. The package supports strict NodeNext and bundler projects without separate type packages.
- For a built offline ES module, keep `ordinary-hours.d.ts` beside `ordinary-hours.js`. For the classic script, include the matching `ordinary-hours.global.d.ts` and `ordinary-hours.d.ts` in your TypeScript project to type `OrdinaryHours`. Use the two `living-timeline` declaration files for `LivingTimeline`. A normal npm import adds no globals.

</details>

## Scheduling

<details>
<summary>

### Define the timeline

</summary>

Use integer milliseconds for every time and duration. The module exports `SECOND`, `MINUTE`, `HOUR` and `DAY`.

- **Identity.** A nonempty `seed`, fixed `epoch` and rule version identify a timeline. Use a different seed to generate another world. The epoch is the start of day zero. Choose an earlier date to give the world a past. Queries before it throw.
- **Clock.** `dayLength` defaults to 24 hours. Set it to any positive integer number of milliseconds. Choose the epoch to shift the daily boundary. The engine uses fixed durations and leaves time zones and daylight saving to the piece.
- **Initial generation.** `initial` can be plain state or a function of `{ random, pick }` that generates a population, geography or other persistent facts.
- **Daily rules.** Each key in `rules` names an event type. Set `at` to a single offset from the start of the day or an inclusive pair of offsets within it. Omit it for events triggered by other rules, the planner or a player. A rule with `at` proposes one event each day.
- **Selection.** A numeric `cooldown` sets the minimum time between accepted starts of this type. `chance` is a probability from 0 to 1, default 1. Next, `data(ctx)` supplies a payload unless one was scheduled explicitly. A keyed cooldown checks the resolved payload here. Finally, `when({ read, state, active, data, ... })` must return a boolean. A false result rejects the candidate.
- **Lifetime.** `duration` accepts milliseconds, an inclusive pair or, in alpha.8, a [synchronous selector](#choose-a-stay-and-forecast-one-residents-visit). `start` runs once upon acceptance. A positive duration also runs `end` at the exact finish. Zero, the default, runs only `start` and leaves an entry in the log. Use this for an instantaneous state change.
- **Planning.** `plan(ctx)` runs once per day boundary. Use it to loop over a generated population or make several attempts in one day. `after(type, delay, data?, duration?)` schedules a candidate relative to the callback time. The optional fourth argument overrides the duration in milliseconds for this occurrence. Use zero for an instant event. Delay may be zero in `plan` and must be at least 1 ms in `start` or `end`. Earlier events may schedule across any number of days.
- **Ordering.** At a shared timestamp, finishes run first, then the daily plan, then starts in scheduling order, then deeds in recording order. Daily rules are scheduled in object key order before calls from that day's planner. A start hook gets its own `event` separately from the previously active events. An end hook sees no events that have already finished at that instant.

</details>

<details>
<summary>

### Hand one activity to the next

</summary>

For a fixed routine, [give each resident an evening plan](https://github.com/dills122/ordinary-hours/blob/main/docs/itinerary.md). Ada and Bea walk, stop and have supper across midnight. An early departure leaves their supper reservation in place. With alpha.7, a positive-duration walk can also queue lunch from its `start` hook with `after('lunch', event.end - event.start, event.data)`. That uses the original planned finish.

**Requires alpha.8 or newer.** When the next activity depends on the actual finish, call `handoff(type, data?, duration?)` in the `end` hook. Here Nico reaches the kitchen early. At exactly 3 ms he is already eating, with progress zero.

```js
import { createWorld } from 'ordinary-hours'

const street = createWorld({
  seed: 'Porch', epoch: 0,
  rules: {
    walk: {
      at: 0, duration: 10, data: () => ({ who: 'Nico' }),
      end({ event, handoff }) {
        if (event.end > event.start) handoff('lunch', event.data)
      }
    },
    lunch: { duration: 5 },
    arrive: { start({ event, end }) { end(event.data) } }
  }
})
const walk = street.at(2).active[0]
street.record('arrive', walk.id, 3)
console.log(street.at(3).active.map(e => [e.data.who, e.type, e.progress]))
// [['Nico', 'lunch', 0]]
```

- Each finish can queue one successor during its synchronous hook. The usual chance, cooldown and predicate checks apply. Earlier starts can cancel the queued attempt. A refusal leaves the slot idle.
- A timed activity ended at its own start has no elapsed time. Calling `handoff` then throws, so guard as above if immediate interruptions are possible. A zero-duration successor runs only its start hook. Ordinary `after` delays and replay limits still apply.
- A handoff joins the end of the queue of starts at that instant. At midnight the finishes and day plan run first. Starts already queued come before natural handoffs, followed by new daily starts. A handoff caused by a deed runs after that deed and before the next one.
- The successor ID uses the first event's ID in the chain, the finish time and the new type. It consumes no positional index and skips the target's `occurrenceKey`. Key the first activity to keep a chain stable across unrelated edits. Bump the checkpoint revision when changing the hook. TypeScript users can import `EndContext`.

</details>

<details>
<summary>

### Keep a visit stable across edits

</summary>

**Requires alpha.8 or newer.** The alpha.7 runtime ignores `occurrenceKey`. In a new world, give simultaneous visits their own keys so adding a guest leaves the other guests' seeded draws alone.

```js
import { createWorld, HOUR, MINUTE } from 'ordinary-hours'

const cafe = createWorld({
  seed: 'Farwell', epoch: 0,
  plan({ after }) {
    for (const who of ['Ada', 'Bea']) after('lunch', 12 * HOUR, { who })
  },
  rules: { lunch: {
    occurrenceKey: ({ data }) => data.who,
    duration: [12 * MINUTE, 50 * MINUTE]
  } }
})
console.log(cafe.at(12 * HOUR).active.map(e => [e.data.who, e.end - e.start]))
```

Add Cal at the front of the list. Ada and Bea keep their IDs and durations (2,436,763 ms and 1,494,165 ms). Starts still run in order, so Cal can take the last seat if a predicate checks capacity.

- `occurrenceKey({ type, time, data })` runs before cooldowns, chance and payload generation. It sees a detached copy of the scheduled data, or `undefined` if omitted. Return a nonempty string or safe integer. The key is visible in the ID. Numeric and string keys are distinct.
- Keys must be unique per rule and timestamp, even for rejected attempts. A duplicate throws. Reuse a key at another time, or include a visit number for two appointments at the same instant. Recorded actions and handoffs keep their own IDs.
- Omit the callback for legacy behavior. Returning `undefined` uses the position among unkeyed attempts. A cooldown key controls eligibility separately.
- Opting in changes the draws once. Bump the checkpoint revision when adding or changing the key logic. During [migration](#upgrade-an-existing-save), active events keep their IDs and pending attempts use the new rules when they start. [Compare versions](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility.md) before switching a live piece.

</details>

<details>
<summary>

### Optional schedule helpers

</summary>

For overlapping views or days that follow a local clock, try the [rolling visits and Detroit dates recipes](https://github.com/dills122/ordinary-hours/blob/main/docs/calendar.md). They show how to include earlier starts, evict independent plans and handle missing or repeated hours while preserving the engine's fixed clock.

The alpha.4 helpers work with the existing planner, rules and signals. The published alpha.3 kit predates them. TypeScript users can import `PlanContext`, `EventContext`, `SignalContext`, `RecurringOptions` and `SeasonalTransitionOptions` as types for standalone callbacks and configuration.

```js
import { createWorld, recurring, overnight, seasonalTransition, DAY, HOUR } from 'ordinary-hours'

const epoch = Date.UTC(2026, 0, 1)
const rounds = recurring({ from: 22 * HOUR, until: DAY + 5 * HOUR, every: 3 * HOUR })
const winter = { start: 330 * DAY, end: 8 * DAY, period: 365 * DAY, fadeIn: 3 * DAY, fadeOut: 2 * DAY }

const world = createWorld({
  seed: 'Library', epoch,
  rules: {
    closed: overnight(21 * HOUR, 7 * HOUR),
    watch: { duration: 90_000 }
  },
  plan({ day, after }) {
    for (const at of rounds) after('watch', at, { shiftDay: day })
  },
  signals: ({ time }) => ({ lights: seasonalTransition(time - epoch, winter) })
})
```

- **Recurring plans.** `recurring({ every, from = 0, until = DAY, limit = 10_000 })` returns a reusable iterable of integer offsets in `[from, until)`. The example schedules 22:00, 01:00 and 04:00 from a single evening's plan. Each day's loop starts anew. Use `if (day % 3 === 0)` in the planner for every third day. Use your own `until` for short days. A plan is one replay step, so excessive counts fail before iteration. Raise `limit` explicitly for a larger schedule.
- **Overnight events.** `overnight(start, end, dayLength = DAY)` returns `{ at, duration }` for a rule. Both offsets must fit inside a day with `end <= start`. Equal offsets span a full day. A shift keeps its original ID and progress through midnight. For seeded hours, compute the offsets with `random` in the planner and call `after('closed', at, undefined, duration)` using the returned pair. Omit the daily `at` rule in that case. Events begin at or after the epoch. Include the previous evening in the backstory to start a scene mid-shift.
- **Seasonal transitions.** `seasonalTransition(time, { start, end, fadeIn = 0, fadeOut = fadeIn, period })` returns a 0–1 weight with smooth fades inside `[start, end)`. The two fade lengths must fit without overlapping. A zero fade gives a hard edge. Without `period`, pass increasing absolute timestamps, for example from `Date.UTC` across a leap year. With a fixed positive period, offsets can wrap through zero. Start must be in `[0, period)`, end in `[0, period]` and the two must differ. The example uses a fictional 365-day cycle. A civil calendar should calculate each year's dates itself.

The helpers use integer milliseconds and draw no random values. Keep existing seed keys and callback order to reproduce an old plan. Bump the checkpoint revision when changing what a painting actually schedules. See [the after-hours example](examples/after-hours.js) for seeded delays and a complete data-only scene.

</details>

<details>
<summary>

### What callbacks receive

</summary>

All rule and planner callbacks see the current time, day, day progress, state, active events and the following helpers.

| Helper | Use |
| --- | --- |
| `random('key')` | A stable number in [0, 1) for this seed, callback scope and key. Repeating a key repeats the draw. Include the entity ID when looping. |
| `pick('key', items)` | Select an item from a nonempty array. |
| `phase(period)` | Fraction through a repeating cycle measured from the epoch. |
| `drift('key', period)` | A smooth value between 0 and 1 that moves toward a fresh seeded value each period. |

Only `plan`, `start` and `end` should change state or schedule work. Both event hooks receive `event`. The optional `signals` function receives the snapshot fields plus `phase` and `drift`. It runs on each read. Keep it free of side effects.

Keep all callbacks synchronous and deterministic. Avoid reading the system clock, calling `Math.random()`, performing I/O or mutating external variables inside them. Store consequences in `state`. Replay can call these functions many times.

</details>

## Long-running worlds

<details>
<summary>

### Resume a long-running painting

</summary>

For a **new personal painting**, `openWorld` can remember the visitor's seed, start time and recent checkpoints in IndexedDB. Give the first visit a small amount of history using `backstory` in milliseconds. The default is zero. Later visits use the original start time for that key and seed.

Starting with alpha.9, the first successful `openWorld` sets that start time. If opening fails, correct the configuration and retry with the same key. A generated seed may already be stored. Two tabs opening together share the first saved start time. Upgrading preserves all previously stored start times.

```js
import { openWorld, DAY } from 'ordinary-hours'

const world = await openWorld({
  checkpoints: { key: 'jam/harbor', revision: '1', keep: 8, interval: DAY },
  backstory: 3 * DAY,
  initial: { arrivals: 0 },
  rules: { ferry: { at: 0, start({ state }) { state.arrivals++ } } }
})
const firstFrame = await world.atAsync(Date.now())
console.log(firstFrame.state, world.seed, world.epoch)
const stored = await world.flush()
console.log(stored, world.persistence)
```

For an **existing timeline**, pass its exact `epoch` instead of `backstory`. Pass its seed explicitly or reuse its persistent `openSeed` key as `checkpoints.key`. The [starter](https://github.com/dills122/ordinary-hours/blob/v0.3.0-alpha.3/jam/world.js) does this. For a shared world, specify both `seed` and `epoch`. Changing either creates a different timeline. Keep using `openSeed(key, 'session')` and `createWorld` for tab-only visits.

The browser saves after the first successful sample and then at most once per `interval` of forward simulated time (default one world day). `keep` defaults to eight recent checkpoints per identity. Concurrent tabs merge by simulation time. `await world.flush()` requests a save at the current sample, waits for queued writes and reports whether IndexedDB is available. If storage fails, `world.persistence` changes to `'memory'` and the painting can continue. A fresh page may need to replay. `createWorld` reports `'off'` and never writes to storage.

If a write fails, keep the current world open while you [recover the visit or resolve a competing tab](https://github.com/dills122/ordinary-hours/blob/main/docs/storage-recovery.md). Each checkpoint includes the full input journal since the last migration. A small `keep` value alone cannot cap the size of a save. See [five-year replay and storage measurements](https://github.com/dills122/ordinary-hours/blob/main/docs/long-running-worlds.md).

</details>

<details>
<summary>

### Load a fixed history in batches

</summary>

A new visitor, an evicted save or a rewind can still require a long replay. Set a finite budget appropriate to your schedule. Pass an `AbortSignal` to cancel when the scene closes.

```js
const controller = new AbortController()
const options = {
  batchSize: 4096, budget: 1_200_000, signal: controller.signal,
  onProgress({ steps, time, target, done }) {
    if (!done) console.log(steps, time, target)
  }
}
const now = Date.now()
const frame = await world.atAsync(now, options)
const log = await world.eventsAsync(Math.max(world.epoch, now - DAY), now, options)
```

These reads yield between batches. The default batch size is 1,000 steps and the default total budget is `maxSteps`. The budget covers **all** batches. Cancellation or exhaustion rejects the promise without installing a partial cursor. Continue using `world.at()` for normal playback. A single slow callback still runs synchronously.

**Starting with 1.0.0-rc.1**, the newest successful frame request wins, including an intentional rewind. An older `atAsync` can still return its own frame. It cannot replace a newer completed `at` or `atAsync` frame, advance the input boundary or trigger an automatic save. Ignore outdated results in your renderer or abort the old request. Wait for pending reads to settle before calling `record`.

The original signal is checked through publication, including after the last progress report and when reading an empty log. Aborting before publication rejects with the signal's reason. Reading an event log never selects the live frame.

</details>

<details>
<summary>

### Ship a checkpoint with a shared piece

</summary>

Use `createWorld` with `checkpoints` for manual saves, including in Node. Generate a checkpoint once for the same shared seed, world definition and date. Bundle the resulting JSON with the piece if the first visit should skip that history.

```js
import { createWorld, DAY } from 'ordinary-hours'

const definition = {
  seed: 'North', epoch: 0, checkpoints: { key: 'harbor', revision: '1' },
  initial: { arrivals: 0 },
  rules: { ferry: { at: 0, start({ state }) { state.arrivals++ } } }
}
const builder = createWorld(definition)
builder.at(500 * DAY)
const json = JSON.stringify(builder.save())
const visitor = createWorld({ ...definition, checkpoint: JSON.parse(json) })
console.log(visitor.at(501 * DAY).state.arrivals) // 502
```

- `save()` requires a successful sample, action or migration. `restore(point)` adds a compatible point to the cache and returns a boolean. A failed `restore()` leaves the world untouched. Use checkpoints from a trusted source. The checksum detects accidental changes.
- Identity includes the checkpoint format and its version, key, revision, seed, epoch, day length, initial state and rule structure. **Bump `revision` when changing callbacks, inputs or rules.** Function bodies cannot be compared automatically.
- Keep state and pending event payloads as JSON trees of plain objects, dense arrays, strings, booleans, null and finite numbers. Avoid shared references, cycles, negative zero, undefined values, dates, maps and sets. Unsupported data can make a save throw. The engine encodes its own queue, active events and cooldowns. It recomputes signals on read.
- A sample can resume at the requested time. After a migration the earliest available cursor is the migration boundary. A log needs a point **strictly before** its start to include events exactly on the boundary. Reads choose the newest eligible cursor or checkpoint, falling back to the epoch. History reads leave the live cursor alone.
- Keep all lasting effects in engine state. Checkpoints skip past callbacks. A host that builds a separate story archive, like the café adapter, needs its own matching restore strategy before enabling them.

</details>

<details>
<summary>

### Keep a bounded history for a host simulation

</summary>

If the piece already has a daily story generator, use `createHistory` to retain recent records and resume the model that produced them. Keep using `createWorld` for timed events. A history checkpoint covers the daily model and its recent records only.

```js
import { createHistory } from 'ordinary-hours'

const harbor = createHistory({
  key: 'jam/harbor', seed: 'North', revision: '1', start: 0, keep: 32,
  initial: () => ({ arrivals: 0 }),
  step(state, day) {
    state.arrivals += day % 7 === 0 ? 2 : 1
    return { day, arrivals: state.arrivals }
  }
})
await harbor.load(364)
const last = harbor.at(364)
await harbor.flush()
const first = harbor.at(0)
console.log(first, last, harbor.day, harbor.size) // day 364, 32 records
```

- Use integer day numbers, starting at `start` (default 0). The required seed identifies the model. Use it in your own deterministic generator. Each `initial()` must create a fresh, independent model. Only `step` should mutate that model. It must return a stable record for the requested day. Treat `history.state` and returned records as read-only.
- The live window retains `keep` days (default 32). Reading an older day replays from the start on an independent model with its own bounded window. `day` and `size` describe the live window. The default limit is 250,000 steps per read. A throwing step discards its affected cursor. Keep callbacks synchronous and free of external side effects.
- `save()` produces one structured clone of the model and recent records. Pass it to `restore(point)` before the first read. Maps and shared references survive. Use structured cloning or IndexedDB for these snapshots. JSON can lose information. Supply `hydrate(state, day, records)` to validate application data and rebuild class instances. Throw on incompatible input. Only restore trusted data.
- In a browser, `await load(throughDay)` before reading. It skips later checkpoints. After a successful advance, `await flush()` stores one snapshot per key, seed, revision and start. Older tabs cannot overwrite newer days. Both methods return false when no load or write was possible. The history works offline in memory. Bump `revision` when changing the model or its inputs.

</details>

<details>
<summary>

### Scope and cost

</summary>

See the [dense schedule example](TESTING.md#dense-replay) for two ways to bound replay when a visitor returns after a long absence.

For scrubbing, [compare replay costs](TESTING.md#replay-benchmark) with plain reads, manual saves and automatic checkpoints. A single jump across twelve days gives `openWorld` just one read to save. Sampling daily can leave earlier points to rewind from, subject to the save interval and retention limit.

Estimate replay work between checkpoints. Each scheduled day, attempted start and timed ending costs one step. For example, 100 residents with three hour-long outings each day cost about 601 steps per day. At the default 250,000-step limit, allow less than 416 days of catch-up and leave room for follow-up events. Use recent checkpoints for long gaps and `read(...path)` for frequent checks on individual residents.

Forward playback processes crossed day boundaries, queued starts and finishes, and recorded inputs. Without checkpoints, cold reads, rewinds and event log queries replay from the epoch. Keep state compact and use the log for occasional inspection. The default limit of 250,000 steps per call catches runaway schedules. Adjust `maxSteps` for a deliberately dense world. Use continuous signals for fast movement.

The engine rebuilds history from rules and recorded inputs. Use a migration to preserve a game across rule changes. The host owns durable saves, synchronization across devices and drawing the scene.

See [both example definitions](examples/worlds.js) for a rain-driven garden and a relay with a six-hour orbital schedule.

See [TESTING.md](TESTING.md) for randomized checks, browser tests, long runs and failure replay.

</details>

## Versions and jam kits

<details>
<summary>

### Check your version

</summary>

The default install follows `latest`. Previews use `next`. Both tags can move. Check npm before choosing a version.

```sh
npm view ordinary-hours dist-tags --json
```

**Once 1.0.0 is published**, pin it with `npm install --save-exact ordinary-hours@1.0.0` or get `ordinary-hours-jam-kit-v1.0.0.zip` from [Releases](https://github.com/dills122/ordinary-hours/releases). Check the version with `npm ls ordinary-hours --depth=0` or read the banner in your downloaded script.

The [alpha.9 kit](https://github.com/dills122/ordinary-hours/releases/download/v0.3.0-alpha.9/ordinary-hours-jam-kit-v0.3.0-alpha.9.zip), [alpha.8 kit](https://github.com/dills122/ordinary-hours/releases/download/v0.3.0-alpha.8/ordinary-hours-jam-kit-v0.3.0-alpha.8.zip) and [earlier kits](https://github.com/dills122/ordinary-hours/releases) remain available.

</details>

<details>
<summary>

### Existing jam release · Living Timeline

</summary>

**[Download the jam kit](https://github.com/dills122/ordinary-hours/releases/download/v0.3.0-alpha.3/living-timeline-jam-kit-v0.3.0-alpha.3.zip)** · [Prerelease](https://github.com/dills122/ordinary-hours/releases/tag/v0.3.0-alpha.3) · [MIT license](LICENSE)

Unzip the kit, open `index.html` and edit `world.js`. The observatory starter displays live data. Replace `draw(frame)` with your own rendering code. The classic script exposes `LivingTimeline` without a bundler or a network connection. For reliable return visits, serve your piece from a stable origin. File URLs can behave differently across browsers.

For a project with a package manager, install the pinned GitHub asset.

```sh
npm install https://github.com/dills122/ordinary-hours/releases/download/v0.3.0-alpha.3/living-timeline-0.3.0-alpha.3.tgz
```

**Already in the jam?** Stay pinned to your current kit until you need a helper. For unchanged rules, alpha.9 preserves the synchronous API, seed keys, event IDs, random draws, alpha.2 world checkpoints and alpha.3 host histories. To test a runtime upgrade, keep your own `world.js`, seed, epoch, day length and rules. Swap just the script or package.

The new kit includes both filename sets. Load one classic script. Both `OrdinaryHours` and `LivingTimeline` point to the same API. Keep your existing site origin and storage keys. For npm projects, update imports to `ordinary-hours` or keep old imports with `npm install --save-exact living-timeline@npm:ordinary-hours@0.3.0-alpha.9`.

</details>

## Try the source

With Node.js 20.11+ in a source checkout, run the terminal demo and core tests without installing dependencies.

```sh
npm run demo
npm test
```

To build Little Harbour locally, run `npm ci` and `npm run demo:harbour`, then open `dist/little-harbour.html`. For the full test suite, install Chromium with `npx playwright install chromium` after `npm ci`, then run `npm run check`.

<details>
<summary>Inspect other worlds and compare engine versions</summary>

```sh
node examples/inspect.js garden Flint now
node examples/inspect.js relay South 2026-01-01T00:34:00Z
node examples/inspect.js garden Flint 2026-01-04T22:00:00Z --trace 48
```

See the [garden and relay definitions](examples/worlds.js). To use the source directly, copy `src/` into your project and import `src/index.js` as an ES module.

Starting with alpha.9, import `compare` from `ordinary-hours/testing` in Node to [check two versions](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility.md#compare-two-packages-in-a-separate-project), including after a save and reload. See the [compatibility policy](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility-policy.md) and [authoring review](https://github.com/dills122/ordinary-hours/blob/main/docs/authoring-review.md) for the reasoning behind the API.

</details>

[Contributing](https://github.com/dills122/ordinary-hours/blob/main/CONTRIBUTING.md) · [Testing](TESTING.md) · [Report a bug](https://github.com/dills122/ordinary-hours/blob/main/CONTRIBUTING.md#report-a-bug) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
