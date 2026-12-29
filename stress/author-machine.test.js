import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { createWorld, DAY, HOUR, MINUTE } from 'ordinary-hours'
import { check, names } from './check.js'

const epochs = fc.oneof(fc.integer({ max: -1 }), fc.integer({ min: 1 }), fc.constant(1_800_000_000_123))

test('the ferry scene distinguishes a visible crossing from a departure even across midnight', () => {
  const route = fc.record({
    epoch: epochs, day: fc.nat(14), hour: fc.integer({ min: 1, max: 23 }),
    minutes: fc.integer({ min: 1, max: 720 })
  })
  check(fc.property(route, ({ epoch, day, hour, minutes }) => {
    const harbour = createWorld({
      seed: 'Pier', epoch,
      initial: ({ pick }) => ({ hull: pick('paint', ['blue', 'green', 'red']) }),
      rules: { ferry: { at: hour * HOUR, duration: minutes * MINUTE } },
      signals: ({ dayProgress }) => ({ daylight: dayProgress >= 0.25 && dayProgress < 0.75 })
    })
    // Work in elapsed milliseconds independently of the library's unit constants.
    const start = epoch + day * 86_400_000 + hour * 3_600_000
    const end = start + minutes * 60_000
    for (const time of [(start + end) / 2, end, start - 1, start, end - 1]) {
      const { state, signals, active } = harbour.at(time)
      const h = Math.floor((time - epoch) / 3_600_000) % 24
      assert.equal(state.hull, 'blue')
      assert.equal(signals.daylight, h >= 6 && h < 18)
      const progress = (time - start) / (end - start)
      assert.deepEqual(active.map(e => e.progress), time >= start && time < end ? [progress] : [])
      assert.deepEqual(harbour.events(time, time + 1).map(e => e.start), time === start ? [start] : [])
      const next = time < start ? start : start + 86_400_000
      assert.equal(harbour.next('ferry', { within: next - time - 1 }), null)
      assert.equal(harbour.next('ferry', { within: next - time }).start, next)
    }
  }))
})

function open(epoch) {
  return createWorld({
    seed: 'Pier', epoch, checkpoints: { key: 'pier', revision: '1', keep: 2 },
    initial: { ticket: null },
    rules: {
      book: {
        when: ({ state }) => state.ticket === null,
        start({ state, event }) { state.ticket = event.data }
      },
      ferry: {
        at: 11 * HOUR, duration: 2 * HOUR,
        when: ({ data }) => data !== null,
        data: ({ state }) => state.ticket,
        start({ state }) { state.ticket = null }
      }
    }
  })
}

// Model each sailing as a one-seat reservation. The first booking wins.
// A booking exactly at departure time is for tomorrow's ferry.
function departure(epoch, time) {
  const first = epoch + 11 * HOUR
  return first + (Math.floor((time - first) / DAY) + 1) * DAY
}

function frame({ epoch, now, seats }, world) {
  const next = departure(epoch, now)
  const held = seats.get(next)
  const boarded = seats.get(next - DAY)
  const { state, active } = world.at(now)
  assert.equal(state.ticket, held && held.time <= now ? held.data : null)
  const sailing = boarded && now < next - DAY + 2 * HOUR
  assert.deepEqual(active.map(e => e.data), sailing ? [boarded.data] : [])
  assert.equal(world.next('ferry', { within: DAY })?.data, held?.data)
}

function diagnose({ epoch, latest, bookings, seats }, world) {
  const before = world.save()
  const to = latest + 2 * DAY
  const expected = []
  for (let t = epoch + 11 * HOUR; t < to; t += DAY) {
    expected.push([t, 'ferry', seats.has(t) ? 'accepted' : 'when'])
  }
  for (const booking of bookings) {
    const won = seats.get(departure(epoch, booking.time)) === booking
    expected.push([booking.time, 'book', won ? 'accepted' : 'when'])
  }
  expected.sort((a, b) => a[0] - b[0])
  const { entries } = world.trace(epoch, to)
  assert.deepEqual(entries.map(e => [e.time, e.type, e.outcome]), expected)
  assert.deepEqual(world.events(epoch, to).map(e => e.id),
    entries.filter(e => e.outcome === 'accepted').map(e => e.id))
  assert.deepEqual(world.deeds.map(({ time, data }) => ({ time, data })), bookings)
  assert.deepEqual(world.save(), before)
}

class Visit {
  constructor(kind, value) { Object.assign(this, { kind, value }) }
  check() { return true }
  toString() { return this.kind + '(' + JSON.stringify(this.value) + ')' }
  run(model, real) {
    const { epoch, latest, seats, bookings } = model
    if (this.kind === 'book') {
      const booking = { time: latest, data: this.value }
      const start = departure(epoch, latest)
      bookings.push(booking)
      if (!seats.has(start)) seats.set(start, booking)
      real.world.record('book', booking.data, latest)
      model.now = latest
    } else if (this.kind === 'sail') {
      model.now = model.latest = departure(epoch, latest) + this.value
    } else if (this.kind === 'rewind') {
      real.world.at(latest)
      model.now = Math.max(epoch, latest - this.value)
    } else if (this.kind === 'reload') {
      // The host stores the input cutoff separately from a rewound checkpoint.
      const visit = JSON.parse(JSON.stringify({ point: real.world.save(), furthest: latest }))
      real.world = open(epoch)
      assert.deepEqual(real.world.inspectCheckpoint(visit.point), { ok: true })
      assert.equal(real.world.restore(visit.point), true)
      real.world.at(visit.furthest)
    } else {
      diagnose(model, real.world)
    }
    frame(model, real.world)
    if ((this.kind === 'rewind' || this.kind === 'reload') && model.now < latest) {
      const before = real.world.deeds
      assert.throws(() => real.world.record('book', 'preview', model.now), RangeError)
      assert.deepEqual(real.world.deeds, before)
    }
  }
}

test('bookings, rejections and passengers survive scrubbing and reloading the ferry', () => {
  const visits = fc.commands([
    names.map(name => new Visit('book', name)),
    fc.constantFrom(0, 1, HOUR, 2 * HOUR).map(dt => new Visit('sail', dt)),
    fc.nat(2 * DAY).map(dt => new Visit('rewind', dt)),
    fc.constant(new Visit('reload')), fc.constant(new Visit('diagnose'))
  ], { maxCommands: 16, replayPath: process.env.FC_REPLAY_PATH })
  check(fc.property(epochs, names, visits, (epoch, passenger, steps) => {
    const model = { epoch, now: epoch, latest: epoch, bookings: [], seats: new Map() }
    const real = { world: open(epoch) }
    // Always cross a tied departure with one rejected attempt in the journal.
    for (const visit of [new Visit('book', passenger), new Visit('book', 'Bea'),
      new Visit('sail', 0), new Visit('rewind', 1), new Visit('reload'), new Visit('book', 'Cal')]) visit.run(model, real)
    fc.modelRun(() => ({ model, real }), steps)
    new Visit('rewind', model.latest - epoch).run(model, real)
    new Visit('reload').run(model, real)
    diagnose(model, real.world)
    new Visit('sail', HOUR).run(model, real)
  }))
})
