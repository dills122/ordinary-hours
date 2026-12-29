# The 1.x compatibility policy

Ordinary Hours preserves the [public API](../api/1.x.md), deterministic playback and compatible saves throughout 1.x. The 1.0 baseline follows [1.0.0-rc.1](https://github.com/dills122/ordinary-hours/releases/tag/v1.0.0-rc.1) with one [pre-release TypeScript correction](upgrading.md#typescript-from-rc1) for required world providers. The runtime API stays fixed at RC1. We also keep the published alpha.9 package as a reference for single-reader playback and saves. Earlier alpha releases keep their original downloads.

## What stays compatible

Within 1.x, a runtime upgrade alone must let a visitor reopen the same world, see the same scene data and continue from the same save. Keep the seed, epoch, day length, initial state, rule definitions and order, inputs, callback behavior and save revision fixed. Use synchronous deterministic callbacks. A host that reads wall time or changes its own random stream inside a rule can change the story.

| Surface | Promise for 1.x |
| --- | --- |
| JavaScript and TypeScript | Keep the documented ESM exports, options, return values and callback signatures in [the runtime declarations](../src/index.d.ts). Existing valid calls in supported strict TypeScript configurations continue to type-check. New optional features may add fields. |
| Browser and jam kit | Keep the `ordinary-hours.js` and `living-timeline.js` modules, classic `.global.js` files and matching declarations. Either classic file exposes both `OrdinaryHours` and `LivingTimeline`. Keep the runtime dependency-free. |
| Node comparison tools | Keep `compare` at `ordinary-hours/testing`, its [types](../tools/compare.d.mts), coverage counts and [failure categories](compatibility.md#read-the-report). This is a separate import from the browser runtime. |
| Optional helpers | Keep the [typed](../src/helpers.d.ts) `ordinary-hours/helpers` entry point separate. Preserve fixed-rate clock rounding, range checks and explicit wall-time input. |
| Diagnostics | Preserve documented error classes, checkpoint refusal reasons, trace outcomes and boolean results. Use these values to decide how to recover. Message wording, stack traces, package internals and bundle layout may change. |

Patch releases fix defects while preserving valid calls, timelines and saves. Minor releases can add compatible features. A change that would alter a valid existing timeline needs an opt-in path or a new major version. Document observable fixes and migrations in the [changelog](../CHANGELOG.md). Deprecate public APIs with a replacement before removing them in a major release.

## What a seed reproduces

- Timestamps and durations use safe integer milliseconds. A day is a fixed span from the epoch. Hosts choose calendar dates and time zones.
- Preserve named draws for the same seed, callback scope and key, accepted starts, event IDs, durations, cooldowns and the order of tied events. Treat IDs as opaque strings. Compare them for equality and keep them intact.
- Positional IDs depend on the order of same-type attempts at that tick. [Keyed occurrences](../README.md#keep-a-visit-stable-across-edits) can isolate an existing draw from an unrelated insertion. They cannot prevent a new guest from taking the last seat.
- At a tie, finish due events, plan the day, process queued starts in order, then apply recorded actions in order. A handoff joins the queue at the actual finish, behind starts already waiting. A handoff triggered by one action runs before the next action. It keeps the chain's root identity without consuming a positional index.
- A timed event is active from its start up to, but excluding, its end. `events` and trace entries cover `[from, to)`. A forecast starts strictly after the current sample and includes its horizon. Inspection leaves the live sample alone.

## Reading and saving

For overlapping frame reads in 1.x, the most recently **requested successful** read owns the live sample. A slow earlier request can return its own frame but cannot replace a newer completed sample or save. An intentional later rewind can move the clock back. Cancellation before publication rejects the read and leaves the last successful sample intact. These overlap and cancellation rules correct edge cases in alpha.9.

Keep replay bounded. The default limit is 250,000 steps. An asynchronous budget covers all batches. A longer absence or an evicted checkpoint may require more work. A seed does not guarantee a maximum frame time, browser storage retention or identical host rendering.

| Data | How to carry it forward |
| --- | --- |
| Browser visits | Keep the same origin, storage key and seed. Preserve the seed namespace and first successful visit's epoch. Check `persistence` and `flush()` before relying on a browser save. Memory fallback lasts only for the current page or module. |
| World checkpoints | Read plain world checkpoints (alpha.2 format) and extended game checkpoints (alpha.6 onward) with the same definition and revision. Preserve active events, pending work, cooldowns and later recorded inputs across rewinds. Use JSON for portable checkpoints and treat the encoded data as opaque. |
| Daily histories | Preserve the alpha.3 history format, retained records, state and their shared references. Use structured cloning or IndexedDB. JSON loses types such as Maps. Keep the key, seed, revision and start day fixed. |

Only restore trusted data. Check a world save with `inspectCheckpoint` before replacing anything. A new engine version alone should never require a new content revision. When changing callbacks, rules or external inputs, bump the revision yourself and [migrate a copy](../README.md#upgrade-an-existing-save). Reads before the migration boundary throw. The host owns changes to its separate history model.

New 1.x readers must accept compatible saves from earlier 1.x versions. To [rehearse an upgrade](upgrading.md), keep a copy of the original application and saves. Rollback to an older reader is safe only for formats and features it understands. Test both directions before switching an existing painting.

## Before shipping

Compare the checkout and installed archive with the [versioned JavaScript and TypeScript baseline](../api/1.x.md). Follow the [API review and migration steps](public-api.md) for an intentional change.

Run the [fixed midnight fixture](../test/compatibility-policy.test.js) and [generated upgrade and rollback model](../stress/compatibility-machine.test.js). The model exchanges JSON world checkpoints and structured-cloned daily histories between alpha.9 and the checkout while a separate alpha.9 instance plays uninterrupted. Also run the [package and browser checks](../TESTING.md) and [compare the actual painting](compatibility.md#check-what-the-visitor-sees). Empty event logs alone cannot verify a host-rendered scene.
