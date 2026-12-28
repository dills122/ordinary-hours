import test from 'node:test'
import assert from 'node:assert/strict'
import { releasePlan } from '../tools/release.mjs'

const name = 'ordinary-hours'
const alpha = '0.3.0-alpha.4'
const integrity = 'sha512-tested'
const pkg = (version = alpha) => ({ name, version, filename: name + '-' + version + '.tgz', integrity })
const registry = (tags = {}, versions = {}) => ({ name, versions, 'dist-tags': tags })
const notes = '# Releases\n\n## ' + alpha + ' · Ordinary Hours\n\nA new name.\n\n## 0.3.0-alpha.3\nOlder.'
const plan = metadata => releasePlan(pkg(), 'v' + alpha, notes, metadata)

test('a missing registry entry permits rehearsal but blocks a release tag', () => {
  const missing = event => releasePlan(pkg(), 'v' + alpha, notes, null, event)
  assert.equal(missing('workflow_dispatch').channel, 'next')
  assert.throws(() => missing('push'), /Register the first npm version/)
})

test('rehearsal works before registration and with only a next tag', () => {
  for (const metadata of [null, registry({ next: '0.3.0-alpha.3' })]) {
    const result = plan(metadata)
    assert.equal(result.channel, 'next')
    assert.equal(result.publish, true)
    assert.equal(result.filename, pkg().filename)
    assert.equal(result.notes, '## ' + alpha + ' · Ordinary Hours\n\nA new name.\n')
  }
})

test('only the expected project, filename, tag and exact changelog section can be released', () => {
  for (const fields of [{ name: 'living-timeline' }, { filename: '../other.tgz' }, { version: '0.3.0/path' }]) {
    assert.throws(() => releasePlan({ ...pkg(), ...fields }, 'v' + alpha, notes, null))
  }
  assert.throws(() => releasePlan(pkg(), 'v0.3.0', notes, null), /Tag/)
  for (const invalid of [notes.replace(alpha, alpha + '1'), '## ' + alpha + '\n\n## old\nold']) {
    assert.throws(() => releasePlan(pkg(), 'v' + alpha, invalid, null), /changelog/)
  }
  assert.throws(() => plan({ name: 'other', versions: {}, 'dist-tags': {} }))
  assert.throws(() => plan({ name }))
})

test('retry only skips an existing version when the archive integrity matches', () => {
  const existing = registry({ next: alpha }, { [alpha]: { dist: { integrity } } })
  assert.equal(plan(existing).publish, false)
  existing.versions[alpha].dist.integrity = 'sha512-other'
  assert.throws(() => plan(existing), /differs/)
})

test('stable releases use latest and cannot move it backwards', () => {
  const stable = current => releasePlan(pkg('0.10.0'), 'v0.10.0', '## 0.10.0\nReady.', registry(current))
  assert.equal(stable({ latest: '0.9.0' }).channel, 'latest')
  assert.equal(stable({ next: alpha }).channel, 'latest')
  assert.throws(() => stable({ latest: '0.11.0' }), /roll back/)
})
