# Changes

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
