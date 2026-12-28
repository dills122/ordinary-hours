import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from '../src/index.js'
import { garden, epoch } from '../examples/worlds.js'

test('omitting seed makes a fresh world with a reusable seed', () => {
  const worlds = Array.from({ length: 128 }, () => garden())
  const seeds = worlds.map(w => w.seed)
  assert.equal(new Set(seeds).size, worlds.length)
  assert.ok(seeds.every(s => typeof s === 'string' && s.length))
  const time = epoch + 12 * engine.DAY
  for (const world of worlds.slice(0, 4)) {
    const fixed = garden(world.seed)
    assert.equal(fixed.seed, world.seed)
    assert.deepEqual(fixed.at(time), world.at(time))
    assert.deepEqual(fixed.events(epoch, time), world.events(epoch, time))
  }
})

test('an explicit seed is preserved verbatim and cannot be reassigned', () => {
  const world = garden('  🦋:Flint/1  ')
  assert.equal(world.seed, '  🦋:Flint/1  ')
  assert.throws(() => { world.seed = 'X' }, TypeError)
  for (const invalid of [null, '', 7, false, {}]) assert.throws(() => garden(invalid), /seed/)
})

test('the browser helper cannot silently share visitor state across server requests', async () => {
  await assert.rejects(engine.openSeed('test'), /browser/)
})

test('empty scene keys and invalid storage modes are rejected', async () => {
  for (const key of [null, '', ' ', false]) await assert.rejects(engine.openSeed(key), /key/)
  await assert.rejects(engine.openSeed('test', 'sesion'), /mode/)
})

test('fixed seeds still replay the original garden fixture', () => {
  const frame = garden('Flint').at(Date.UTC(2026, 0, 4, 22))
  assert.equal(frame.state.lastRain, 1767429370024)
  assert.equal(frame.state.blooms, 1)
  assert.deepEqual(frame.active.map(e => [e.type, e.start, e.end, e.data]), [
    ['bloom', 1767537370024, 1767834158437, null],
    ['moths', 1767560351197, 1767570715833, { count: 8 }]
  ])
})
