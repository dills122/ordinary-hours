# Changes

## Unreleased · 1.0.0

The first stable release will make the 1.x API the default for new npm installs. The [compatibility policy](https://github.com/dills122/ordinary-hours/blob/main/docs/compatibility-policy.md) covers seeded replay, JavaScript and TypeScript, browser aliases and saved worlds.

- **Coming from alpha.4.** Later releases add recorded actions, checkpoint migrations, per-resident schedules, seamless handoffs, forecasts and traces. Use the [upgrade checklist](https://github.com/dills122/ordinary-hours/blob/main/docs/upgrading.md#from-alpha-to-10) to test a copy before using new features. Keep a backup that the old reader understands.
- **Coming from alpha.9.** Check the RC1 notes below for overlapping reads, cancellation and browser storage recovery. The optional `ordinary-hours/helpers` import converts a wall clock to a fixed-rate world clock.
- **Coming from RC1.** Keep the same seed, epoch, rules and save revision for a runtime-only upgrade. The [API reference](docs/api.md), [cookbook](docs/cookbook.md) and [troubleshooting guide](docs/troubleshooting.md) ship in the package.
- **TypeScript correction.** `createWorld` and `openWorld` now require `initial` or `signals` whenever the corresponding type cannot accept an empty object. `WorldOptions` becomes a type alias. [Check shared definitions](https://github.com/dills122/ordinary-hours/blob/main/docs/upgrading.md#typescript-from-rc1) before upgrading. JavaScript defaults and save formats are unchanged.
- **Original jam entries.** Leave judged editions and their downloads pinned. Both Living Timeline and Ordinary Hours filenames remain available in the kit.
- **Offline authoring.** The kit gains a local guide to the starter, handoffs and storage. The cookbook’s JavaScript recipes display their results in the starter panel.

## 1.0.0-rc.1 · First release candidate

Try the candidate in a copy of your project with `npm install --save-exact ordinary-hours@1.0.0-rc.1`. It uses the `next` channel. Keep published paintings pinned. The seed namespace and save formats are unchanged.

- The npm package includes an [API reference](https://github.com/dills122/ordinary-hours/blob/v1.0.0-rc.1/docs/api.md), a [cookbook](https://github.com/dills122/ordinary-hours/blob/v1.0.0-rc.1/docs/cookbook.md) with runnable JavaScript and TypeScript examples, and a [troubleshooting guide](https://github.com/dills122/ordinary-hours/blob/v1.0.0-rc.1/docs/troubleshooting.md).
- Retrying with a longer action log now saves the new actions even when the sampled time matches the previous browser checkpoint. Conflicting branches still leave the losing tab in memory mode.
- A blocked seed open falls back to page memory. A blocked clear rejects, and the late connection closes without changing the saved seed.
- Import the typed `worldTime({ epoch, speed }, now)` helper from `ordinary-hours/helpers` to convert wall time at a fixed rate. The root module and standalone browser bundles keep their existing exports.
- Overlapping frame reads keep the most recently requested successful frame for forecasts, saves and future inputs. Older reads still return their own results. A later request can intentionally rewind.
- Cancelling a batched read before publication now rejects with the original abort reason, including one-batch reads, the final progress callback and empty event logs.

## 0.3.0-alpha.9 · First visits and upgrade checks

- A rejected `openWorld` no longer sets the first visit's start time. Existing epochs, seeds and save formats are unchanged.
- Compare installed engine versions and visible host output with the typed `ordinary-hours/testing` entry point for Node.
- Pin this release with `npm install --save-exact ordinary-hours@0.3.0-alpha.9`. Prereleases use `next`. Existing jam entries can keep their pinned kits.

## 0.3.0-alpha.8 · Connected activities and replay tools

- Call `handoff(type, data?, duration?)` in an end hook to start the next activity at the exact finish, including an early finish. A handoff requires positive elapsed time. Existing queued starts at that instant keep their order.
- Choose `duration` from the current state and event data at an accepted start. Use `world.next(type, { within, where })` to forecast one resident's visit while accounting for earlier arrivals.
- Give simultaneous events an optional `occurrenceKey` to keep seeded draws stable across unrelated edits. Existing definitions keep their event IDs, draws and checkpoint formats. Change the save revision when opting into keys or changing duration logic.
- Inspect active events and rejected attempts with `world.trace(from, to)` without advancing the live world. Clock errors still use `RangeError` and now explain invalid timestamps in milliseconds.
- Use strict TypeScript declarations for npm, browser modules and both classic globals. Check for nullable event data and unsupplied scheduled payloads. Unspecified payloads default to `unknown`.
- Added upgrade and rollback checks, calendar and itinerary examples, generated playback tests and a benchmark for rewinds across retained checkpoints. The default replay limit and storage policy are unchanged.

## 0.3.0-alpha.7 · Larger towns and per-resident cooldowns

- `when` and `data` now copy the town and active events only on access. Use `read('people', id, 'home')` for a detached field or record without copying unrelated state.
- Share a rule across residents with `cooldown: { every: 2 * DAY, by: ({ data }) => data.who }`. Each accepted visit starts a separate timer for its key. Numeric cooldowns retain the original shared behavior and save bytes.
- Keyed timers survive checkpoints, rewinds, actions and revision upgrades. Give changed rules a new revision. A numeric timer cannot identify a resident, so switching to keys starts fresh per-resident timers. Switching back carries the most recent accepted start.
- Added a reproducible ten-day town benchmark against the published alpha.6 package with a full-state control and equivalent per-resident visit schedules.
- Invalid timestamps now raise the expected range error without coercing objects during the migration boundary check.

## 0.3.0-alpha.6 · Player actions and save migrations

- Record dated player input with `world.record(type, data, time)`. Replay `world.deeds` alongside scheduled events or restore a self-contained game checkpoint. Tied inputs run in recording order after scheduled starts.
- Use `end(id)` and `cancel(type, predicate?)` in a start hook to finish an active event early or call off queued starts. Input rules can schedule follow-ups with `after()`.
- Migrate a trusted save into a fresh world with `world.migrate(point, { from, migrateState })`. Keep state, active events, pending work and cooldowns. The new daily plan starts at the next boundary. Missing rules for unfinished work stop migration.
- Existing worlds retain the original seeds, event IDs, ordering, browser names and checkpoint bytes. Games that record actions or migrate use an extended checkpoint that requires alpha.6. Keep the original save for rollback.

## 0.3.0-alpha.5 · Game clocks and forecasts

- Pass a synchronous `clock` to `createWorld` or `openWorld` to use game time. Explicit timestamps still take precedence. The default remains `Date.now()`.
- Call `world.next(type, { within })` after sampling to find the first accepted future start without moving the live world or saving a prediction. The horizon includes its endpoint and respects `maxSteps`.
- Use `world.inspectCheckpoint(point)` to learn why a save was refused before restoring it. The boolean `restore` API, saved formats, event order, seeded results, browser aliases and storage keys are unchanged.
- This release covers deterministic timelines. Player action logging and migration between incompatible rules remain outside the API.

## 0.3.0-alpha.4 · Ordinary Hours

- Added `recurring` for reusable planner offsets, `overnight` for shifts that cross a day boundary and `seasonalTransition` for smooth calendar weights.
- Renamed Living Timeline to Ordinary Hours. The npm package is `ordinary-hours`. Existing jam kits keep working. Browser downloads include the previous filenames and the `LivingTimeline` global alongside `OrdinaryHours`.
- Added named TypeScript types for planners, event hooks, signals and schedule options.
- Added an after-hours example and an offline install check for the packed package.
- No changes to seed storage, event ordering or checkpoint formats. Keep the existing revision when changing only the runtime. Give changed schedules a new revision.

## 0.3.0-alpha.3

Added bounded host history with optional browser persistence.

## 0.3.0-alpha.2

Added checkpointed replay, batched reads and opt-in browser worlds.

## 0.3.0-alpha.1

Initial jam release.
