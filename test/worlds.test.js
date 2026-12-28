import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DAY, HOUR } from '../src/index.js'
import { garden, relay, epoch } from '../examples/worlds.js'

test('every flowering follows rainfall and changes the history after the petals are gone', () => {
  const world = garden('Flint')
  const end = epoch + 90 * DAY
  const log = world.events(epoch, end)
  const blooms = log.filter(e => e.type === 'bloom')
  assert.ok(blooms.length > 1)
  for (const bloom of blooms) {
    assert.ok(log.some(e => e.type === 'rain' && e.end + 30 * HOUR === bloom.start))
    assert.equal(world.at(bloom.start).signals.inBloom, true)
  }
  assert.equal(world.at(end).state.blooms, blooms.length)
  assert.ok(log.some(e => e.type === 'moths'))
  for (const e of log.filter(e => e.type === 'moths')) {
    assert.ok(blooms.some(b => b.start <= e.start && b.end > e.start))
  }
})

test('only finished transmissions contribute to the archive', () => {
  const world = relay('South')
  const events = world.events(epoch, epoch + 7 * DAY).filter(e => e.type === 'contact')
  assert.ok(events.length > 10)
  assert.equal(world.at(events[0].start).state.packets, 0)
  assert.equal(world.at(events[0].end).state.packets, events[0].data.packets)
  const total = events.reduce((n, e) => n + e.data.packets, 0)
  assert.equal(world.at(epoch + 7 * DAY).state.packets, total)
})

test('a full year of daily visits agrees with one late arrival for both worlds', () => {
  for (const make of [garden, relay]) {
    const world = make('Ink')
    for (let i = 0; i < 365; i++) world.at(epoch + i * DAY)
    const now = epoch + 365 * DAY + HOUR
    const snapshot = world.at(now)
    assert.deepEqual(snapshot, make('Ink').at(now))
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot)
  }
})
