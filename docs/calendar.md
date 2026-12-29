# Rolling visits and Detroit dates

These [host examples](../examples/calendar.js) leave the engine's fixed `DAY` and custom `dayLength` unchanged. Run the snippets as ES modules from a source checkout.

## Join overlapping three-minute views

```js
import { MINUTE } from './src/index.js'
import { rollingVisits, joinStarts } from './examples/calendar.js'

const street = rollingVisits({
  seed: 'Library', longest: 8 * MINUTE,
  plan({ time, pick, after }) {
    const reader = pick('reader/' + time, ['Ada', 'Bea', 'Cal'])
    after('visit', MINUTE, reader, 8 * MINUTE)
  }
})
const left = street.at(0)
const right = street.at(2 * MINUTE)
console.log(joinStarts(left, right).length) // 2 starts, at minutes 1 and 4
```

Each plan owns starts in a three-minute interval aligned to timestamp zero. Schedule `visit` with a delay of at least zero and less than three minutes. A view can start anywhere. Its `starts` cover `[from, to)`, including instants. Its `active` list includes visits underway at `from`, preserving the original ID, start and progress. A finish at `from` has already left. Join consecutive or overlapping views in time order to count each start once.

Declare the maximum duration in `longest` (up to one day in this recipe). The reader looks back that far and rounds down to the start of the owning plan. For eight-minute visits it caches at most five plans, including partial intervals at either end. A rewind regenerates evicted plans.

Every plan is an independent world at day zero. Include the absolute plan time in random keys. A continuous world's planner also uses its day index, so switching recipes can change its draws. Keep existing seeded worlds on their original planning scheme. Use a continuous world with [checkpoints](../TESTING.md#dense-replay) when earlier visits affect later choices, share cooldowns or can end early.

## Plan one Detroit date

```js
import { detroitDepartures } from './examples/calendar.js'

const start = Date.parse('2026-11-01T00:00:00-04:00')
const end = Date.parse('2026-11-02T00:00:00-05:00')
const trips = detroitDepartures('Park', start, end)
console.log(trips.map(e => e.data)) // ['01:30', '01:30', '02:30']
```

Supply both consecutive local midnights as absolute milliseconds from the host calendar. Adding 24 hours misses the last hour on November 1 and overshoots March 8 in 2026. The example scans real half-hour instants and uses `Intl.DateTimeFormat` with `America/Detroit` to match two departure labels. It skips the missing 02:30 on the 23-hour spring day and schedules both occurrences of 01:30 on the 25-hour autumn day. Use the absolute start or event ID to distinguish them.
