# Give each resident an evening plan

Ada and Bea start walking at 23:45, stop at 23:55 and sit down to supper at 00:05. [The example](../examples/itinerary.js) schedules all three starts in the evening planner. The host decides how to draw the walk.

Run this from the source checkout with Node 20.11+. The example uses `occurrenceKey`, which the published alpha.7 runtime ignores.

```sh
node --input-type=module <<'JS'
import { DAY, MINUTE } from './src/index.js'
import { lateSupper } from './examples/itinerary.js'

const world = lateSupper('Juniper')
for (const time of [DAY - 15 * MINUTE, DAY, DAY + 5 * MINUTE]) {
  const frame = world.at(time)
  console.log(frame.day, frame.active.map(e => [e.data.who, e.type, e.data.planDay]))
}
console.log(world.at(DAY + 5 * MINUTE).state.plates.map(p => [p.who, p.dish]))
JS
```

At midnight the clock reads day 1. Both stops are halfway through and still belong to day 0. Five minutes later Ada has pie and Bea has stew. Each evening generates a fresh list.

## Edit one person's list

The example's `itinerary` function turns plain data into a planner. Give each person a unique, stable `who` and a first offset within the day. Use positive integer milliseconds for durations. A list may cross midnight but must finish by its next repetition, one fixed day later.

```js
import { HOUR, MINUTE } from './src/index.js'
import { itinerary, lateSupper } from './examples/itinerary.js'

const plan = itinerary([{
  who: 'Ada', at: 19 * HOUR,
  steps: [
    { type: 'walk', duration: 15 * MINUTE },
    { type: 'supper', duration: 30 * MINUTE }
  ]
}])
const world = lateSupper('Juniper', plan)
console.log(world.at(19 * HOUR + 15 * MINUTE).active[0].type) // supper
```

The planner calls `after(type, offset, { who, planDay: day }, duration)`, then adds the duration to the offset. Tied starts follow list order. The rules key occurrences by resident so an unrelated guest joining at the same time leaves existing guests' seeded dishes unchanged. Bump the checkpoint revision when you change a saved world's schedule.

## Keep a reservation or wait for an actual finish

- **Omit a step** from the list to move later activities earlier by its duration.
- **Reject a step** with a predicate to leave its slot idle. In the example the stop is closed on odd evenings. Supper still starts at 00:05.
- **Interrupt a visit** with `world.record('leave', activeEvent.id, time)`. The example ends that activity immediately and keeps later reservations.

When supper should start only if the stop actually ran, remove the planned supper and call `handoff('supper', event.data, 20 * MINUTE)` in the stop's `end({ event, handoff })` hook. This attempts a successor at the actual finish, even after an early departure with positive elapsed time. A rejected stop has no end hook, so it schedules no supper. Use one approach per successor to avoid duplicate starts.
