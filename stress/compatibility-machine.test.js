import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import * as pinned from 'ordinary-hours-alpha9'
import * as candidate from '../src/index.js'
import { check, names } from './check.js'

function harbour(seed, epoch, keep) {
  const world = {
    seed, epoch, dayLength: 10, checkpoints: { key: 'pier', revision: '1', keep },
    initial: ({ pick }) => ({ light: pick('lamp', [0, 1]), arrivals: 0 }),
    signals: ({ drift }) => ({ tide: drift('tide', 7) }),
    plan({ after }) {
      for (const who of [0, seed]) after('cross', 8, who)
      after('bell', 10)
    },
    rules: {
      cross: {
        occurrenceKey: ({ data }) => data,
        cooldown: { every: 12, by: ({ data }) => data },
        duration: 2, end({ event, handoff }) { handoff('land', event.data) }
      },
      bell: { start({ state }) { state.light ^= 1 } },
      land: {
        duration: ({ read, pick }) => read('light') + pick('wait', [1, 2]),
        start({ state }) { state.arrivals++ }
      }
    }
  }
  const history = {
    seed, key: 'tide book', revision: '1', keep,
    initial: () => ({ tides: new Map() }),
    step({ tides }, day) {
      const entry = { day, high: day % 2 === 0 }
      tides.set(day, entry)
      return entry
    }
  }
  return { world, history }
}

function open(runtime, options) {
  return { runtime, world: runtime.createWorld(options.world), history: runtime.createHistory(options.history) }
}

// The reference keeps running on the published package. The traveller carries
// only public save data between engines, including deeds beyond a rewind.
function swap(model, traveller) {
  const runtime = traveller.runtime === pinned ? candidate : pinned
  const next = open(runtime, model.options)
  const point = JSON.parse(JSON.stringify(traveller.world.save()))
  assert.deepEqual(point, model.world.save())
  assert.equal(next.world.restore(point), true)
  const book = structuredClone(traveller.history.save())
  assert.deepEqual(book, model.history.save())
  assert.equal(next.history.restore(book), true)
  assert.equal(next.history.at(book.day), next.history.state.tides.get(book.day))
  Object.assign(traveller, next)
}

class Step {
  constructor(kind, tick = 0) { this.kind = kind; this.tick = tick }
  check() { return true }
  toString() { return this.kind + '(' + this.tick + ')' }
  run(m, live) {
    const { kind, tick } = this
    if (kind === 'swap') swap(m, live)
    if (kind === 'seek') m.time = m.options.world.epoch + tick
    if (kind === 'ring') {
      m.time = m.high + tick % 4
      assert.deepEqual(live.world.record('bell', tick, m.time), m.world.record('bell', tick, m.time))
    }
    if (kind === 'inspect') {
      const to = m.time + tick + 1
      assert.deepEqual(live.world.trace(m.time, to), m.world.trace(m.time, to))
      assert.deepEqual(live.world.events(m.time, to), m.world.events(m.time, to))
    }
    m.high = Math.max(m.high, m.time)
    const frame = m.world.at(m.time)
    assert.deepEqual(live.world.at(m.time), frame)
    assert.deepEqual(live.world.deeds, m.world.deeds)
    assert.deepEqual(live.history.at(frame.day), m.history.at(frame.day))
    assert.deepEqual(live.history.state, m.history.state)
    const query = { within: 21, where: event => event.data === 0 }
    assert.deepEqual(live.world.next('land', query), m.world.next('land', query))
  }
}

test('alpha.9 and the candidate exchange live worlds and histories across keyed handoffs and rewinds', () => {
  const step = fc.tuple(fc.constantFrom('swap', 'ring', 'seek', 'inspect'), fc.nat(35))
    .map(args => new Step(...args))
  const moves = fc.commands([step], { maxCommands: 12, size: 'medium', replayPath: process.env.FC_REPLAY_PATH })
  check(fc.property(names, fc.integer({ min: -50, max: 50 }), fc.integer({ min: 1, max: 3 }), moves,
    (name, epoch, keep, commands) => {
      const options = harbour('boat/' + name, epoch, keep)
      const model = { ...open(pinned, options), options, time: epoch, high: epoch }
      const real = open(candidate, options)
      const run = (kind, tick) => new Step(kind, tick).run(model, real)
      // Alpha.9 resumes a candidate save mid-crossing. The candidate then
      // resumes alpha.9's rewound save with a future player action pending.
      run('seek', 9)
      run('swap')
      run('ring', 1)
      run('seek', 9)
      run('swap')
      run('seek', 10)
      fc.modelRun(() => ({ model, real }), commands)
      run('swap')
      run('ring')
      run('inspect', 20)
    }))
})
