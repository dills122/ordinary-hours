# Long-running worlds

A three-point cache can still hold three full copies of a player's input history. In the five-year town below, loading the last saved frame took zero replay steps and still required reading nearly 1.8 MB of checkpoint data. Budget separately for catch-up work and the data a visitor must load.

## Repeat the measurement

Run `npm ci` once, then use `npm run benchmark:longevity` on an idle machine. The [benchmark](../stress/longevity.mjs) takes one warm-up and the median of five more runs per operation. Use `node stress/longevity.mjs --check` for one pass of the deterministic checks without reporting timings. The ordinary `npm run check` includes this shorter pass.

Sample run on Node 24.19.0, Apple M1 Max, macOS arm64. Each cell shows completed simulation steps and elapsed milliseconds. The measurement covers engine work with counting hooks, snapshots and, for reload, in-process fake-indexeddb. Browser disk latency, rendering, network and background saving are outside this measurement.

| Operation | 365 days, 365 keys | 1,825 days, 1,825 keys | 1,825 days, 64 keys |
| --- | ---: | ---: | ---: |
| Cold jump | 2,920 / 8.324 | 14,600 / 35.521 | 14,600 / 34.008 |
| Daily playback | 2,920 / 8.021 | 14,600 / 38.379 | 14,600 / 37.719 |
| Rewind with a retained point | 6 / 0.389 | 6 / 1.868 | 6 / 1.505 |
| Rewind beyond retention | 2,894 / 6.659 | 14,574 / 30.877 | 14,574 / 30.375 |
| Reload latest frame | 0 / 3.389 | 0 / 15.457 | 0 / 14.318 |
| Migrate previous day's save | 0 / 1.391 | 0 / 5.408 | 0 / 3.639 |

The town uses seed `Wharf`, epoch zero and fixed 24-hour days. Every day has one plan, two attempts by the same resident, one finish and four recorded inputs. The second attempt fails a one-day keyed cooldown. The cold and daily paths include world creation and importing the complete journal. Daily playback samples every day's last millisecond. Both paths end at the same frame. These timings exclude recording inputs interactively.

A separate writer samples the last four day ends and keeps three saves. Rewind from the final frame by 12 hours and the previous day's point is available. Go back 84 hours and replay starts at the epoch. Reload opens a fresh world and samples the saved target. Migration times only `migrate` on a fresh world at revision 2. The test then plays one more day in eight steps and checks that its four pending inputs run exactly once.

## How much does the writer retain?

Counts and UTF-8 JSON sizes come from the actual stored checkpoints. The journal size is measured once before escaping. The three-point size includes the repeated journal, identities, state and encoded cooldowns. Key entries are summed across the retained points. These byte counts measure serialized payloads. Heap allocations and IndexedDB quota accounting vary by environment.

| Days / distinct keys | Inputs per point | Journal bytes | Key entries | Three points, bytes | Latest point, bytes | Migrated point, bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 365 / 365 | 1,460 | 92,165 | 1,092 | 349,460 | 116,503 | 13,714 |
| 1,825 / 1,825 | 7,300 | 474,435 | 5,472 | 1,789,836 | 596,630 | 69,269 |
| 1,825 / 64 | 7,300 | 474,435 | 192 | 1,691,020 | 563,672 | 3,392 |

- Choose cooldown keys that represent the actual subject. A fixed cast of 64 residents reuses 64 slots. A fresh key for every visitor keeps adding slots even after cooldowns expire.
- Lowering `checkpoints.keep` reduces duplicated saves and can make a rewind expensive. It leaves the current input journal intact. Measure with realistic payloads before selecting retention.
- [Migration](../README.md#upgrade-an-existing-save) folds the applied input prefix into a pinned baseline and carries the four future inputs forward. The old save stays separate. Use this only when a new revision can give up playback before the boundary.

## When a cold jump is too large

The [depot](../examples/dense.js) dispatches a four-minute trip every four minutes. At `1825 * DAY - 1` a continuous simulation needs `1825 * 721 - 1` steps. It stopped after the default 250,000 steps (744.883 ms in this sample). Starting at the last midnight took 720 steps (2.324 ms) and matched the active route in `nearbyDispatches`. Only the current day's count is available with that shortcut. Use a recent checkpoint instead if yesterday affects today's state.

The checks assert exact work, accepted visits, journal contents, retained times and key counts. They also require the three points to fit below six times the raw journal size and the migrated point below one quarter of that journal. Those thresholds apply only to these fixtures. A change in encoded data should prompt a review of the actual payloads before updating the budgets. Timings have no pass threshold.
