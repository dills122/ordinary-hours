# Living Timeline 0.3.0-alpha.1 · Test guide

## Readiness for a jam

The engine fits pieces that can reconstruct their world from a clock, seed and deterministic rules. We verified two original examples and a more demanding port simulation. The design assumes small event queues and compact state. Measure each new piece at its furthest intended date, especially if its rules create thousands of events per day.

The runtime has zero package dependencies. Development tests use fast-check, fake-indexeddb and Playwright. The full suite runs locally. Browser tests intercept a local test origin and create disposable profiles.

The [café integration](integrations/open-all-night/README.md) compares both timeline data and rendered frames against an independent checkout of the original piece.

## Reproduce the checks

Use Node 20.11+ and npm. `npm test` runs the 36 basic tests without installing anything. For the larger suites, run these commands inside the extracted folder.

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
| `npm test` | Time boundaries, deterministic replay, instance isolation, scene examples, malformed input and seed compatibility |
| `npm run test:generated` | Eleven properties with 300 generated cases each by default. Includes two state machines, malformed inputs, interpolation, arbitrary time jumps and log partitions |
| `npm run test:storage` | Concurrent fallback calls, failed writes, schema conflicts and unavailable session storage |
| `npm run test:soak` | Each example advances through 3,650 days and 50,000 further frame reads, then rewinds and replays |
| `npm run test:browser` | Six simultaneous tabs, restart with a persistent profile, tab isolation, reset, stale handles, storage failure and Node/browser agreement |

`npm run test:release` also builds the ES module and classic script, compares module output with source and opens the jam starter offline in Chromium.

For the larger deterministic run, set `FC_RUNS` to the number of cases **per property** and choose the random input generator's seed. This is independent of the painting's seed.

```sh
FC_SEED=20261228 FC_RUNS=20000 npm run test:generated
```

A failing property prints a seed, path and minimized example. Rerun only that test with the reported values. For example, substitute both values below and match its name.

```sh
FC_SEED=123 FC_PATH='0:2:1' node --test --test-name-pattern='model-based playback' stress/machine.test.js
```

## What the comparisons mean

- The port model counts every tick in a small world. It derives docking, departure and delayed mail delivery from accepted arrivals. The real engine jumps between events. Each generated sequence applies 12–32 commands followed by two final comparisons. Commands include rewinding, reopening the world, editing returned data and reading history.
- The storage model tracks expected seeds separately across keys, modes, replacement handles, tab changes and cleared stores. Native browser tests also exercise transactions and real browser shutdown.
- The log properties check that splitting a time interval preserves all events exactly once. Other properties compare progress, cooldowns, starts and finishes against the sampled state. A fixed garden fixture checks compatibility with the original release.

## Findings addressed in this release

Selection callbacks used to receive live state. A rejected candidate could leave a lasting change. Selection and continuous signal callbacks now receive copies. Invalid rules, non-boolean conditions and asynchronous hooks fail explicitly.

A first draft using local storage and Web Locks returned different first seeds to concurrent tabs in Firefox and WebKit. Persistent mode now uses a single IndexedDB read/write transaction for initial selection and a conditional transaction for reset.

These are functional tests of generated data and browser persistence. They cannot predict graphics performance, guarantee storage retention or establish that unlimited histories will replay within a frame. The 250,000-step default guard remains in place. Time and memory also depend on author-supplied callbacks.
