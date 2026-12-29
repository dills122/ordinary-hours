import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { createWorld, openWorld } from '../src/index.js'
import { check } from './check.js'
import { calendarChecks } from './replay-calendar.mjs'

test('calendar controls check ownership across offset, overlapping and local days', () => {
  calendarChecks()
})

test('scrubs replay only the work after the latest usable sample or retained point', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const put = IDBObjectStore.prototype.put
  const writes = []
  IDBObjectStore.prototype.put = function (rows, key) {
    writes.push(rows.map(point => point.time))
    return put.call(this, rows, key)
  }
  t.after(() => {
    IDBObjectStore.prototype.put = put
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })

  const calendar = fc.record({
    epoch: fc.integer({ min: -100, max: 100 }), width: fc.integer({ min: 3, max: 20 }),
    keep: fc.integer({ min: 2, max: 4 }), older: fc.integer({ min: 1, max: 4 }),
    probes: fc.array(fc.nat(160), { maxLength: 6 })
  })
  await check(fc.asyncProperty(calendar, async ({ epoch, width, keep, older, probes }) => {
    globalThis.window = { indexedDB: new IDBFactory() }
    writes.length = 0
    const duration = width - 1
    const options = {
      seed: 'Port', epoch, dayLength: width, initial: { trips: 0 },
      rules: { trip: { at: 0, duration, start({ state }) { state.trips++ } } }
    }
    const checkpoints = { key: 'port', revision: '1', keep, interval: width }
    const days = Array.from({ length: keep + older }, (_, i) => epoch + (i + 1) * width - 1)
    const target = days.at(-1), retained = days.slice(-keep)
    const plain = createWorld(options), manual = createWorld({ ...options, checkpoints })
    const auto = await openWorld({ ...options, checkpoints })
    for (const time of days) {
      const expected = plain.at(time)
      assert.deepEqual(manual.at(time), expected)
      assert.deepEqual(auto.at(time), expected)
      manual.save()
    }
    assert.equal(await auto.flush(), true)
    assert.equal(writes.length, days.length)
    assert.deepEqual(writes.at(-1), retained.slice().reverse())

    // Each complete day has a plan, a start and a finish. The finish is
    // still pending before the final tick. Count work without timing it.
    function through(time) {
      if (time < epoch) return 0
      return 3 * Math.floor((time - epoch) / width) + 2 + Number((time - epoch) % width === duration)
    }
    const queries = [target - 1, target, retained[0] - 1, target,
      ...probes.map(n => epoch + n % (target - epoch + 1)), target]
    let last = target
    for (const time of queries) {
      const expected = createWorld(options).at(time)
      for (const world of [plain, manual, auto]) {
        const points = world === plain ? [] : retained.filter(p => p <= time)
        const from = Math.max(last <= time ? last : epoch - 1, ...points)
        let work
        const frame = await world.atAsync(time, { onProgress({ steps }) { work = steps } })
        assert.equal(work, through(time) - through(from))
        assert.deepEqual(frame, expected)
      }
      last = time
    }
    assert.equal(auto.next('trip', { within: 1 }).start, target + 1)
    await assert.rejects(auto.atAsync(target + width, { budget: 1 }), /budget/)
    assert.equal(await auto.flush(), true)
    assert.equal(writes.length, days.length)
    const reloaded = await openWorld({ ...options, checkpoints, maxSteps: 1 })
    assert.deepEqual(reloaded.at(target), plain.at(target))
  }))
})
