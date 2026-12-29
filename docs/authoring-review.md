# Authoring a painting with Ordinary Hours

Keep the first frame as the main API. With `createWorld({ seed, epoch, rules })` and `world.at(time)`, a new author can jump straight to a visible scene. The hard part is choosing the right read, clock and storage model once the painting has a visitor.

This review used a clean npm archive install, a strict TypeScript consumer and six host repositories. It is a code walkthrough and a set of executable probes. First-time authors still need to try the tasks themselves.

## What an author has to figure out

| Task | What worked or surprised us | Recommendation |
| --- | --- | --- |
| Draw a first frame | The [ferry](../README.md#first-painting) prints `Day · blue ferry 50% across` in Node. TypeScript infers the hull, daylight and progress. The browser panel lookup needed a null check. | Keep one copyable starter. The [archive check](../tools/check-package.mjs) now runs that snippet and compiles it under strict TypeScript. Keep the exact package pin visible while npm channels differ. |
| Look up departures | The ferry is active at noon, yet the noon-to-1 log is empty. Its start was at 11. Forecasting before sampling throws. After sampling noon, the next start is at hour 35. | Show [four questions](../README.md#which-call-answers-my-question) together. Use `active` for what is happening, `events` for starts, `next` for a forecast and `trace` for decisions. |
| Choose a clock | `createWorld({})` reports a missing finite epoch. `at(0.5)` rejects fractional milliseconds. `history.at(2)` means day 2 while `world.at(2)` means an absolute timestamp. A relative epoch with the default wall clock can require decades of replay. | Label units in the editor, show an explicit timestamp first and give a clock recipe before introducing step budgets. |
| Return tomorrow | `openWorld` requires a browser window. It can manage the visitor seed itself. `openSeed` suffices when replay is cheap. `createHistory` stores an author's own daily model. | Show the environment and persistence choice up front. Teach authors to check `persistence` and the result of `flush()` before promising a saved visit. |
| Add player input | A typed event payload rejects an invalid pier at compile time. Unspecified payloads start as `unknown`. Rule names are strings. A rewind does not erase the latest time already observed for input. | Give a small typed input recipe, including nullable data, and a failed input followed by recovery. Keep runtime diagnostics for unknown rule names. |

**Next usability check.** For [#42](https://github.com/dills122/ordinary-hours/issues/42), ask a new author to run the starter, change the crossing, diagnose a rejected departure, preserve a visitor and record a choice. Record which example they reach for, where they stall and whether they can explain the next reload. Test the offline and npm paths separately.

## What belongs in a helper?

| Evidence | Decision |
| --- | --- |
| [Living Paintings](https://github.com/dills122/living-paintings/blob/b8055039026d7aed27bbfe81611cd0784ce3fac3/upgrade/jam/runtime.js#L5-L11) and [the second gallery](https://github.com/dills122/living-paintings-claude/blob/45f97b247bc30daf025302ef4a31bc4533d77682/jam/runtime.js#L6-L12) use the same fixed-rate conversion. [People Watching](https://github.com/dills122/people-watching/blob/c5f55838dbb2110d3bdaf0fe5d2f0f4c002bb488/jam/runtime.js#L7-L12) first shifts the viewer's wall time. | **Best candidate for a separate import.** Share integer clock conversion. Hosts parse their manifests, choose offsets and supply the current instant. |
| [Gallery speed controls](https://github.com/dills122/living-paintings/blob/b8055039026d7aed27bbfe81611cd0784ce3fac3/upgrade/jam/playback.js#L3-L24) copy the live world and anchor a preview when speed changes. | **Keep local.** Multiplying all elapsed time by a new speed would jump the scene. The host decides whether a scrub is private and which saves can change. |
| [Library Street](https://github.com/dills122/library-street/blob/9c9b328c8625a577ddedcce175cba8ce4df87ac8/world.js#L127-L142) overlaps three-minute windows. [Open All Night](https://github.com/dills122/open-all-night/blob/38cb897ebdb2580ab3c2dd7e1b98d9061e32504f/src/plan.js#L98-L119) joins three plans around 05:00 and rounds track intervals outward. [Capitol Park](https://github.com/dills122/capitol-park/blob/66d45002e19859a8c79e06a4d11ef52ef26af03c/code/park.js#L36-L65) derives a day from two Detroit midnights. | **Keep as recipes.** Start with [rolling visits and civil dates](calendar.md). Original departure, rounding and tie identity matter. A fixed day and a 23- or 25-hour day need different boundaries. |
| [Library Street](https://github.com/dills122/library-street/blob/9c9b328c8625a577ddedcce175cba8ce4df87ac8/world.js#L230-L238) and [Capitol Park](https://github.com/dills122/capitol-park/blob/66d45002e19859a8c79e06a4d11ef52ef26af03c/code/park.js#L156-L168) both evict the oldest of five cached plans. | **Example only.** A small insertion-ordered Map is enough. Cache keys, invalidation and the right capacity depend on each scene. |
| [People Watching](https://github.com/dills122/people-watching/blob/c5f55838dbb2110d3bdaf0fe5d2f0f4c002bb488/jam/runtime.js#L35-L55) adds local time, today and yesterday to each frame. | **Compose existing APIs.** Read the host's `createHistory` at the chosen day and guard the first day before asking for yesterday. The story calendar, seed names and returned records belong to the host. |

Use the existing `recurring`, `overnight`, `handoff` and `next` for ordinary schedules and transitions. Keep movement, paths, art and sound in each host.

## Trial a fixed-rate clock

For a known 24× speed, direct use is short. A fixed epoch and a minute of wall time give 24 minutes of world time.

```js
import { createWorld } from 'ordinary-hours'

const epoch = Date.parse('2026-01-01T00:00:00Z')
const world = createWorld({ seed: 'Pier', epoch,
  clock: () => epoch + Math.floor((Date.now() - epoch) * 24) })
```

The reason to share this would be validation and consistent rounding across configurable speeds. Here is the TypeScript prototype used in the comparison. It can be copied into a host. **There is no published `ordinary-hours/helpers` entry point.**

```ts
export function worldTime(
  { epoch, speed }: { epoch: number, speed: number },
  now: number
): number {
  const elapsed = now - epoch
  if (!Number.isSafeInteger(epoch) || !Number.isSafeInteger(now) ||
      !Number.isSafeInteger(elapsed) || elapsed < 0 ||
      !Number.isFinite(speed) || speed <= 0) throw new RangeError('Invalid clock')
  const ticks = Math.floor(elapsed * speed)
  if (!Number.isSafeInteger(ticks) || !Number.isSafeInteger(epoch + ticks)) {
    throw new RangeError('Clock out of range')
  }
  return epoch + ticks
}

const clock = () => worldTime({ epoch: 0, speed: 24 }, 60_000)
clock() // 1_440_000
```

**Comparison.** All 266 clock comparisons agreed for the 26 scene manifests at the revisions above. For each gallery's ten scenes and the six People Watching scenes, test elapsed times of 0, 1, 999 and 60,000 ms, one millisecond before a day, one day and 365 days. For People Watching, use viewer offsets of −8, 0 and +5.5 hours and apply the host offset before scaling. These checks compare clock arithmetic only. They do not measure rendering or establish full painting compatibility.

**Before adding an export**, decide whether to reject a pre-epoch read as in the prototype, and whether paused or changing rates deserve separate semantics. All sampled speeds were positive integers. Include fractional rates, unsafe spans, overflow, invalid inputs, repeated reads, rewinds and explicit clock overrides in tests. Verify the typed subpath in an installed package, with no new runtime dependency or change to the core or classic bundle. Try it in two hosts and check that it simplifies their code. Until then, keep the recipe outside the public API.
