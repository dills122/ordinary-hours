import assert from 'node:assert/strict'
import test from 'node:test'
import { DAY } from '../src/index.js'
import { garden, relay, epoch } from '../examples/worlds.js'

for (const make of [garden, relay]) {
  test(make.name + ' agrees after 3,650 days, 50,000 frame reads, a rewind and reload', () => {
    const world = make('Long view')
    for (let i = 0; i < 3650; i++) {
      const t = epoch + i * DAY
      const frame = world.at(t)
      for (const event of frame.active) {
        assert.ok(event.start <= t && t < event.end)
        assert.ok(event.progress >= 0 && event.progress < 1)
      }
    }
    const last = epoch + 3650 * DAY
    const cold = make(world.seed)
    assert.deepEqual(world.at(last), cold.at(last))
    for (let i = 1; i <= 50_000; i++) {
      const t = last + i * 17
      const frame = world.at(t)
      if (i % 5000 === 0) assert.deepEqual(frame, cold.at(t))
    }
    const rewind = epoch + 15 * DAY
    assert.deepEqual(world.at(rewind), make(world.seed).at(rewind))
    assert.deepEqual(world.at(last + 850_000), cold.at(last + 850_000))
  })
}
