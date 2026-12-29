# Check a runtime upgrade

Use the [upgrade and rollback checklist](upgrading.md) to pin one distribution, refresh offline copies and keep the original saves safe.

Before swapping the script in a painting, compare two fresh worlds using the same seed, epoch, day length, rules and checkpoint revision.

## Compare two packages in a separate project

Starting with alpha.9, `ordinary-hours/testing` provides `compare` and TypeScript declarations for Node 20.11+. It ships separately from the browser entry and offline kit.

In an empty directory, install the version your painting uses under an alias and the version you want to try under its usual name. This example checks an upgrade from alpha.7 to alpha.9.

```sh
npm init -y
npm install --save-exact ordinary-hours-pinned@npm:ordinary-hours@0.3.0-alpha.7
npm install --save-exact ordinary-hours@0.3.0-alpha.9
```

To test an unpublished change, run `npm ci` in the engine checkout and use its packed archive for the last install. From a directory beside a checkout named `ordinary-hours`, run `npm install --save-exact "./$(npm pack --silent ../ordinary-hours)"`.

Save this as `compare.mjs` and run `node compare.mjs`. Use the same imports in a TypeScript ES module with NodeNext resolution.

```js
import * as pinned from 'ordinary-hours-pinned'
import * as candidate from 'ordinary-hours'
import { compare } from 'ordinary-hours/testing'

const report = compare(
  { ...pinned, version: 'alpha.7' }, { ...candidate, version: 'candidate' },
  {
    world: {
      seed: 'Sidewalk', epoch: 0, checkpoints: { key: 'street', revision: '1' },
      initial: { guests: ['Ada', 'Bea'] }
    },
    times: [0, 400, 0],
    visible: ({ frame }) => frame.state.guests
  }
)
console.log(report)
```

Expect three visible samples, three more after restore and `logs` under `empty`. To simulate a missing guest, add `visible: () => ['Ada']` to the candidate object. The script fails at `visible time 0[1]` even though neither engine started an event. Replace the sample with your own host projection and check the [report](#read-the-report) before upgrading.

## Run the checkout examples

Run the [Farwell fixture](../tools/compare-farwell.mjs) from a source checkout with Node 20.11+.

```sh
npm ci
node tools/compare-farwell.mjs
```

The pinned alpha.7 package and the checkout should agree on frames, world restore, logs, records and history restore. The fixture starts at noon with Ada and Bea at lunch, crosses midnight, then rewinds and repeats a read. A separate town history retains two days and revisits day zero after eviction.

Run `node tools/compare-farwell.mjs --edit` to insert Cal before Ada in the candidate only. It compares visit lengths by guest, exits with code 1 and prints the first difference in sample order.

```text
alpha.7 → checkout seed Farwell visible time 43200000.durationMs.Ada expected 2735124, observed 2284023
```

Under alpha.7's default ordering, inserting Cal also changes Ada's visit from 45.6 to 38.1 minutes and Bea's from 38.1 to 49.5. [The regression test](../test/compare.test.js) pins these durations to the millisecond.

## Check what the visitor sees

In the [diner example](../tools/compare-diner.mjs), the host chooses pedestrians from daily history and computes their positions. The event log stays empty even on a busy sidewalk. Run `node tools/compare-diner.mjs` from the checkout without installing anything. It compares seven visible samples and seven more after restore. The five log intervals contain zero starts, so the report lists `logs` under `empty`.

Try each deliberate failure with `node tools/compare-diner.mjs` followed by one flag. Each exits with code 1.

| Flag | First finding |
| --- | --- |
| `--missing` | At 400 ms, Bea is missing from the candidate. |
| `--moved` | At 400 ms, Ada's x coordinate changes from 4 to 5. |
| `--shared` | At 0 ms, both hosts try to read movement 400 ms before the story begins. |

Sample the first instant, both sides of a movement boundary (399 and 400 ms here), midnight and a rewind. The default diner holds the opening pose during the lookback. Choose the behavior that fits your own scene.

## Try your own painting

Save the following as an ES module in the repository root. Replace the world with your own deterministic options. Choose a first sample with an active visit and include exact starts, finishes and rewinds.

```js
import * as pinned from 'ordinary-hours-alpha7'
import * as source from './src/index.js'
import { compare } from './tools/compare.mjs'

for (const seed of ['Farwell', 'Flint']) {
  const report = compare(
    { ...pinned, version: 'alpha.7' }, { ...source, version: 'checkout' },
    {
      world: {
        seed, epoch: 0, dayLength: 100, checkpoints: { key: 'street', revision: '1' },
        rules: { bus: { at: 95, duration: [10, 15] } }
      },
      times: [95, 100, 110, 195, 94, 95],
      visible: ({ frame }) => frame.active.map(bus => ({ id: bus.id, progress: bus.progress }))
    }
  )
  console.log(seed, report)
}
```

The [Node utility](../tools/compare.mjs) takes labeled factories. Supply `world` and `times` in integer milliseconds, `history` and `days` in integer day numbers, or both. An optional synchronous `visible` function returns the data you would draw. Use a shared function in the fixture, or put a different `visible` on each labeled factory to compare two host implementations. Return deterministic, structured-cloneable data. No canvas or browser is required.

| Inputs | Detached data passed to `visible` |
| --- | --- |
| World only | `{ time, frame, day }` at each requested time |
| History only | `{ day, record }` at each requested day |
| Both | `{ time, frame, day, record }` with the record for `frame.day`. Explicit history days are checked separately. |

Visible comparisons run alongside the raw comparisons. Matching positions cannot hide a change to a frame, history record or event log.

## Read the report

- `passed` lists completed checks. `empty` flags logs with zero starts or visible output that was empty at every sample (nullish values, empty strings, arrays, maps, sets, plain objects or buffers). Return the list itself to check for an empty cast. A quiet scene can be intentional.
- `unsupported` lists checks that could not run. For example, alpha.1 supports frames and logs only. Omitted checkpoint settings skip world restore. Two distinct times are needed for a log interval.
- `counts` counts each compared frame, explicit history record and visible sample once, including repeated reads. It excludes extra history lookups used to draw a frame. Logs count event starts in adjacent sorted, distinct intervals `[from, to)`. Sample beyond the last start you care about.
- Each supported restore uses a copy of the reference's first save and a fresh candidate. The reference keeps playing uninterrupted. Check `saves`, `restores`, `restoredFrames`, `restoredRecords` and `restoredVisible` separately. The diner makes three saves and restores. The world and its visible history resume from the first frame. An independent history resumes from the first explicit day so later probes cannot evict a record needed for playback. A refused save fails the run with the reason when available.

If a paired read throws, the utility checks both sides and stops at that sample. The error code identifies a candidate-only `regression`, a `baseline-only` failure, a `shared-failure` (same error name and message) or `different-failures`. Even a shared failure needs investigation. A successful run covers only the seeds, times and outputs sampled.
