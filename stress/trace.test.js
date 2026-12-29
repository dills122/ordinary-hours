import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import * as alpha7 from 'ordinary-hours-alpha7'
import { createWorld } from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { farwell } from '../tools/compare-farwell.mjs'
import { check, names } from './check.js'

test('inspecting every Farwell read leaves the published timeline, saves and logs intact', () => {
  const traced = { version: 'traced', createWorld(options) {
    const world = createWorld(options)
    return { ...world, at(time) {
      const frame = world.at(time)
      const before = world.save()
      world.trace(time, time + options.dayLength)
      assert.deepEqual(world.save(), before)
      return frame
    } }
  } }
  const { world, times } = farwell()
  const report = compare({ ...alpha7, version: 'alpha.7' }, traced, { world, times })
  assert.deepEqual(report.passed, ['frames', 'world restore', 'logs'])
})

test('partitioned traces match alpha.7 starts and active events across rewinds and saves', () => {
  const config = fc.record({
    seed: names, chance: fc.nat(10), cooldown: fc.nat(15), duration: fc.nat(18),
    times: fc.tuple(fc.nat(40), fc.nat(40), fc.nat(40)), now: fc.nat(40)
  })
  check(fc.property(config, ({ seed, chance, cooldown, duration, times, now }) => {
    const options = {
      seed, epoch: 0, dayLength: 7, checkpoints: { key: 'mail', revision: '1' },
      initial: { deliveries: 0 },
      plan({ after }) { for (const t of [0, 2, 2, 6]) after('mail', t) },
      rules: { mail: {
        chance: chance / 10, cooldown, duration,
        when: ({ random }) => random('open') < .75,
        start({ state, after }) { state.deliveries++; after('note', 1) }
      }, note: {} }
    }
    const prior = alpha7.createWorld(options), world = createWorld(options)
    for (const w of [prior, world]) w.record('mail', null, now)
    const [a, b, c] = [...times].sort((x, y) => x - y)
    const whole = world.trace(a, c)
    assert.equal(whole.truncated, false)
    assert.deepEqual(whole.entries, [...world.trace(a, b).entries, ...world.trace(b, c).entries])
    assert.deepEqual(world.save(), prior.save())
    assert.deepEqual(world.deeds, prior.deeds)
    assert.deepEqual(whole.active, prior.at(a).active)
    assert.deepEqual(whole.entries.filter(e => e.outcome === 'accepted').map(e => e.id),
      prior.events(a, c).map(e => e.id))
    assert.deepEqual(world.at(50), prior.at(50))
    assert.deepEqual(world.save(), prior.save())
  }))
})
