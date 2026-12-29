# Ordinary Hours · Test guide

## Readiness for a jam

The engine fits pieces that can reconstruct their world from a clock, seed and deterministic rules. We verified two original examples and a more demanding port simulation. The design assumes small event queues and compact state. Measure each new piece at its furthest intended date, especially if its rules create thousands of events per day.

The runtime has zero package dependencies. Development tests use fast-check, fake-indexeddb, Playwright, TypeScript and pinned releases of the engine. The full suite runs locally. Browser tests intercept a local test origin and create disposable profiles.

The [29-painting pass](https://github.com/dills122/ordinary-hours/blob/main/integrations/paintings/README.md) compares visible data, events, saves and rollback with pinned host code. The separate [café integration](https://github.com/dills122/ordinary-hours/blob/main/integrations/open-all-night/README.md) compares timeline data and rendered frames against an independent checkout of the original piece.

## Reproduce the checks

Use Node 20.11+ for the runtime and Node 24 for development. `npm test` runs the core tests without installing anything. See the [browser and Node matrices](https://github.com/dills122/ordinary-hours/blob/main/docs/runtime-matrix.md) for CI schedules and reproduction steps. For the larger suites, run these commands inside a source checkout.

```sh
npm ci
npx playwright install chromium
npm run check
```

The browser suite uses Chromium by default. The separate release check always uses Chromium. To exercise the other two browser engines on macOS or Linux, use the following commands.

```sh
npx playwright install firefox webkit
PW_ENGINE=firefox npm run test:browser
PW_ENGINE=webkit npm run test:browser
```

| Command | What it checks |
| --- | --- |
| `npm test` | Time boundaries, deterministic replay, instance isolation, scene examples, malformed input, portable checkpoints, cancellation and step limits |
| `npm run test:models` | Generated commands for the port, visitor storage, mailbox, resident visits, handoffs, host history, migrations, competing tabs, overlapping reads, cross-version saves, releases, long journals and interrupted storage |
| `npm run test:generated` | Runs the models plus properties for malformed inputs, interpolation, schedules, traces, checkpoints and compatibility with pinned releases. The default is 300 cases per property |
| `npm run test:deep` | Repeats the generated suite with three fixed seeds and 1,000 cases per property per seed. Stops on the first failing seed |
| `npm run test:painting-adapters` | Offline fixtures that detect missing or changed cast members, clock drift, empty probes and shared host failures |
| `npm run --silent test:paintings` | Separate integration run with pinned external sources. Prints JSON for each upgrade and rollback. See the [sample report](https://github.com/dills122/ordinary-hours/blob/main/integrations/paintings/report.md) |
| `npm run test:storage` | Concurrent fallback calls, failed writes, schema conflicts, unavailable storage, first visits, damaged records, out-of-order writes, retention and revision changes |
| `npm run test:soak` | Advance the examples through 3,650 days and 50,000 further reads, rewind and replay, then check five-year journal, storage and step budgets |
| `npm run benchmark:longevity` | Measure cold, daily, rewind, reload and migration costs and compare retained keys, actions and serialized bytes. See [long-running worlds](https://github.com/dills122/ordinary-hours/blob/main/docs/long-running-worlds.md) |
| `npm run test:browser` | The two browser examples in the README, six simultaneous tabs, competing game saves, restart with a persistent profile, tab isolation, reset, stale handles, storage failure, Node/browser agreement and checkpoint reloads |
| `npm run test:api` | Compare the checkout, browser modules, classic globals and declarations with the [1.x public API baseline](https://github.com/dills122/ordinary-hours/blob/main/api/1.x.md). See [how to review a change](https://github.com/dills122/ordinary-hours/blob/main/docs/public-api.md) |
| `npm run test:package` | Upgrade a disposable npm consumer offline from a local repack of alpha.4, reinstall from the updated lockfile with `npm ci`, replay a save across midnight and a rewind, check the kit license and aliases, compile strict NodeNext and bundler TypeScript consumers, and run the Node consumer |
| `npm run test:archive -- ./ordinary-hours-1.0.0-rc.1.tgz` | Check an already packed archive and both browser filenames without rebuilding |

`npm run test:release` builds the ES module and classic script, compares module output with source and opens the jam starter offline in Chromium. It replaces `world.js` in a temporary kit with the first painting and each JavaScript recipe, applying the documented import change. The test checks both the console and the visible data panel. The kit’s own handoff example runs with both a clear and a blocked start. The upgrade test loads the actual alpha.1 starter on a fixed clock, swaps only the runtime, upgrades the starter, reloads it, then returns to alpha.1. It compares the visitor seed and displayed frame throughout.

The archive check repeats the API comparison, resolves inline links and headings in the README, changelog, test guide, offline guide and three author guides, then runs the starter and [cookbook](docs/cookbook.md) from the installed package. Links to files on the repository's main branch resolve against the checkout. Other external links are skipped. A private copy of the declarations drops `HOUR` and narrows `at` to time zero. The same strict consumer must report both errors.

The [npm consumer](https://github.com/dills122/ordinary-hours/blob/main/tools/consumer.mts) checks inferred and explicit payloads, nested reads, duration selectors, filters, handoffs and daily records. Negative examples must fail type checking. The [kit consumer](https://github.com/dills122/ordinary-hours/blob/main/tools/consumer-kit.mts) uses both offline module names and both global declarations together. The checks use `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess` and `verbatimModuleSyntax` with only the ES2022 library.

The [comparison consumer](https://github.com/dills122/ordinary-hours/blob/main/tools/consumer-comparison.mts) imports `ordinary-hours/testing` from the installed archive. A [JavaScript fixture](https://github.com/dills122/ordinary-hours/blob/main/tools/consumer-testing.mjs) checks that an empty event log cannot hide a missing guest after restore.

### Exercise failures and recovery

Run `npm run test:deep` before a release for a longer pass over all the generated tests. This uses seeds `424242`, `-179127` and `987654321` in separate processes. At 72 properties the default run generates 216,000 cases. Change the size with `FC_RUNS=5000 npm run test:deep`. The ordinary `npm run check` includes the same properties at the shorter default and checks the real browsers and package separately.

The [fixed-rate clock properties](https://github.com/dills122/ordinary-hours/blob/main/stress/clock.test.js) compare integer rates with exact arithmetic. A command model drives a fractional clock through overrides, failed reads, rewinds and restores while tracking the next scheduled bell.

The [Deep property tests workflow](https://github.com/dills122/ordinary-hours/blob/main/.github/workflows/deep.yml) runs on Mondays at 04:23 UTC, independently of pull requests and releases. Each new run adds its GitHub run number to the three local seeds. A rerun keeps the same seeds. The job prints the seeds and case count before starting, stops on the first failure and has a 15-minute limit.

To reproduce a failure on the same commit, copy the logged `FC_SEED=… FC_RUNS=1000 npm run test:generated` command after `npm ci`. To repeat one seed on GitHub, choose **Actions → Deep property tests → Run workflow** and enter the signed seed. Leave it blank to try three fresh seeds. For the minimized example, [run the failing test alone](#run-and-replay-the-state-machines) with the reported `FC_PATH` and any `FC_REPLAY_PATH`.

To focus on API changes and the author examples, run

```sh
FC_SEED=424242 FC_RUNS=1000 node --test stress/public-api-machine.test.js stress/author-machine.test.js
```

- [API changes](https://github.com/dills122/ordinary-hours/blob/main/stress/public-api-machine.test.js) remove, replace and restore exports in memory, checking which entry points are still different after each simulated kit build. A second property changes callback payloads and optional parameters while allowing comments and layout changes.
- [The ferry](https://github.com/dills122/ordinary-hours/blob/main/stress/author-machine.test.js) checks overnight crossings and exact boundaries. A reservation ledger predicts who boards after tied bookings, rejected actions, rewinds and JSON reloads. Trace and log queries must leave the live save untouched.

To exercise long-running worlds and interrupted storage together, run

```sh
FC_SEED=424242 FC_RUNS=1000 node --test stress/retention-machine.test.js stress/recovery-machine.test.js
```

- [Retention](https://github.com/dills122/ordinary-hours/blob/main/stress/retention-machine.test.js) compares years of scans with reused and distinct cooldown keys. An independent ledger predicts accepted visits, retained keys and the exact replay work after eviction, rewinds, reloads and repeated migrations.
- [Recovery](https://github.com/dills122/ordinary-hours/blob/main/stress/recovery-machine.test.js) separates each tab's local actions from the durable branch. It injects quota errors, transaction aborts after a successful put and blocked opens that eventually succeed. It checks first visits, migration boundaries, same-tick retries, conflicting writers and the latest durable daily history.
- [Browser checks](https://github.com/dills122/ordinary-hours/blob/main/stress/browser.test.js) abort a native IndexedDB transaction and retry the action after confirming the original save in another tab. The quota exception and blocked notification are injected so the tests do not fill a disk or depend on a particular storage quota. Reload verifies the winning branch and the original seed. See [storage recovery](https://github.com/dills122/ordinary-hours/blob/main/docs/storage-recovery.md).

To focus on the earlier replay and migration properties, run

```sh
FC_SEED=424242 FC_RUNS=1000 node --test stress/async-replay.test.js stress/rollback.test.js stress/migration-machine.test.js stress/tabs-machine.test.js stress/first-visit-machine.test.js
```

- [Batched reads](https://github.com/dills122/ordinary-hours/blob/main/stress/async-replay.test.js) overlap a frame and a log query. A list of expected ticks predicts every batch boundary as passengers finish walks, the gate opens and the passengers take seats. Abort even at the final progress report, throw from the progress callback or run out of steps. Check the previous save, next forecast and ability to record another action.
- [Rollback fuzzing](https://github.com/dills122/ordinary-hours/blob/main/stress/rollback.test.js) changes player input prefixes, nests unrepresentable values inside payloads and interrupts cancellation after an action has already edited the world. A rejected action must leave its ID available and preserve queued events.
- [Repeated migration](https://github.com/dills122/ordinary-hours/blob/main/stress/migration-machine.test.js) tracks ticket times and the revision governing each start. It checks that a migration keeps active durations, preserves later deeds and applies new rules to pending starts through rewinds, save eviction and reloads.
- [Competing tabs](https://github.com/dills122/ordinary-hours/blob/main/stress/tabs-machine.test.js) race two writers in a fresh in-memory IndexedDB instance per case. Either may win. A separate reader must see only the winning branch and its deliveries. The [browser suite](https://github.com/dills122/ordinary-hours/blob/main/stress/browser.test.js) repeats the conflict in two pages and reloads the losing tab against real IndexedDB.
- [First visits](https://github.com/dills122/ordinary-hours/blob/main/stress/first-visit-machine.test.js) start with rejected opens, race two valid clocks against another failure and reload after recording an action. Only a successful implicit open may establish the epoch. Check durable storage and page memory separately. The browser regression reloads one simulated day after a rejected rule.

To focus on the [1.x compatibility policy](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility-policy.md), run these three files together.

```sh
FC_SEED=424242 FC_RUNS=1000 node --test stress/async-machine.test.js stress/compatibility-machine.test.js stress/release-machine.test.js
```

- [Overlapping reads](https://github.com/dills122/ordinary-hours/blob/main/stress/async-machine.test.js) vary invocation and completion order, failed reads, rewinds and cancellation boundaries. Compare the forecast, input boundary and saved cursor with an independent clock. Reopen a single-slot IndexedDB save to detect late writes.
- [Cross-version saves](https://github.com/dills122/ordinary-hours/blob/main/stress/compatibility-machine.test.js) switch between alpha.9 and the checkout. Compare live and restored worlds and daily histories with uninterrupted alpha.9 playback.
- [Release planning](https://github.com/dills122/ordinary-hours/blob/main/stress/release-machine.test.js) simulates tags, rehearsals, retries and malformed versions against an in-memory registry. It never publishes.

### Run and replay the state machines

Each model predicts what should happen after a sequence of commands. The [café model](https://github.com/dills122/ordinary-hours/blob/main/stress/visits-machine.test.js) counts occupied seats and processes player actions one tick at a time. It checks active visits, accepted and rejected attempts, forecast results, log boundaries and save isolation through ties, rewinds and JSON restores. The [courier model](https://github.com/dills122/ordinary-hours/blob/main/stress/history-machine.test.js) uses arithmetic to predict the records that should survive retention changes, failed steps, retries and loading an older save.

The [handoff model](https://github.com/dills122/ordinary-hours/blob/main/stress/handoff-machine.test.js) scans a small clock independently of the event queue. Three residents finish walks, compete for seats and go home. Check early stops, instant meals, midnight ties, forecasts and rewinds. [Additional properties](https://github.com/dills122/ordinary-hours/blob/main/stress/handoff.test.js) verify same-tick deeds across saves and compare unchanged schedules with alpha.7 down to their saved bytes. The [itinerary property](https://github.com/dills122/ordinary-hours/blob/main/stress/itinerary.test.js) compares a resident list with a hand-written schedule, then adds an unrelated guest.

```sh
FC_SEED=424242 FC_RUNS=20000 node --test stress/handoff-machine.test.js stress/handoff.test.js stress/itinerary.test.js
```

The [duration tests](https://github.com/dills122/ordinary-hours/blob/main/stress/duration.test.js) count unfinished orders independently of the engine, then compare numeric and ranged schedules with alpha.7. The [forecast tests](https://github.com/dills122/ordinary-hours/blob/main/stress/forecast.test.js) scan each tick for eligible residents and compare predicted handoffs with fresh and restored playback. Run all four properties with a reproducible seed.

```sh
FC_SEED=424242 FC_RUNS=25000 node --test stress/duration.test.js stress/forecast.test.js
```

The [upgrade property](https://github.com/dills122/ordinary-hours/blob/main/stress/upgrade.test.js) takes a saved diner from alpha.7 through a trial change and rollback, checking the sign, cast and positions. The [replay model](https://github.com/dills122/ordinary-hours/blob/main/stress/replay-cost.test.js) counts work from the last usable sample or retained point through rewinds and eviction. It checks that a forecast and a failed read leave storage untouched. The [clock properties](https://github.com/dills122/ordinary-hours/blob/main/stress/clock.test.js) use exact integer arithmetic at the safe bounds and mix explicit and custom clock failures with valid reads.

```sh
FC_SEED=424242 FC_RUNS=25000 node --test stress/upgrade.test.js stress/replay-cost.test.js stress/clock.test.js
```

Set `FC_RUNS` to the number of cases **per property** and choose the generator seed. This is independent of the painting's seed. The first command runs the models alone. The second includes the rest of the generated suite.

```sh
FC_SEED=424242 FC_RUNS=5000 npm run test:models
FC_SEED=20261228 FC_RUNS=20000 npm run test:generated
```

A failing property prints a seed, path and minimized example. Rerun only that test with the reported values. For example, substitute both values below and match its name.

```sh
FC_SEED=123 FC_PATH='0:2:1' node --test --test-name-pattern='model-based playback' stress/machine.test.js
```

For a command sequence that prints `replayPath`, supply that value as `FC_REPLAY_PATH` as well. Keep the same version of fast-check and the same generators while replaying. This example exercises the cooldown boundary after a pair of tied inputs.

```sh
FC_SEED=31415926 FC_PATH='2:0:0:0:0:0:0:1:1:10:4:7:7:6:6:7:6:6' FC_REPLAY_PATH='EGU:F' node --test stress/visits-machine.test.js
```

When a failure shrinks to a small example, turn it into a fixed regression test before changing the generator.

### Release checks

For 1.0.0, [compare the published RC1 package with the stable build](https://github.com/dills122/ordinary-hours/blob/main/docs/public-api.md#verify-the-first-stable-release). Review the required world providers as the only declaration change. The stable archive must match the 1.x report. Keep the alpha.9 replay and save checks in place as a separate test of behavior.

`npm run test:package` checks [typed world definitions](https://github.com/dills122/ordinary-hours/blob/main/tools/consumer-providers.mts) and a [generated matrix](https://github.com/dills122/ordinary-hours/blob/main/tools/consumer-matrix.mjs) against the installed tarball. Ten state shapes and ten signal shapes cover empty defaults, optional fields, required fields, unions and tuples. Each pair exercises four initial values and three signal choices on both factories and both options types. That gives 4,800 cases in strict NodeNext and another 4,800 with exact optional properties under bundler resolution.

The release planner tests cover a missing package before registration, a prerelease without a stable tag, a mismatched version or changelog entry, duplicate publications with matching and mismatched digests, and the stable release channel. To check the GitHub Actions files locally with actionlint installed, run `actionlint .github/workflows/*.yml`. Follow the [release instructions](https://github.com/dills122/ordinary-hours/blob/main/RELEASING.md) for an end-to-end rehearsal.

## What the comparisons mean

Use the [upgrade guide](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility.md) to compare your own seeds, visible output and saves. Run `node tools/compare-diner.mjs` without dependencies for a scene with pedestrians and no event starts. After `npm ci`, run `node tools/compare-farwell.mjs` to compare with alpha.7. The generated suite checks log coverage over repeated and reordered reads, unkeyed checkpoint bytes against alpha.7 and independent keyed visits after a schedule edit.

- The schedule properties compare recurring offsets to a tick scan, overnight ownership to independent day arithmetic and wrapped seasonal fades to absolute intervals. Generated seeks and restarts use hand-written alpha.1 schedules as their reference. The browser suite also checks the after-hours example across New Year and a reload.
- The [calendar tests](https://github.com/dills122/ordinary-hours/blob/main/stress/calendar.test.js) check overlapping views against a sorted list of starts and Detroit departures against a UTC minute scan using the 2026 offset changes.
- The [trace tests](https://github.com/dills122/ordinary-hours/blob/main/stress/trace.test.js) split an inspection interval and compare accepted starts, active events and subsequent saves with alpha.7. A separate browser check counts IndexedDB writes during successful and failed inspections.

- The port model counts every tick in a small world. It derives docking, departure and delayed mail delivery from accepted arrivals. The real engine jumps between events. Each generated sequence applies 12–32 commands followed by two final comparisons. Commands include rewinding, reopening the world, editing returned data and reading history.
- The storage model tracks expected seeds separately across keys, modes, replacement handles, tab changes and cleared stores. Native browser tests also exercise transactions and real browser shutdown.
- The log properties check that splitting a time interval preserves all events exactly once. Other properties compare progress, cooldowns, starts and finishes against the sampled state. A fixed garden fixture checks compatibility with the original release.

## Dense replay

Estimate work from the last usable checkpoint, or from the epoch on a cold read. Count one step per scheduled day boundary, attempted start (even a rejection), timed finish and recorded input. Include follow-ups. In the [depot example](examples/dense.js), one four-minute trip starts every four minutes. A full day costs 1 plan + 360 starts + 360 finishes = 721 steps. At `365 * DAY - 1` the final finish is still pending, so a cold read takes 263,164 steps and exceeds the default 250,000.

Run `DENSE_YEAR=1 node --test test/dense.test.js` to reproduce the limit and compare recovery with uninterrupted playback. The standard suite uses three days and smaller budgets.

```js
import { createWorld, DAY } from './src/index.js'
import { depot, nearbyDispatches } from './examples/dense.js'

const live = createWorld(depot)
live.at(2 * DAY - 1)
const checkpoint = live.save()
const resumed = createWorld({ ...depot, checkpoint, maxSteps: 721 })
const frame = resumed.at(3 * DAY - 1)
console.log(frame.state.sent) // 1080 trips since the epoch

const nearby = nearbyDispatches()
console.log(nearby.active(365 * DAY - 1)[0].data) // Route on the last trip
```

- **Stateful worlds.** Keep the last good save until the new read succeeds. For a distant first visit, ship a compatible checkpoint or use `atAsync` with a measured, finite `budget`. Smaller `batchSize` values yield more often. The total budget still defaults to `maxSteps`.
- **Independent days.** The route uses an absolute start ID, and no trip extends past midnight. The example keeps the current day and either or both adjacent days if recently visited. Use a continuous world for running counts, shared cooldowns or events that span the boundary.
- **Rewinds and logs.** Keep a checkpoint at or before a rewind target. A log needs one strictly before its first requested start so events at the lower bound are included. Shortening a log can still leave a long replay from the epoch.

## Replay benchmark

After `npm ci`, run `npm run benchmark:replay` on an idle machine. The [benchmark](https://github.com/dills122/ordinary-hours/blob/main/stress/replay-benchmark.mjs) warms up each path once, then reports medians over five runs. Set `REPLAY_RUNS=9` for a longer run. Include the printed Node version, CPU, OS, architecture and sample count with timings. These are simulation measurements without rendering. There is no timing threshold.

All paths use seed `Depot`, epoch zero and target `12 * DAY - 1`. Forward timing includes world creation, reads and any saves through the final flush. A jump reads once. Daily reads sample the last millisecond of each day. Both process 4,320 starts in 8,651 steps. A separate restore from the end of day 11 needs one read, 360 starts and 721 steps. Every frame must match uninterrupted playback.

Each scrub is timed separately. Rewind half a day, return to the target, rewind six and a half days, then return again. These are the **replay steps** per read.

| Policy during forward reads | Near rewind | Return | Older rewind | Return |
| --- | ---: | ---: | ---: | ---: |
| Plain world, jump or daily | 8,291 | 360 | 3,965 | 4,686 |
| Manual or automatic, jump | 8,291 | 0 | 3,965 | 0 |
| Manual or automatic, daily | 361 | 0 | 3,965 | 0 |

Manual runs call `save()` after each forward sample. Automatic runs use `openWorld` with a daily interval and fresh `fake-indexeddb` storage. The script reads back the retained points. A jump captures one point at the target. Daily sampling captures 12 points (5,839 bytes) and keeps three (1,468 bytes). The table of frame and checkpoint sizes uses JSON bytes as a proxy for copying. Actual heap use and browser storage latency depend on the host. A zero-step return still restores and copies data.

Use these results to choose a sampling interval and retention window for a particular painting. All three policies replay from the epoch for the older rewind. Measure the host's actual scrub distances and state sizes before adding another cache.

Untimed checks cover the default limit and 721-step recovery in the [year example](#dense-replay), a 05:00 UTC boundary, overlapping three-minute windows and Detroit's 23- and 25-hour days. Independent plans can reproduce local departures, but shared counts, cooldowns or unfinished work require continuity across boundaries.

## Town benchmark

Run `npm run benchmark:town -- --check` separately on an idle machine. Set `TOWN_SIZES=100 TOWN_RUNS=9` for a focused run. The default is seven samples at each of 50, 100 and 250 residents. Use `--baseline` for the published alpha.6 measurements alone.

[The benchmark](https://github.com/dills122/ordinary-hours/blob/main/stress/town-benchmark.mjs) alternates the published package and local source, warms up each fixture, checks identical final snapshots and visit times by resident, and reports median milliseconds. It includes world creation, ten days of replay and a snapshot. Each resident attempts three outings a day. The original guard always returns true. The lookup and changing-state cases switch from full snapshots to narrow reads. The full-state control leaves the same selector in both versions. The cooldown comparison uses one rule per person in alpha.6 and a shared keyed rule in alpha.7, with one attempt per day and a two-day wait.

At 100 residents, `fullToLookup` and `fullToDataWhen` divide whole-state time by selective-read time on the **same local engine**. The first varies `when` alone. The second varies both `data` and `when` while accepted visits change state. Report the Node version, CPU, town size and run count with any timings. These measure replay work without rendering.

The optional timing gate requires the 100-resident guard to run within three times the local bare replay. The ordinary suite checks equal logs and deterministic whole-state copy counts without timing thresholds. Generated tests compare independent resident clocks through action sequences and revision changes, and require identical alpha.6 game checkpoint bytes for unchanged rules.

## Checkpoint benchmark

The history tests cover bounded retention, isolated rewinds, replay budgets, cross-tab writes, failed steps and restores, and page reloads with Map data. A checkpoint generated with the published alpha.2 package checks compatibility with its world format.

Run `npm run benchmark` separately on an idle machine. [The fixture](https://github.com/dills122/ordinary-hours/blob/main/stress/benchmark.mjs) uses a fixed seed, a daily plan and 24 twenty-minute events per simulated day. The target is 21,900 simulated days plus ten minutes from the epoch, equivalent to a year at 60× with one event in progress. The default 250,000-step limit rejects full replay. A raised, finite limit in alpha.1 produces the reference snapshot.

Chromium first loads 21,890 days plus ten minutes from scratch, in batches of 4,096 steps. After a successful save it reloads the page 30 times. Each measured visit opens IndexedDB, restores the same checkpoint ten days behind and computes the target snapshot. The benchmark checks every result against alpha.1 and requires a 95th percentile below 100 ms. Page navigation, drawing and waiting for writes are outside the measured interval. The first visit is timed separately.

The generated restart tests compare checkpoints after JSON serialization to the alpha.1 reference across ties, active events, cooldowns, pending deliveries, rewinds and log queries. Invalid records and input mutation must leave the original history intact.

These are functional tests of generated data and browser persistence. They cannot predict graphics performance, guarantee storage retention or establish that unlimited histories will replay within a frame. The 250,000-step default guard remains in place. Time and memory also depend on author-supplied callbacks.
