# Troubleshooting Ordinary Hours

[First painting](../README.md#first-painting) · [API reference](api.md) · [Cookbook](cookbook.md)

## Setup and time

| Symptom | Check and recover |
| --- | --- |
| An import or method is missing | Check `npm ls ordinary-hours --depth=0` against the [example's version](../README.md#install-ordinary-hours). Use `.mjs` for a Node ES module. The separate helpers import requires 1.0.0-rc.1 or later. |
| `OrdinaryHours` is undefined | In the offline kit, load `ordinary-hours.global.js` before `world.js`. Use `const { createWorld } = OrdinaryHours` in a classic script. The ES module uses imports instead. |
| A browser helper fails in Node | Use `createWorld` with an explicit epoch and [manual checkpoints](cookbook.md#reload-a-game-from-a-manual-save). Run `openSeed` and `openWorld` in a browser window. |
| A time throws `RangeError` | Check `Number.isSafeInteger(time)`, the epoch and any migration boundary. Convert seconds to milliseconds first, for example `Math.floor(seconds * 1000)`. Keep the result and elapsed span in the safe integer range. |
| The first read is unexpectedly expensive | With `epoch: 0`, `at()` uses the wall clock unless you supply a clock. Try `at(12 * HOUR)` on a relative clock. Check dense repeating rules and accidental loops. Resume from a checkpoint or plan independent days where the story permits. [Bound replay work](../README.md#scope-and-cost). |

## Missing events

1. Sample the frame with `world.at(t)`. A timed event disappears exactly at its end. An instant event only runs its start hook.
2. Check `world.events(t, t + 1)` for starts at that exact millisecond. A crossing already underway can appear in `active` with an empty start log.
3. Inspect `world.trace(t, t + 1).entries`. For a wider search, check `truncated` and narrow the interval if needed. The first failed check explains a skipped attempt. [Run the ferry example](cookbook.md#diagnose-a-skipped-departure).

| Outcome | Next check |
| --- | --- |
| No row | Verify the rule name, daily offset, clock origin and lower and upper bounds. Check whether a start was queued or canceled. |
| `cooldown` | Find the last accepted start of this type. The minimum spacing is measured from its start. |
| `chance` | Check the probability. Repeating the same seeded attempt repeats the draw. |
| `keyedCooldown` | Compare the keys produced by `by` for the resolved payloads. Two residents may be sharing a key. |
| `when` | Inspect the condition against state at the attempted start. An action recorded at that timestamp runs after the scheduled attempt. |
| `accepted` | Check duration, early finishes and the renderer's filter. Duration zero leaves no active interval. |

If `next` throws, verify the type and sample a frame first, including after a restore. A `null` result means no accepted match strictly after that sample and through the inclusive horizon. Check `within` in milliseconds and try removing `where`.

## Input

- **Cannot record in the past.** Keep track of the furthest time you've sampled successfully, even if you later rewind. Wait for pending reads, then record at or beyond both that time and the last recorded action. [Try a backdated choice and recover](cookbook.md#record-a-choice-in-typescript).
- **An old preview accepts input after reload.** The recorded actions survive a restore. The furthest read belongs to the previous instance. [Sample the saved live time before reopening the preview](cookbook.md#keep-previews-read-only-after-reload).
- **An action is logged but the scene is unchanged.** `deeds` includes rejected attempts. Check the trace for the action's time. Keep guaranteed input rules free of filters.
- **A callback fails during replay.** Keep the callback synchronous. Read external data before building the world and record choices as JSON data. Leave rendering and network work outside the rules.

## Storage and reload

For a browser visit, use a stable origin, key, seed and epoch. Check [the reload example](../README.md#try-a-reload) over a local server. Opening a file directly can give different storage behavior across browsers.

| Observation | Safe next step |
| --- | --- |
| `world.persistence === 'off'` | `createWorld` leaves storage to you. Enable `checkpoints` and call `save()` after a successful sample. |
| `openSeed` reports `'memory'` | The temporary seed may differ from a saved visitor's seed. Keep the visits separate. Clearing a persistent seed requests deletion. |
| Browser world reports `'memory'` or `flush()` returns false | Keep the page open. Preserve `world.save()` and `world.deeds` before a retry. Use one writer and check for a newer save in another tab. [Recovery steps](https://github.com/dills122/ordinary-hours/blob/main/docs/storage-recovery.md) include version limits for same-time retries. |
| A checkpoint is refused | Use `const status = world.inspectCheckpoint(point)` and read `status.reason` when `status.ok` is false. Check the original key, revision, seed, epoch, day length, definition and input log. Keep the original copy. [Migrate a changed definition](../README.md#upgrade-an-existing-save). |
| A history cannot reload | Use structured cloning for a history. Load into a fresh history before calling `at(day)`. Verify the saved day is within the requested cutoff. A newer stored day can also prevent an older write. |

For checkpoint-enabled world state and action payloads, use a JSON tree of plain objects, dense arrays, strings, booleans, finite numbers other than negative zero, and `null`. Remove shared references and cycles. Browser storage can be evicted, so keep a separate backup of important saves.
