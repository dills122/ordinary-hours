import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorld } from 'ordinary-hours'
import { paintings } from './sources.mjs'
import { probe } from './run.mjs'

test('the full pass has 29 unique fixtures across six pinned host revisions', () => {
  assert.equal(new Set(paintings.map(p => p.id)).size, 29)
  assert.equal(new Set(paintings.map(p => p.revision)).size, 6)
  for (const p of paintings) assert.match(p.revision, /^[0-9a-f]{40}$/)
})

function host(version) {
  return { version, world: { seed: 'Bird', epoch: 0 }, times: [1, 0], createWorld, visible: () => ['gull'] }
}

test('setup, playback and missing output failures stay distinct from empty logs', async () => {
  const versions = ['alpha', 'candidate']
  const run = make => probe(async version => make(version), versions)
  const same = await run(host)
  assert.equal(same.status, 'matched')
  assert.deepEqual(same.empty, ['logs'])
  assert.deepEqual(same.unsupported, ['world restore'])
  assert.equal((await run(() => { throw new Error('Host missing') })).status, 'shared-failure')
  assert.equal((await run(version => ({ ...host(version), visible() { throw new Error('No cast') } }))).status,
    'shared-failure')
  assert.equal((await run(version => ({ ...host(version), visible: () => [] }))).status, 'no-visible-output')
  const fail = version => {
    if (version === 'candidate') throw new Error('Missing scene')
    return host(version)
  }
  assert.equal((await run(fail)).status, 'regression')
  assert.equal((await probe(fail, versions.toReversed())).status, 'baseline-only')
  const mismatch = await run(version => ({ ...host(version), visible: () => [version] }))
  assert.equal(mismatch.status, 'difference')
  assert.match(mismatch.error, /visible time 1/)
})
