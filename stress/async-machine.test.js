import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { IDBFactory } from 'fake-indexeddb'
import { createWorld, openWorld } from '../src/index.js'
import { check, names } from './check.js'

const badFrame = 128 // Beyond the ten generated races, each advancing at most nine ticks.

// Exactly one step per tick, planning at even times and ringing at odd ones.
// A batch ending one tick early always yields. Single-batch reads settle in
// microtasks before that timer can run, regardless of machine speed.
function clock(seed, keep) {
  return {
    seed, epoch: 0, dayLength: 2, checkpoints: { key: 'bells', revision: '1', keep, interval: 1 },
    initial: { rings: 0 },
    signals({ time, state }) {
      if (time === badFrame) throw new Error('Signal failed')
      return { next: time + 1 + time % 2, heard: state.rings }
    },
    rules: { bell: { at: 1, start({ state }) { state.rings++ } }, mark: {} }
  }
}

const rings = time => Math.floor((time + 1) / 2)

function frame(snapshot, time) {
  assert.equal(snapshot.time, time)
  assert.equal(snapshot.state.rings, rings(time))
  assert.deepEqual(snapshot.signals, { next: 2 * rings(time) + 1, heard: rings(time) })
}

function observe(world, time) {
  assert.equal(world.save().time, time)
  assert.equal(world.next('bell', { within: 2 })?.start, 2 * rings(time) + 1)
}

class Race {
  constructor(kind, offset) { Object.assign(this, { kind, offset }) }
  check() { return true }
  toString() { return this.kind + '(' + this.offset + ')' }
  async run(m, world) {
    const { kind, offset } = this
    const older = m.high + offset + 2
    const pending = world.atAsync(older, { batchSize: offset + 1 })
    assert.throws(() => world.record('mark', null, older), /busy/)

    const newer = kind === 'rewind' ? Math.max(0, m.time - offset - 1) : older + 1
    const superseded = ['sync', 'async', 'rewind'].includes(kind)
    if (superseded) {
      frame(kind === 'sync' ? world.at(newer) : await world.atAsync(newer), newer)
      m.time = newer
      // A third read can advance through many ticks before sampling fails.
      // The second frame must survive both the failure and the late first read.
      if (kind === 'sync') assert.throws(() => world.at(badFrame), /Signal failed/)
    } else if (kind === 'log') {
      const log = await world.eventsAsync(0, newer + 1)
      assert.deepEqual(log.map(event => event.start), Array.from({ length: rings(newer) }, (_, i) => 2 * i + 1))
    } else if (kind === 'budget') {
      await assert.rejects(world.atAsync(newer, { budget: 1 }), /budget/)
    } else {
      const controller = new AbortController()
      const reason = new Error(kind)
      const read = world.atAsync(newer, {
        signal: controller.signal,
        onProgress() {
          if (kind === 'throw') throw reason
          controller.abort(reason)
        }
      })
      await assert.rejects(read, error => error === reason)
    }
    observe(world, m.time)
    frame(await pending, older)
    // A log or failed frame cannot take ownership from the older read.
    if (!superseded) m.time = older
    m.high = Math.max(m.high, m.time)
    observe(world, m.time)
  }
}

test('only newer successful frames supersede sliced reads through rewinds and failures', async t => {
  // Retain a real task boundary without paying a millisecond per command.
  // The IndexedDB property below uses normal timers after this mock resets.
  const timeout = globalThis.setTimeout
  const timer = t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) =>
    ms === 0 ? setImmediate(fn, ...args) : timeout(fn, ms, ...args))
  const race = fc.tuple(fc.constantFrom('sync', 'async', 'rewind', 'log', 'budget', 'throw', 'abort'),
    fc.nat(6)).map(args => new Race(...args))
  const commands = fc.commands([race], { maxCommands: 10, size: 'medium', replayPath: process.env.FC_REPLAY_PATH })
  await check(fc.asyncProperty(names, commands, async (seed, sequence) => {
    timer.mock.resetCalls() // Release callbacks retained from the previous case.
    const world = createWorld(clock(seed, 2))
    const model = { time: 0, high: 0 }
    frame(world.at(0), 0)
    await new Race('sync', 1).run(model, world)
    await fc.asyncModelRun(() => ({ model, real: world }), sequence)
    await new Race('rewind', 1).run(model, world)
    // A discarded frame further in the future cannot block this input.
    assert.throws(() => world.record('mark', null, model.high - 1), /past/)
    assert.equal(world.record('mark', null, model.high).id, 'deed/1')
  }))
})

test('a group of concurrent reads can settle in any order, including partial cancellation', async t => {
  // Each read needs one last tick. Hold just that continuation so the
  // generator can choose any completion order without depending on timers.
  const ready = []
  const timer = t.mock.method(globalThis, 'setTimeout', fn => ready.push(fn))
  const request = fc.record({ time: fc.integer({ min: 2, max: 32 }), cancel: fc.boolean(), rank: fc.nat() })
  await check(fc.asyncProperty(names, fc.array(request, { minLength: 2, maxLength: 7 }), async (seed, batch) => {
    timer.mock.resetCalls()
    ready.length = 0
    const world = createWorld(clock(seed, 1))
    world.at(0)
    const pending = batch.map(({ time, rank, cancel }, index) => {
      const controller = new AbortController()
      const read = world.atAsync(time, { batchSize: time - 1, signal: controller.signal })
      return { index, time, rank, cancel, controller, read }
    })
    assert.equal(ready.length, pending.length)
    let winner = -1
    for (const { index, time, cancel, controller, read } of pending.sort((a, b) => a.rank - b.rank)) {
      if (cancel) controller.abort()
      ready[index]()
      if (cancel) await assert.rejects(read, { name: 'AbortError' })
      else {
        frame(await read, time)
        winner = Math.max(winner, index)
      }
      observe(world, winner < 0 ? 0 : batch[winner].time)
    }
  }))
})

test('aborted and superseded reads leave the sole durable checkpoint intact', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })
  const phase = fc.constantFrom('same turn', 'midway', 'last microtask', 'before')
  await check(fc.asyncProperty(names, phase, fc.boolean(), fc.integer({ min: 3, max: 20 }), fc.nat(8),
    async (seed, when, log, time, gap) => {
      globalThis.window = { indexedDB: new IDBFactory() }
      const config = clock(seed, 1)
      const world = await openWorld(config)
      frame(world.at(time), time)
      const target = time + 2 + gap
      const controller = new AbortController()
      const reason = new Error(when)
      const abort = () => controller.abort(reason)
      const options = {
        signal: controller.signal, batchSize: when === 'midway' ? 1 : 100,
        onProgress({ done }) {
          if (!done && when === 'midway') abort()
          if (done && when === 'last microtask') queueMicrotask(abort)
        }
      }
      if (when === 'before') abort()
      const read = log ? world.eventsAsync(time, target + 1, options) : world.atAsync(target, options)
      if (when === 'same turn') abort()
      await assert.rejects(read, error => error === reason)
      const late = world.atAsync(target, { batchSize: gap + 1 })
      frame(world.at(time + 1), time + 1)
      frame(await late, target)
      assert.equal(await world.flush(), true)
      // Any accidental write at target would evict time + 1. A fresh reader
      // with just one step cannot reconstruct the winning frame from day zero.
      const reload = await openWorld({ ...config, maxSteps: 1 })
      frame(reload.at(time + 1), time + 1)
      assert.equal(await reload.flush(), true)
      observe(world, time + 1)
      assert.equal(world.record('mark', null, time + 1).id, 'deed/1')
      assert.equal(await world.flush(), true)
    }))
})
