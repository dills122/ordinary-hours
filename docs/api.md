# Ordinary Hours API

[First painting](../README.md#first-painting) · [Cookbook](cookbook.md) · [Troubleshooting](troubleshooting.md) · [TypeScript declarations](../src/index.d.ts)

## Choose what to remember

| Goal | Start with | Keep between visits |
| --- | --- | --- |
| Draw or scrub a known scene in Node or a browser | `createWorld({ seed, epoch, rules })` | Seed, epoch and definition. Ask for the same time to see the same frame. |
| Give each browser a different scene that is cheap to replay | `await openSeed(key)`, then `createWorld` with the returned seed | Just the seed. Supply a fixed epoch yourself. |
| Resume a browser visitor's timeline, including actions | `await openWorld({ checkpoints: { key, revision }, rules })` | A seed, personal start time and recent checkpoints on the same origin. [Try a reload](../README.md#try-a-reload). |
| Save a game alongside other data you control | `createWorld` with `checkpoints`, then `save()` | A [JSON checkpoint](cookbook.md#reload-a-game-from-a-manual-save) stored with the rest of the game. |
| Keep records from your own daily simulator | `createHistory` | [Structured data](#daily-history) including model state and recent days. |

Import the functions from `ordinary-hours`. In a browser the kit's classic script provides the same API as `OrdinaryHours` and `LivingTimeline`. The two browser helpers `openSeed` and `openWorld` require a window. Keep rendering, controls, paths and sound in the host.

## Time

`SECOND`, `MINUTE`, `HOUR` and `DAY` are millisecond counts. Use safe integers. Day 0 starts at `epoch`. Day `n` starts at `epoch + n * dayLength`, with `dayLength` defaulting to `DAY` (24 hours). The host chooses calendar dates and time zones.

- **Absolute timestamp** — `world.at(world.epoch + 3 * HOUR)` samples three hours in. Without a time, `at()`, `atAsync()` and `record` use `clock()`, which defaults to `Date.now()`.
- **Offset** — A rule's `at: 3 * HOUR` proposes a start three hours into **each** day.
- **Delay** — `after('bell', 3 * HOUR)` proposes a start three hours from the callback time.
- **Day index** — `history.at(3)` reads day 3, the fourth day when `start` is 0.

## Timeline reads

Both `createWorld(options)` and `await openWorld(options)` give you a timeline. Build it once. Keep the same seed, epoch, rule order, callbacks and inputs to reproduce a scene.

| Method | Result |
| --- | --- |
| `at(time?)` | A detached frame with `time`, `day`, `dayProgress`, `state`, `active` and `signals`. A timed event is visible for `start <= time < end`, with `progress` from 0 up to 1, excluding 1. |
| `events(from, to)` | Accepted starts in `[from, to)`, including instant events. Rows have `id`, `type`, `start`, `end` and `data`. Treat IDs as opaque. |
| `trace(from, to, { limit }?)` | `active` at `from`, decision `entries` in `[from, to)` and a `truncated` flag. Defaults to 100 decisions. [Diagnose a skip](cookbook.md#diagnose-a-skipped-departure). |
| `next(type, { within, where? })` | First accepted match in `(time, time + within]` or `null`. Sample first. Optional `where(event)` returns a boolean. |
| `atAsync(time?, options?)`, `eventsAsync(from, to, options?)` | Promises for the same frame or log. Use `batchSize` to yield, `budget` to cap total work, `signal` to cancel and `onProgress` to report steps. |

A frame read advances or rewinds the live sample. Logs, traces and forecasts leave it alone. The default `maxSteps` is 250,000. [Plan for long absences](../README.md#scope-and-cost).

## Schedule and change state

Use `initial` for starting state, `rules` for named events, `plan` for a daily schedule and `signals` for values computed on each frame. Keep callbacks synchronous and deterministic. Change state only in `plan`, `start` and `end`.

In TypeScript, prefer inference from `initial` and `signals`. Each defaults independently to an empty object. The 1.0 declarations let you omit each option only when `{}` fits its type. For example, `createWorld<{ count: number }>({ epoch: 0, initial: { count: 0 } })` needs no signals. This also applies to `openWorld` and shared definitions. See the [typed recipe](cookbook.md#type-a-reusable-world-definition) for the published RC1 workaround.

| Rule option | Meaning |
| --- | --- |
| `at` | One daily offset or an inclusive pair of offsets inside the day. Omit for a rule triggered by code. |
| `occurrenceKey` | Optional stable key for [same-time attempts](../README.md#keep-a-visit-stable-across-edits). |
| `cooldown`, `chance`, `data`, `when` | Check a numeric cooldown, test probability (default 1), resolve the payload, check a keyed cooldown when configured, then evaluate the boolean predicate. An explicit payload overrides `data(ctx)`. |
| `duration` | A nonnegative span, inclusive pair or synchronous function returning milliseconds. Default 0. A scheduled duration overrides it. |
| `start`, `end` | `start` runs on acceptance. Timed events also run `end` at their actual finish. |

Use `random(key)` or `pick(key, items)` for seeded choices. In selection callbacks, `read('people', id)` copies a single branch of state and gives `undefined` for a missing property. See [callback contexts](../README.md#what-callbacks-receive) and [selective reads](../README.md#share-a-rule-across-a-town).

Queue work with `after(type, delay, data?, duration?)`. A zero delay is valid in `plan`. In `start` and `end` use at least 1 ms. For a seamless transition, call [`handoff`](../README.md#hand-one-activity-to-the-next) once inside `end` after positive elapsed time. In `start`, `end(id)` finishes an active event early and `cancel(type, matches?)` removes queued starts. At a tie, finishes precede planning, queued starts and recorded inputs.

[Schedule helpers](../README.md#optional-schedule-helpers) include `recurring({ every, from, until })` for offsets in `[from, until)`, `overnight(start, end)` for a rule spanning midnight and `seasonalTransition(time, options)` for a weight between 0 and 1.

## Input and saves

- `record(type, data?, time?)` appends an attempt, advances to its timestamp and returns the entry. Filters can reject the event. Use `deeds` to read the input log and `trace` to see decisions. [Record a typed choice](cookbook.md#record-a-choice-in-typescript).
- `checkpoints: { key, revision, keep?, interval? }` enables world saves. Defaults are eight points and one world day between automatic saves. Use a stable key per piece. With `createWorld` supply `epoch`. With `openWorld` provide `epoch` or omit it for a personal start, optionally shifted earlier by `backstory` milliseconds.
- `save()` captures the live point after a successful read or action. `inspectCheckpoint(point)` returns `{ ok: true }` or `{ ok: false, reason }`. Call `restore(point)` on a fresh matching world and check its boolean result before sampling. Use trusted data only.
- A restored log still prevents input before the last deed. Restoring alone does not count as sampling. [Keep the furthest sample in your host](cookbook.md#keep-previews-read-only-after-reload) if the same input cutoff must apply after reload.
- `migrate(point, { from, migrateState? })` adopts an earlier revision on a fresh checkpoint-enabled `createWorld`. Keep a backup and [migrate a copy](../README.md#upgrade-an-existing-save). The saved instant becomes the earliest readable time.
- `openWorld` can manage the seed itself. Check `persistence` and `await world.flush()` before promising a saved visit. A handle in memory mode can lose progress on reload. [Recover a save](troubleshooting.md#storage-and-reload).
- `openSeed(key, mode?)` gives `{ seed, mode, clear }`. The default mode is `'persistent'`. Choose `'session'` for tab storage. A fallback reports `'memory'`. `await handle.clear()` requests removal of that seed.

## Daily history

`createHistory({ key, seed, revision, initial, step })` starts with `initial()` and runs `step(state, day)` for each new day. Return a record from each step. `start` defaults to 0 and `keep` to 32. Treat `state` and records from `at(day)` as read-only. `day` and `size` describe the live history. [Try a ledger](cookbook.md#keep-a-daily-count-in-your-own-simulation).

Call `save()` after a completed day and `restore(point)` before the first read of a fresh history. Use structured cloning to preserve shared references. In a browser, `await history.load(throughDay?)` accepts a stored history up to the specified day. `await history.flush()` requests a write. Check both booleans. See [history options and hydration](../README.md#keep-a-bounded-history-for-a-host-simulation).

## Separate imports

- `ordinary-hours/testing` provides [`compare`](../tools/compare.d.mts) for Node upgrade checks from alpha.9. See the [comparison guide](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility.md).
- `ordinary-hours/helpers` adds [`worldTime({ epoch, speed }, now)`](../README.md#run-a-painting-at-a-fixed-speed) in 1.0.0-rc.1. It converts explicit wall time at a fixed positive rate. On alpha.9 use `epoch + Math.floor((now - epoch) * speed)` with validated inputs.
