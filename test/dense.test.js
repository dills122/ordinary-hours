import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, MINUTE } from '../src/index.js'
import { depot, nearbyDispatches } from '../examples/dense.js'

test('each rejected dispatch still costs a step, but has no finish', () => {
  const closed = { ...depot, rules: { dispatch: { duration: 4 * MINUTE, when: () => false } } }
  const world = maxSteps => createWorld({ ...closed, maxSteps })
  assert.deepEqual(world(361).events(0, DAY), [])
  assert.throws(() => world(360).events(0, DAY), /maxSteps/)
})

test('a recent checkpoint covers midnight, a full day and a rewind within 721 steps', async () => {
  const days = process.env.DENSE_YEAR === '1' ? 365 : 3
  const end = days * DAY - 1
  const midnight = (days - 1) * DAY
  const reference = createWorld({ ...depot, maxSteps: 721 * days - 1 })
  reference.at(midnight - 1)
  const checkpoint = reference.save()
  const cold = createWorld(days === 365 ? depot : { ...depot, maxSteps: 721 })
  assert.throws(() => cold.at(end), /maxSteps/)

  const resumed = createWorld({ ...depot, checkpoint, maxSteps: 721 })
  const expected = reference.at(end)
  assert.equal(expected.state.sent, 360 * days)
  assert.deepEqual(resumed.at(end), expected)
  assert.deepEqual(resumed.at(midnight), reference.at(midnight))

  const short = createWorld({ ...depot, checkpoint, maxSteps: 720 })
  assert.throws(() => short.at(end), /maxSteps/)
  assert.throws(() => short.save(), /successful/)
  await assert.rejects(short.atAsync(end, { batchSize: 360 }), /budget/)
  assert.deepEqual(short.at(midnight - 1), reference.at(midnight - 1))
  assert.deepEqual(short.save(), checkpoint)
  assert.deepEqual(await short.atAsync(end, { batchSize: 360, budget: 721 }), expected)
})

test('independent four-minute dispatches agree across midnight, eviction and rewind', () => {
  const nearby = nearbyDispatches()
  const continuous = createWorld(depot)
  for (const time of [DAY - 1, DAY, DAY + MINUTE, 2 * DAY, 5 * DAY, DAY + MINUTE]) {
    assert.deepEqual(nearby.active(time), continuous.at(time).active)
    assert.ok(nearby.size <= 2)
  }
  assert.equal(nearby.size, 1)
})
