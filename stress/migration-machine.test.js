import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

function depot({ seed, keep, revision }, checkpoint) {
  return createWorld({
    seed, epoch: 0, checkpoint, checkpoints: { key: 'depot', revision: String(revision), keep },
    initial: { aboard: 0, arrivals: 0, stamps: 0, upgrades: 0 },
    rules: {
      ride: {
        duration: () => revision + 2,
        start({ event, state, after }) {
          state.aboard++
          const { passenger, wait, override } = event.data
          after('stamp', wait, passenger, override ?? undefined)
        },
        end({ event, state, handoff }) {
          state.aboard--
          handoff('arrival', event.data.passenger)
        }
      },
      stamp: { duration: () => revision, start({ state }) { state.stamps++ } },
      arrival: { start({ state }) { state.arrivals++ } }
    }
  })
}

// The ledger remembers which timetable was in effect at each start. Revisions
// can change a future ride or stamp, never the finish of one already underway.
function ledger(m) {
  return m.tickets.map(({ time, data, ride, stamp }) => ({
    passenger: data.passenger, start: time, end: time + (ride ?? m.revision) + 2,
    stamp: time + data.wait, length: data.override ?? stamp ?? m.revision
  }))
}

function observe(m, w) {
  const { time } = m
  const trips = ledger(m)
  const frame = w.at(time)
  assert.deepEqual(frame.state, {
    aboard: trips.filter(t => t.start <= time && time < t.end).length,
    arrivals: trips.filter(t => t.end <= time).length,
    stamps: trips.filter(t => t.stamp <= time).length, upgrades: m.revision - 1
  })
  const active = []
  for (const t of trips) {
    if (t.start <= time && time < t.end) active.push(['ride', t.passenger, t.start, t.end])
    if (t.stamp <= time && time < t.stamp + t.length) active.push(['stamp', t.passenger, t.stamp, t.stamp + t.length])
  }
  const byTicket = (a, b) => a[1] - b[1] || a[0].localeCompare(b[0])
  assert.deepEqual(frame.active.map(e => [e.type, e.type === 'ride' ? e.data.passenger : e.data, e.start, e.end])
    .sort(byTicket), active.sort(byTicket))
  assert.deepEqual(w.deeds, m.tickets.slice(m.folded).map(({ time, data }) => ({
    type: 'ride', id: 'deed/' + data.passenger, time, data
  })))
  const next = trips.filter(t => t.end > time && t.end <= time + 9).sort((a, b) => a.end - b.end)[0]
  const forecast = w.next('arrival', { within: 9 })
  assert.deepEqual(forecast && [forecast.start, forecast.data], next ? [next.end, next.passenger] : null)
}

class Step {
  constructor(kind, n, override) { Object.assign(this, { kind, n, override }) }
  check() { return true }
  toString() { return this.kind + '(' + this.n + ', ' + this.override + ')' }
  run(m, real) {
    const w = real.world
    const { kind, n, override } = this
    if (kind === 'book') {
      const time = m.high + n % 4
      const data = { passenger: m.tickets.length + 1, wait: 1 + n % 6, override }
      assert.equal(w.record('ride', data, time).id, 'deed/' + data.passenger)
      m.tickets.push({ time, data })
      m.time = time
    } else if (kind === 'upgrade') {
      const before = structuredClone(w.save())
      const from = String(m.revision++)
      real.world = depot(m)
      const migrate = migrateState => real.world.migrate(before, { from, migrateState })
      assert.throws(() => migrate(state => { state.aboard++; return { bad: NaN } }), /JSON tree/)
      migrate(state => ({ ...state, upgrades: state.upgrades + 1 }))
      assert.deepEqual(w.save(), before)
      m.floor = m.time
      m.folded = m.tickets.filter(t => t.time <= m.time).length
      for (const ticket of m.tickets) {
        if (ticket.time <= m.time) ticket.ride ??= m.revision - 1
        if (ticket.time + ticket.data.wait <= m.time) ticket.stamp ??= m.revision - 1
      }
    } else if (kind === 'reload') {
      real.world = depot(m, JSON.parse(JSON.stringify(w.save())))
    } else if (kind === 'seek') {
      m.time = m.floor + n
      w.at(m.time)
      w.save()
    } else m.time = m.floor
    m.high = Math.max(m.high, m.time)
    observe(m, real.world)
    if (m.revision > 1) assert.throws(() => real.world.at(m.floor - 1), /boundary/)
  }
}

test('repeated migrations fold only applied deeds and keep active durations across eviction', () => {
  const step = fc.tuple(fc.constantFrom('book', 'book', 'upgrade', 'reload', 'seek', 'rewind'),
    fc.nat(14), fc.constantFrom(null, 0, 1, 5)).map(args => new Step(...args))
  const sequence = fc.commands([step], {
    maxCommands: 16, size: 'medium', replayPath: process.env.FC_REPLAY_PATH
  })
  check(fc.property(names, fc.integer({ min: 1, max: 3 }), sequence, (seed, keep, commands) => {
    const model = { seed, keep, high: 0, floor: 0, time: 0, revision: 1, folded: 0, tickets: [] }
    const real = { world: depot(model) }
    const run = (kind, n = 0, override = null) => new Step(kind, n, override).run(model, real)
    // Always cross a boundary with a passenger aboard, a pending stamp and a future deed.
    run('book', 4)
    run('book', 3, 0)
    run('seek', 1)
    run('upgrade')
    fc.modelRun(() => ({ model, real }), commands)
    run('upgrade')
    run('book')
    for (let i = 1; i <= keep; i++) run('seek', i + 1)
    run('reload')
    run('rewind')
    run('seek', model.high - model.floor + model.revision + 10)
  }))
})
