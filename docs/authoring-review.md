# Authoring a painting with Ordinary Hours

Keep the first frame as the main API. With `createWorld({ seed, epoch, rules })` and `world.at(time)`, a new author can jump straight to a visible scene. The hard part is choosing the right read, clock and storage model once the painting has a visitor.

The [RC1 author trials](#rc1-author-trials) complement the earlier code walkthrough and six-host review below. These are scripted engineering exercises. We have no measured completion times or survey results from human participants.

## RC1 author trials

Two separate AI reviewers started from the [published RC1 artifacts](https://github.com/dills122/ordinary-hours/releases/tag/v1.0.0-rc.1). They had general background on the earlier alpha and a task brief. Neither used the implementation repository, an existing painting or the other reviewer's findings. Each recorded initial observations before seeing the design rationale. The offline reviewer started with the ZIP alone.

| Task | Observed result |
| --- | --- |
| Build an original scene with strict TypeScript | A laundromat visitor washes clothes from 23:40 to 00:10, accepts a magazine at midnight and folds at the exact finish. All eight Node checks passed on Node 24 and TypeScript 5.9.3. A save at a rewound 23:55 replayed the later offer exactly once. |
| Diagnose an error | A misspelled action failed without appending a deed. Correcting the spelling worked. Offering the magazine during folding produced a `when` rejection. The compiler caught a mistyped payload. |
| Build a disconnected scene | A shore light handed off to a boat at midnight. The boat started at progress zero and went dark 5,000 ms later. A foggy night skipped the reply. Both classic filenames and globals worked in Chromium. |
| Return to the scene | On a simulated stable origin the visitor recovered the seed, epoch and one flushed action. With IndexedDB unavailable the starter reported page memory and a reload gave a different seed. Two file folders could share a seed under the same key. File storage behavior varies by browser. |

### Findings and disposition

1. **P2 · Explicit TypeScript shapes can promise missing fields.** With RC1, `createWorld<{ coat: string }, { busy: boolean }>({ epoch: 0 }).at(0)` compiles under strict settings. Both objects are empty and calling `state.coat.toUpperCase()` throws. The [recipe](cookbook.md#type-a-reusable-world-definition) includes a guard for projects pinned to RC1. The [pre-release declaration fix](upgrading.md#typescript-from-rc1) makes each provider mandatory when its default would violate the declared type. [#59](https://github.com/dills122/ordinary-hours/issues/59) tracks final qualification.
2. **P2 · The offline starter had no local guide.** The reviewer found `handoff` and `trace` in the declarations. An attempted `after` with zero delay in an end hook failed. The [new kit guide](../jam/README.md) demonstrates an exact handoff, how to read a missed start and which files to keep.
3. **P3 · A reset input cutoff surprised a returning visitor.** A checkpoint carries later deeds, but restoring it does not sample a frame. The [preview recipe](cookbook.md#keep-previews-read-only-after-reload) saves the furthest read separately. The [author model](../stress/author-machine.test.js) reopens that time, rewinds and checks that a rejected click leaves the journal intact.
4. **P3 · A copied folder reused a visitor seed.** The kit guide now explains when to keep a checkpoint key and when to choose another. A different filename alone cannot guarantee isolation.
5. **P3 · The page looked stuck.** Four RC1 recipes printed the right result while the starter still said “Opening the observatory…”. The revised JavaScript recipes update the panel too. [Browser checks](../stress/release.test.js) assert the visible result as well as the console output.

### Independent retest

A third reviewer worked from locally packed files with the revised guides. In offline Chromium, the kit example displayed both `light · accepted` and `dark · when`. All five JavaScript recipes matched their Node output in the starter panel. A separate strict TypeScript definition rejected each missing provider with the recipe’s annotation. Bare `WorldOptions` still accepted a missing `signals` and returned an undefined field.

The reviewer saved at hour 3 after actions at hours 1 and 4 and a read at hour 6. A fresh restore rejected an action at 3 but allowed one at 5. Sampling 6 before reopening the preview blocked actions at 3, 4 and 5, and allowed one at 6. These checks used local copies, without replacing either published RC1 artifact.

### Repeat the checks

Use the [published RC1 package](https://www.npmjs.com/package/ordinary-hours/v/1.0.0-rc.1) to reproduce the original behavior. For the revisions, run `npm run test:package` and `npm run test:release` in a [prepared checkout](../CONTRIBUTING.md#submit-a-change). Open a copy of the built kit with the network disabled and try both values of `clear`. Run the [typed recipe](cookbook.md#type-a-reusable-world-definition), then remove each provider separately and compile again.

## What an author has to figure out

| Task | What worked or surprised us | Recommendation |
| --- | --- | --- |
| Draw a first frame | The [ferry](../README.md#first-painting) prints `Day · blue ferry 50% across` in Node. TypeScript infers the hull, daylight and progress. The browser panel lookup needed a null check. | Keep one copyable starter. The [archive check](../tools/check-package.mjs) now runs that snippet and compiles it under strict TypeScript. Keep the exact package pin visible while npm channels differ. |
| Look up departures | The ferry is active at noon, yet the noon-to-1 log is empty. Its start was at 11. Forecasting before sampling throws. After sampling noon, the next start is at hour 35. | Show [four questions](../README.md#which-call-answers-my-question) together. Use `active` for what is happening, `events` for starts, `next` for a forecast and `trace` for decisions. |
| Choose a clock | `createWorld({})` reports a missing finite epoch. `at(0.5)` rejects fractional milliseconds. `history.at(2)` means day 2 while `world.at(2)` means an absolute timestamp. A relative epoch with the default wall clock can require decades of replay. | Label units in the editor, show an explicit timestamp first and give a clock recipe before introducing step budgets. |
| Return tomorrow | `openWorld` requires a browser window. It can manage the visitor seed itself. `openSeed` suffices when replay is cheap. `createHistory` stores an author's own daily model. | Show the environment and persistence choice up front. Teach authors to check `persistence` and the result of `flush()` before promising a saved visit. |
| Add player input | A typed event payload rejects an invalid pier at compile time. Unspecified payloads start as `unknown`. Rule names are strings. A rewind does not erase the latest time already observed for input. | Give a small typed input recipe, including nullable data, and a failed input followed by recovery. Keep runtime diagnostics for unknown rule names. |

## Walkthrough for a new author

To check the [starter](../README.md#first-painting) and [cookbook](cookbook.md), we installed the pinned alpha.9 package from a local archive in a clean directory. We ran the examples as Node modules and with the classic script, compiling the typed recipe first. We also ran the two browser examples from the candidate README in Chromium, Firefox and WebKit. These probes test the instructions. We have no observations from a first-time user yet.

A separate walkthrough used just the candidate package and its docs to build a race, record a flag choice and compare the next day's restored frame with uninterrupted playback. The first seed example switched to source-relative imports that didn't resolve from an npm project. It now [keeps the ferry and package import](../README.md#remember-just-the-seed). The browser checks verify the seed and hull across a reload, then use the checkpoint example to count a second departure one day later.

| Task | Observed result | Where the guide helps |
| --- | --- | --- |
| Install and draw | The same ferry appeared halfway across on both paths. | An npm import cannot be pasted directly into a classic script. The starter now puts the package pin, offline instructions and import change together before the longer version notes. |
| Change a schedule | Moving departure from 11 to noon changed the output from `0.5 0 0` to `0 1 1`. | [Compare the bounds](cookbook.md#schedule-a-crossing). The boat is now at progress zero, the log includes its start and it's still active at 1. |
| Reload | A fresh game recovered one bell ring and one deed. The browser script returned the same seed and one departure after reopening. | [Choose what to remember](api.md#choose-what-to-remember). Saving only the seed would lose the action. |
| Record a choice | The backdated choice threw. A live choice of west produced one deed. Changing the pier to north failed strict compilation. | [Type the payload](cookbook.md#record-a-choice-in-typescript) and keep a live timestamp separate from the preview. |
| Explain a skip | The closed gate produced `when`. The following day produced `accepted` after the gate opened. | A missing start alone gives no cause. [Read a trace](troubleshooting.md#missing-events) to see the first failed check. |

**Follow-up with first-time authors.** Give each person the tasks above without the solution links. Observe whether they can find a starting point, predict a reload and explain a missed event. Record the first confusing step separately for npm and the offline kit.

## What belongs in a helper?

| Evidence | Decision |
| --- | --- |
| [Living Paintings](https://github.com/dills122/living-paintings/blob/b8055039026d7aed27bbfe81611cd0784ce3fac3/upgrade/jam/runtime.js#L5-L11) and [the second gallery](https://github.com/dills122/living-paintings-claude/blob/45f97b247bc30daf025302ef4a31bc4533d77682/jam/runtime.js#L6-L12) use the same fixed-rate conversion. [People Watching](https://github.com/dills122/people-watching/blob/c5f55838dbb2110d3bdaf0fe5d2f0f4c002bb488/jam/runtime.js#L7-L12) first shifts the viewer's wall time. | **Best candidate for a separate import.** Share integer clock conversion. Hosts parse their manifests, choose offsets and supply the current instant. |
| [Gallery speed controls](https://github.com/dills122/living-paintings/blob/b8055039026d7aed27bbfe81611cd0784ce3fac3/upgrade/jam/playback.js#L3-L24) copy the live world and anchor a preview when speed changes. | **Keep local.** Multiplying all elapsed time by a new speed would jump the scene. The host decides whether a scrub is private and which saves can change. |
| [Library Street](https://github.com/dills122/library-street/blob/9c9b328c8625a577ddedcce175cba8ce4df87ac8/world.js#L127-L142) overlaps three-minute windows. [Open All Night](https://github.com/dills122/open-all-night/blob/38cb897ebdb2580ab3c2dd7e1b98d9061e32504f/src/plan.js#L98-L119) joins three plans around 05:00 and rounds track intervals outward. [Capitol Park](https://github.com/dills122/capitol-park/blob/66d45002e19859a8c79e06a4d11ef52ef26af03c/code/park.js#L36-L65) derives a day from two Detroit midnights. | **Keep as recipes.** Start with [rolling visits and civil dates](calendar.md). Original departure, rounding and tie identity matter. A fixed day and a 23- or 25-hour day need different boundaries. |
| [Library Street](https://github.com/dills122/library-street/blob/9c9b328c8625a577ddedcce175cba8ce4df87ac8/world.js#L230-L238) and [Capitol Park](https://github.com/dills122/capitol-park/blob/66d45002e19859a8c79e06a4d11ef52ef26af03c/code/park.js#L156-L168) both evict the oldest of five cached plans. | **Example only.** A small insertion-ordered Map is enough. Cache keys, invalidation and the right capacity depend on each scene. |
| [People Watching](https://github.com/dills122/people-watching/blob/c5f55838dbb2110d3bdaf0fe5d2f0f4c002bb488/jam/runtime.js#L35-L55) adds local time, today and yesterday to each frame. | **Compose existing APIs.** Read the host's `createHistory` at the chosen day and guard the first day before asking for yesterday. The story calendar, seed names and returned records belong to the host. |

Use the existing `recurring`, `overnight`, `handoff` and `next` for ordinary schedules and transitions. Keep movement, paths, art and sound in each host.

## Fixed-rate clock decision

The first 1.0 release candidate adds [`worldTime`](../README.md#run-a-painting-at-a-fixed-speed) as a separate typed import. For a constant 24× rate, the same arithmetic can be written directly.

```js
import { worldTime } from 'ordinary-hours/helpers'

const epoch = Date.parse('2026-01-01T00:00:00Z')
const now = epoch + 60_000
const direct = epoch + Math.floor((now - epoch) * 24)
const scaled = worldTime({ epoch, speed: 24 }, now)
console.log(direct === scaled) // true
```

The helper centralizes validation and rounding. It requires a positive finite speed and safe integer milliseconds, rejects reads before the epoch and takes an explicit wall time. The host owns parsing, viewer offsets, pausing and changes of speed. No root module or classic script import changes.

**Comparison.** The [gallery probes](../integrations/paintings/galleries.mjs) repeat 266 clock comparisons across the 26 scene manifests at the revisions above. For each gallery's ten scenes and the six People Watching scenes, test elapsed times of 0, 1, 999 and 60,000 ms, one millisecond before a day, one day and 365 days. For People Watching, use viewer offsets of −8, 0 and +5.5 hours and apply the host offset before scaling. The [full pass](../integrations/paintings/README.md) also checks visible data and saves.
