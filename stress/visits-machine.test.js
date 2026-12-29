import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const DAY = 6, END = 4 * DAY

function cafe({ seed, seats, duration, every, later, guest }) {
  return createWorld({
    seed, epoch: 0, dayLength: DAY, checkpoints: { key: 'visits', revision: '1', keep: 2 },
    initial: { seated: 0, served: 0 },
    plan({ after }) {
      for (const who of [0, '0']) after('visit', 0, { who, ticket: who })
      for (const who of [0, guest]) after('visit', later, { who })
    },
    rules: {
      bell: { at: 0, cooldown: 2 * DAY },
      rain: { at: 0, chance: 0 },
      visit: {
        duration, occurrenceKey: ({ data }) => data.ticket,
        cooldown: { every, by: ({ data }) => data.who },
        when: ({ read }) => read('seated') < seats,
        start({ state }) {
          state.seated++
          state.served++
        },
        end({ state }) { state.seated-- }
      }
    }
  })
}

// Recount accepted visits from scratch after each new deed. No engine queue,
// cooldown table or finish callbacks. Deeds follow all scheduled ties.
function reference({ duration, every, seats, later, guest }, deeds) {
  const entries = [], events = [], visits = []
  for (let time = 0; time < END; time++) {
    function visit(id, data) {
      const waiting = visits.some(v => v.data.who === data.who && time - v.start < every)
      const full = visits.filter(v => v.end > time).length >= seats
      const outcome = waiting ? 'keyedCooldown' : full ? 'when' : 'accepted'
      entries.push({ id, type: 'visit', time, outcome })
      if (outcome !== 'accepted') return
      const event = { id, type: 'visit', data, start: time, end: time + duration }
      events.push(event)
      visits.push(event)
    }
    if (time % DAY === 0) {
      const id = time + '/0/bell', ring = time % (2 * DAY) === 0
      entries.push({ id, type: 'bell', time, outcome: ring ? 'accepted' : 'cooldown' })
      if (ring) events.push({ id, type: 'bell', start: time, end: time, data: null })
      entries.push({ id: time + '/0/rain', type: 'rain', time, outcome: 'chance' })
      for (const who of [0, '0']) visit('key/' + JSON.stringify([time, 'visit', who]), { who, ticket: who })
    }
    if (time % DAY === later) {
      visit(time + '/0/visit', { who: 0 })
      visit(time + '/1/visit', { who: guest })
    }
    for (const deed of deeds) if (deed.time === time) visit(deed.id, deed.data)
  }
  const active = t => visits.filter(v => v.start <= t && t < v.end)
    .map(v => ({ ...v, progress: (t - v.start) / duration }))
  return { entries, events, visits, active }
}

function observe({ time, expected }, world) {
  const frame = world.at(time)
  const active = expected.active(time)
  assert.deepEqual(frame.active, active)
  assert.deepEqual(frame.state, { seated: active.length, served: expected.visits.filter(v => v.start <= time).length })
}

function trace(world, expected, from, to, limit) {
  const entries = expected.entries.filter(e => from <= e.time && e.time < to)
  const saved = world.save()
  assert.deepEqual(world.trace(from, to, { limit }), {
    active: expected.active(from), entries: entries.slice(0, limit), truncated: entries.length > limit
  })
  assert.deepEqual(world.save(), saved)
}

class Step {
  constructor(kind, t, n) { Object.assign(this, { kind, t, n }) }
  check() { return true }
  toString() { return this.kind + '(' + this.t + ', ' + this.n + ')' }
  run(m, r) {
    const { kind, t, n } = this
    const from = Math.min(t, m.time), to = Math.max(t, m.time) + 1
    const { world } = r
    if (kind === 'input' || kind === 'tie') {
      const time = kind === 'tie' ? m.furthest : Math.max(m.furthest, t)
      const data = { who: [0, '0', m.config.guest][n % 3] }
      const deed = { id: 'deed/' + (m.deeds.length + 1), type: 'visit', time, data }
      assert.deepEqual(world.record('visit', data, time), deed)
      m.deeds.push(deed)
      m.expected = reference(m.config, m.deeds)
      m.time = time
    } else if (kind === 'read') m.time = t
    else if (kind === 'rewind') m.time = Math.max(0, m.time - t)
    else if (kind === 'restore') {
      const point = JSON.parse(JSON.stringify(world.save()))
      r.world = cafe(m.config)
      assert.equal(r.world.restore(point), true)
      assert.deepEqual(r.world.deeds, m.deeds)
      m.time = Math.min(END - 1, m.time + n)
    } else if (kind === 'forecast') {
      const within = Math.min(n, END - 1 - m.time)
      const next = m.expected.visits.find(v => m.time < v.start && v.start <= m.time + within)
      assert.deepEqual(world.next('visit', { within }), next ?? null)
    } else if (kind === 'log') {
      assert.deepEqual(world.events(from, to), m.expected.events.filter(e => from <= e.start && e.start < to))
    } else trace(world, m.expected, from, to, n + 1)
    m.furthest = Math.max(m.furthest, m.time)
    observe(m, r.world)
  }
}

test('keyed visits, tied deeds and decision traces match an independent seat ledger', () => {
  const config = fc.record({
    seed: names, guest: names, seats: fc.integer({ min: 1, max: 4 }), later: fc.nat(DAY - 1),
    duration: fc.integer({ min: 1, max: 9 }), every: fc.integer({ min: 1, max: 10 })
  })
  const command = fc.tuple(fc.constantFrom('input', 'tie', 'read', 'rewind', 'restore', 'forecast', 'log', 'trace'),
    fc.nat(END - 1), fc.nat(10)).map(args => new Step(...args))
  const sequence = fc.commands([command], {
    maxCommands: 20, size: 'medium', replayPath: process.env.FC_REPLAY_PATH
  })
  check(fc.property(config, sequence, (config, commands) => {
    const model = { config, time: 0, furthest: 0, deeds: [], expected: reference(config, []) }
    const real = { world: cafe(config) }
    observe(model, real.world)
    fc.modelRun(() => ({ model, real }), commands)
    trace(real.world, model.expected, 0, END, 64)
    assert.deepEqual(real.world.events(0, END), model.expected.events)
  }))
})
