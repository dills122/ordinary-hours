import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check } from './check.js'

const DAY = 8, HORIZON = 48
function port({ duration, cooldown, capacity, slots }) {
  return createWorld({
    seed: 'Port', epoch: 0, dayLength: DAY,
    initial: { docked: 0, departures: 0, letters: 0 },
    plan({ day, after }) {
      slots.forEach((slot, i) => after('boat', slot, day * 10 + i))
    },
    rules: {
      boat: {
        duration, cooldown,
        when: ({ active }) => active.length < capacity,
        start({ state }) { state.docked++ },
        end({ state, after, event }) {
          state.docked--
          state.departures++
          after('mail', 2, event.data)
        }
      },
      mail: { start({ state }) { state.letters++ } }
    }
  })
}

// A deliberately slow oracle. Count every tick and derive facts from a list
// of accepted arrivals. No engine queries, pending queue or callback system.
function reference({ duration, cooldown, capacity, slots }) {
  const boats = [], frames = []
  for (let t = 0; t < HORIZON; t++) {
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] !== t % DAY) continue
      if (boats.some(b => t - b.start < cooldown)) continue
      if (boats.filter(b => b.end > t).length >= capacity) continue
      boats.push({ type: 'boat', start: t, end: t + duration, data: Math.floor(t / DAY) * 10 + i })
    }
    const docked = boats.filter(b => b.end > t)
    frames.push({
      state: {
        docked: docked.length,
        departures: boats.length - docked.length,
        letters: boats.filter(b => b.end + 2 <= t).length
      },
      active: docked.map(b => ({ ...b, progress: (t - b.start) / duration }))
    })
  }
  const log = boats.flatMap(b => [b, { type: 'mail', start: b.end + 2, end: b.end + 2, data: b.data }])
  return { frames, log, time: 0 }
}

const withoutId = ({ id, ...event }) => event
const order = (a, b) => a.start - b.start || a.type.localeCompare(b.type)
function observe(model, real) {
  const frame = real.world.at(model.time)
  const expected = model.frames[model.time]
  assert.equal(frame.time, model.time)
  assert.equal(frame.day, Math.floor(model.time / DAY))
  assert.deepEqual(frame.state, expected.state)
  assert.deepEqual(frame.active.map(withoutId), expected.active)
}

class Command {
  constructor(kind, time) { this.kind = kind; this.time = time }
  check() { return true }
  toString() { return this.kind + '(' + this.time + ')' }
  run(model, real) {
    switch (this.kind) {
      case 'jump': model.time = this.time; break
      case 'next': model.time = Math.min(HORIZON - 1, model.time + 1); break
      case 'rewind': model.time = Math.max(0, model.time - this.time); break
      case 'reload': real.world = port(real.config); break
      case 'edit': {
        const frame = real.world.at(model.time)
        frame.state.docked = -1
        frame.active.splice(0)
        break
      }
      case 'history': {
        const from = Math.min(model.time, this.time)
        const to = Math.max(model.time, this.time) + 1
        const expected = model.log.filter(e => e.start >= from && e.start < to)
        const actual = real.world.events(from, to).map(withoutId)
        assert.deepEqual(actual.sort(order), expected.sort(order))
        break
      }
      case 'badClock': assert.throws(() => real.world.at(-1), RangeError); break
    }
    observe(model, real)
  }
}

test('model-based playback matches an independent tick-by-tick port through arbitrary commands', () => {
  const config = fc.record({
    duration: fc.integer({ min: 1, max: 20 }), cooldown: fc.nat(10), capacity: fc.integer({ min: 1, max: 4 }),
    slots: fc.array(fc.nat(DAY - 1), { minLength: 1, maxLength: 5 })
  })
  const action = fc.tuple(fc.constantFrom('jump', 'next', 'rewind', 'reload', 'edit', 'history', 'badClock'),
    fc.nat(HORIZON - 1)).map(([kind, time]) => new Command(kind, time))
  check(fc.property(config, fc.array(action, { minLength: 12, maxLength: 32 }), (config, commands) => {
    const model = reference(config), real = { config, world: port(config) }
    fc.modelRun(() => ({ model, real }), commands)
    new Command('jump', HORIZON - 1).run(model, real)
    new Command('history', 0).run(model, real)
  }))
})
