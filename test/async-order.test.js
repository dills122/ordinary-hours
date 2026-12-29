import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/index.js'

const options = {
  seed: 'Bell', epoch: 0, dayLength: 10,
  checkpoints: { key: 'bells', revision: '1' },
  rules: { bell: { at: 1 } }
}

test('the latest successful request owns the clock, even when it is a rewind', async () => {
  for (const checkpoints of [undefined, options.checkpoints]) {
    const world = createWorld({ ...options, checkpoints })
    const earlier = world.atAsync(5, { batchSize: 1 })
    world.at(15)
    assert.equal((await earlier).time, 5)
    assert.equal(world.next('bell', { within: 20 }).start, 21)
    if (checkpoints) assert.equal(world.save().time, 15)

    const future = world.atAsync(35, { batchSize: 2 })
    const rewind = await world.atAsync(2)
    assert.equal((await future).time, 35)
    assert.equal(rewind.time, 2)
    assert.equal(world.next('bell', { within: 20 }).start, 11)
    // Only a published read can advance the input boundary.
    assert.throws(() => world.record('bell', null, 14), /past/)
    world.record('bell', null, 15)
  }
})

test('a failed newer request does not suppress a successful pending read', async () => {
  const world = createWorld({ ...options, signals({ time }) {
    if (time === 15) throw new Error('unavailable')
  } })
  const pending = world.atAsync(5, { batchSize: 1 })
  assert.throws(() => world.at(15), /unavailable/)
  await assert.rejects(world.atAsync(15), /unavailable/)
  await pending
  assert.equal(world.save().time, 5)
  assert.equal(world.record('bell', null, 5).id, 'deed/1')
})

test('abort from signals or before an empty log settles preserves the last good frame', async () => {
  const ac = new AbortController()
  const stop = new Error('closed')
  const world = createWorld({ ...options, signals({ time }) {
    if (time === 2) ac.abort(stop)
  } })
  world.at(0)
  const before = world.save()
  await assert.rejects(world.atAsync(2, { signal: ac.signal }), error => error === stop)
  await assert.rejects(world.eventsAsync(3, 3, { signal: ac.signal }), error => error === stop)
  const later = new AbortController()
  const empty = world.eventsAsync(3, 3, { signal: later.signal })
  later.abort(stop)
  await assert.rejects(empty, error => error === stop)
  assert.deepEqual(world.save(), before)
  assert.deepEqual(await world.eventsAsync(3, 3), [])
  assert.equal(world.record('bell', null, 0).id, 'deed/1')
})

test('one-batch reads keep the original signal until publication', async () => {
  const world = createWorld(options)
  world.at(0)
  const ac = new AbortController()
  const opts = { signal: ac.signal }
  const frame = world.atAsync(2, opts)
  const log = world.eventsAsync(0, 3, opts)
  opts.signal = new AbortController().signal
  ac.abort()
  await Promise.all([frame, log].map(read => assert.rejects(read, { name: 'AbortError' })))
  assert.equal(world.save().time, 0)
})
