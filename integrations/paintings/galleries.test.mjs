import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import * as runtime from 'ordinary-hours'
import { compare } from 'ordinary-hours/testing'
import { gallery } from './galleries.mjs'

// The same story and an empty event log can still produce different drawings.
// A tiny test host keeps the offline checks independent of gallery downloads.
async function fixture(t, shift, drift = 0) {
  const root = await mkdtemp(join(tmpdir(), 'hours-cast-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const write = (file, data) => writeFile(join(root, file), data)
  await mkdir(join(root, 'scenes', 'square'), { recursive: true })
  await mkdir(join(root, 'jam'))
  await write('package.json', '{"type":"module"}')
  await write('scenes/square/manifest.json', JSON.stringify({
    id: 'square', engine: 'fixture', epoch: '1970-01-01T00:00:00Z',
    speed: 1, seed: 'Bird', dayStart: 0, utcOffset: -5
  }))
  await write('jam/runtime.js', `
    export const version = 'fixture'
    export const localTime = (_, time) => ({ time })
    export const instant = (_, day, clock) => day * 86400000 + Date.parse('1970-01-01T' + clock + 'Z')
    export const worldTime = (_, now, offset) => now + (offset + 5) * 3600000 + ${drift}
  `)
  await write('jam/people.js', 'export const dice = () => () => 0')
  await write('scenes/square/world.js', `
    export default { days: { initial: () => ({}), step: (_, day) => ({ day }) } }
    export function cast({ today, yesterday }) {
      return [{ id: 'gull', x: today.day + ${shift}, y: yesterday?.day, edge: false, walk() {} }]
    }
  `)
  const adapter = await gallery({ repo: 'people-watching', scene: 'square', root, runtime, version: 'candidate' })
  return { ...runtime, ...adapter, version: 'fixture' }
}

test('cast probes follow rewinds and restores and detect movement even with no event starts', async t => {
  const original = await fixture(t, 0)
  const same = await fixture(t, 0)
  const report = compare(original, same, original)
  assert.deepEqual(report.empty, ['logs'])
  assert.equal(report.counts.restoredVisible, original.times.length)
  assert.equal(report.counts.restoredRecords, original.days.length)
  const shifted = await fixture(t, 1)
  assert.throws(() => compare(original, shifted, original), /visible time .*\[0\]\.x expected 0, observed 1/)
})

test('a one millisecond disagreement with the host clock is visible', async t => {
  await assert.rejects(fixture(t, 0, 1), /clock mismatch/)
})
