# Check a runtime upgrade

Before swapping the script in a painting, compare two fresh worlds using the same seed, epoch, day length, rules and checkpoint revision. Run the [Farwell fixture](../tools/compare-farwell.mjs) from a source checkout with Node 20.11+.

```sh
npm ci
node tools/compare-farwell.mjs
```

The pinned alpha.7 package and the checkout should agree on frames, world restore, logs, records and history restore. The fixture starts at noon with Ada and Bea at lunch, crosses midnight, then rewinds and repeats a read. A separate town history retains two days and revisits day zero after eviction.

Run `node tools/compare-farwell.mjs --edit` to insert Cal before Ada in the candidate only. It deliberately exits with code 1 and prints the first difference in sample order.

```text
alpha.7 → checkout seed Farwell frames time 43200000.active[0].data.who expected 'Ada', observed 'Cal'
```

Under alpha.7's default ordering, inserting Cal also changes Ada's visit from 45.6 to 38.1 minutes and Bea's from 38.1 to 49.5. [The regression test](../test/compare.test.js) pins these durations to the millisecond.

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
      times: [95, 100, 110, 195, 94, 95]
    }
  )
  console.log(seed, report)
}
```

The [Node utility](../tools/compare.mjs) takes labeled factories. Supply `world` and `times` in integer milliseconds, `history` and `days` in integer day numbers, or both. Logs cover adjacent sorted sample times as half-open intervals, so sample beyond the last start you care about. Each restore uses a copy of the reference's first save and a fresh candidate. The reference keeps playing uninterrupted.

Check `unsupported` separately. For example, alpha.1 supports frames and logs only. Omitted checkpoint settings skip world restore. A refused save fails the run and reports the reason when the engine provides one. Compare more seeds and times before upgrading a live piece. These checks cover sampled data only.
