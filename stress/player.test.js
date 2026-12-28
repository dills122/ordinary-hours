import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as previous } from 'ordinary-hours-alpha5'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const copy = value => JSON.parse(JSON.stringify(value))
const checkpoints = { key: 'courier', revision: '1', keep: 2 }
const options = {
  epoch: 0, dayLength: 20, checkpoints,
  initial: { sent: 0, received: [] },
  rules: {
    send: { start({ state, event, after, cancel }) {
      state.sent++
      cancel('deliver')
      after('deliver', event.data.wait, event.data.id)
    } },
    deliver: { start({ state, event }) { state.received.push([event.start, event.data]) } }
  }
}

// A separate, single-slot mailbox models the accepted deliveries. Rewinding,
// peeking, reloading or appending simultaneous inputs must agree with it.
test('player input machine matches a mailbox through saves, rewinds and forecasts', () => {
  const command = fc.record({
    kind: fc.constantFrom('send', 'send', 'reload', 'jump', 'forecast', 'resume', 'same'),
    dt: fc.integer({ min: 0, max: 12 }), wait: fc.integer({ min: 1, max: 9 })
  })
  check(fc.property(names, fc.array(command, { minLength: 8, maxLength: 64 }), (seed, commands) => {
    const config = { ...options, seed }
    let w = createWorld(config), now = 0, pending
    const expected = { sent: 0, received: [] }
    w.at(0)
    let saved = w.save()
    for (const { kind, dt, wait } of commands) {
      if (kind !== 'same') now += dt
      if (pending && pending[0] <= now) {
        expected.received.push(pending)
        pending = null
      }
      if (kind === 'send' || kind === 'same') {
        const id = ++expected.sent
        pending = [now + wait, id]
        const deed = w.record('send', { id, wait }, now)
        assert.equal(deed.id, 'deed/' + id)
      } else if (kind === 'jump') {
        const past = Math.max(0, now - 20)
        assert.deepEqual(w.at(past), createWorld({ ...config, deeds: w.deeds }).at(past))
      } else if (kind === 'reload') {
        saved = copy(w.save())
        w = createWorld({ ...config, checkpoint: saved })
      } else if (kind === 'resume') {
        w = createWorld({ ...config, deeds: copy(w.deeds), checkpoint: saved })
      }
      assert.deepEqual(w.at(now).state, expected)
      if (kind === 'forecast') {
        const point = w.save()
        const next = w.next('deliver', { within: 10 })
        assert.deepEqual(next ? [next.start, next.data] : null, pending ?? null)
        assert.deepEqual(w.save(), point)
      }
    }
    assert.deepEqual(w.events(0, now + 1).filter(e => e.type === 'deliver')
      .map(e => [e.start, e.data]), expected.received)
    assert.deepEqual(createWorld({ ...config, deeds: w.deeds }).at(now).state, expected)
  }))
})

test('published alpha.5 round trips byte-for-byte and migrates in-flight work', () => {
  check(fc.property(names, fc.integer({ min: 0, max: 800 }), fc.integer({ min: 1, max: 80 }),
    (seed, time, delay) => {
      const config = { seed, epoch: -10, dayLength: 30, checkpoints, initial: { n: 0 },
        rules: {
          sail: { at: [0, 28], duration: [2, 52], chance: .9, cooldown: 23,
            start({ after, state }) { after('land', delay, ++state.n) },
            end({ state }) { state.n += 2 } },
          land: { duration: 10, start({ state }) { state.n++ } }
        } }
      const old = previous(config), current = createWorld(config)
      assert.deepEqual(current.at(time), old.at(time))
      const point = copy(old.save())
      assert.deepEqual(current.save(), point)
      const back = previous(config)
      assert.ok(back.restore(current.save()))
      const upgraded = { ...config, checkpoints: { ...checkpoints, revision: '2' } }
      const game = createWorld(upgraded)
      const base = game.migrate(point, { from: '1', migrateState: ({ n }) => ({ n }) })
      const later = time + 120
      const expected = old.at(later)
      assert.deepEqual(back.at(later), expected)
      assert.deepEqual(game.at(later), expected)
      assert.deepEqual(createWorld({ ...upgraded, checkpoint: copy(base) }).at(later), expected)
      assert.deepEqual(game.events(time + 1, later), old.events(time + 1, later))
      assert.throws(() => game.at(time - 1), /boundary/)
    }))
})
