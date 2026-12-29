import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

// All passengers reach a closed gate at once. Their finishes enqueue handoffs
// behind the opening already scheduled for that tick. Each stay lasts one tick.
function station(seed, epoch, count) {
  const world = createWorld({
    seed, epoch, initial: { open: false, seated: 0, served: [] },
    checkpoints: { key: 'station', revision: '1' },
    plan({ after }) {
      for (let i = 0; i < count; i++) after('walk', 1, i)
      after('open', 3)
    },
    rules: {
      walk: { duration: 2, end({ event, handoff }) { handoff('sit', event.data) } },
      open: { start({ state }) { state.open = true } },
      sit: {
        duration: ({ read }) => Number(read('open')),
        start({ state, event }) { state.seated++; state.served.push(event.data) },
        end({ state }) { state.seated-- }
      }
    }
  })
  world.at(epoch)
  return world
}

const trip = fc.record({
  seed: names, epoch: fc.integer({ min: -20, max: 20 }), count: fc.integer({ min: 2, max: 6 }),
  batchSize: fc.integer({ min: 1, max: 12 })
})

test('sliced frame and log reads preserve tied handoffs and account for every step', async () => {
  await check(fc.asyncProperty(trip, async ({ seed, epoch, count, batchSize }) => {
    const w = station(seed, epoch, count)
    const initial = w.save()
    const seats = Array.from({ length: count }, (_, i) => i)
    // Walk starts, walk finishes, opening, seat starts, seat finishes.
    const ticks = [...seats.map(() => 1), ...seats.map(() => 3), 3,
      ...seats.map(() => 3), ...seats.map(() => 4)]
    const target = epoch + 4
    function slice() {
      let done = 0
      return {
        budget: ticks.length, batchSize,
        onProgress(report) {
          done = Math.min(done + batchSize, ticks.length)
          assert.deepEqual(report, {
            steps: done, time: epoch + (ticks[done] ?? 4), target, done: done === ticks.length
          })
          assert.equal(w.restore(initial), false)
          assert.throws(() => w.record('open', null, target), /busy/)
        },
        verify() { assert.equal(done, ticks.length) }
      }
    }

    const frameRead = slice(), logRead = slice()
    const [frame, log] = await Promise.all([
      w.atAsync(target, frameRead), w.eventsAsync(epoch + 1, target + 1, logRead)
    ])
    frameRead.verify()
    logRead.verify()
    assert.deepEqual(frame.state, { open: true, seated: 0, served: seats })
    assert.deepEqual(frame.active, [])
    assert.deepEqual(log.map(e => [e.type, e.data, e.start - epoch, e.end - epoch]), [
      ...seats.map(i => ['walk', i, 1, 3]), ['open', null, 3, 3], ...seats.map(i => ['sit', i, 3, 4])
    ])
    assert.equal(new Set(log.map(e => e.id)).size, log.length)
    assert.deepEqual(w.events(epoch + 1, target + 1), log)
    assert.equal(w.save().time, target)
    assert.equal(w.record('open', null, target).id, 'deed/1')
  }))
})

test('aborts, progress exceptions and short budgets leave no partial cursor or input lock', async () => {
  const stop = fc.constantFrom('abort', 'final abort', 'exception', 'budget')
  await check(fc.asyncProperty(trip, stop, fc.nat(24), fc.boolean(),
    async ({ seed, epoch, count, batchSize }, mode, index, log) => {
      const w = station(seed, epoch, count)
      const before = w.save(), steps = count * 4 + 1
      const stopAt = mode === 'final abort' ? steps : 1 + index % (steps - 1)
      const controller = new AbortController()
      const failure = new Error('stop rendering')
      let reached = 0
      const options = {
        signal: controller.signal, budget: mode === 'budget' ? stopAt : steps, batchSize,
        onProgress({ steps }) {
          reached = steps
          assert.deepEqual(w.save(), before)
          if (steps < stopAt || mode === 'budget') return
          if (mode === 'exception') throw failure
          controller.abort(failure)
        }
      }
      const result = log ? w.eventsAsync(epoch + 1, epoch + 5, options) : w.atAsync(epoch + 4, options)
      await assert.rejects(result, mode === 'budget' ? /budget/ : error => error === failure)
      assert.equal(reached, mode === 'budget' ? stopAt : Math.min(steps, Math.ceil(stopAt / batchSize) * batchSize))
      assert.deepEqual(w.save(), before)
      assert.deepEqual(w.deeds, [])
      assert.equal(w.next('sit', { within: 3 }).start, epoch + 3)
      assert.equal(w.record('open', null, epoch).id, 'deed/1')
      const frame = await w.atAsync(epoch + 3)
      assert.equal(frame.state.seated, count)
      assert.equal(frame.active.length, count)
    }))
})
