// Run unchanged in a disposable project before and after its npm upgrade.
import assert from 'node:assert/strict'
import { createWorld, DAY, MINUTE } from 'ordinary-hours'

const world = createWorld({
  seed: 'Night shift', epoch: 0, checkpoints: { key: 'station', revision: '1' },
  initial: { arrivals: 0 },
  rules: { train: {
    at: DAY - MINUTE, duration: [2 * MINUTE, 5 * MINUTE],
    start({ state }) { state.arrivals++ }
  } }
})
if (process.argv[2]) assert.ok(world.restore(JSON.parse(process.argv[2])))
const midnight = world.at(DAY)
assert.equal(midnight.active.length, 1)
const point = world.save()
const tomorrow = world.at(2 * DAY)
assert.equal(tomorrow.state.arrivals, 2)
console.log(JSON.stringify({ point, midnight, tomorrow, rewind: world.at(DAY - MINUTE) }))
