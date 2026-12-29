import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { releasePlan } from '../tools/release.mjs'
import { check } from './check.js'

const name = 'ordinary-hours'
function attempt(registry, version, event, integrity = 'sha512-' + version) {
  const archive = { name, version, filename: name + '-' + version + '.tgz', integrity }
  return releasePlan(archive, 'v' + version, '## ' + version + '\nReady.', registry, event)
}

// Encode three base-1000 digits so the oracle compares ordinary integers.
function version(n) {
  return [Math.floor(n / 1e6), Math.floor(n / 1000) % 1000, n % 1000].join('.')
}

test('only a newer stable version or the final version of a prerelease can advance latest', () => {
  const rank = fc.nat(999999999)
  check(fc.property(rank, rank, fc.boolean(), (before, other, prerelease) => {
    const latest = version(before) + (prerelease ? '-rc.1' : '')
    const registry = { name, versions: {}, 'dist-tags': { latest } }
    for (const after of [before, other]) {
      const run = () => attempt(registry, version(after), 'push')
      if (after > before || (after === before && prerelease)) {
        assert.equal(run().channel, 'latest')
      } else assert.throws(run, /roll back/)
    }
  }))
})

const original = { latest: '0.3.0-alpha.4', next: '0.3.0-alpha.9' }
// A hand-ordered list keeps the state machine independent of the version parser.
const order = ['0.2.9', original.latest, '0.3.0', '0.3.1', '0.10.0', '1.0.0', '1.0.1']
const previews = [original.latest, original.next, '0.3.0-beta.1', '1.0.0-rc.1', '1.0.0-rc.2']
const candidates = [...order, ...previews.slice(1)]
const published = v => ({ dist: { integrity: 'sha512-' + v } })

class Attempt {
  constructor(kind, index) { Object.assign(this, { kind, index }) }
  check() { return true }
  toString() { return this.kind + '(' + this.index + ')' }
  run(model, registry) {
    const retry = this.kind === 'retry' || this.kind === 'conflict'
    const v = retry ? model.seen[this.index % model.seen.length] : candidates[this.index]
    const event = this.kind === 'rehearse' ? 'workflow_dispatch' : 'push'
    const run = () => attempt(registry, v, event, this.kind === 'conflict' ? 'changed' : undefined)
    const channel = previews.includes(v) ? 'next' : 'latest'
    const known = model.seen.includes(v)
    if (this.kind === 'malformed') {
      // A refused candidate or a malformed registry response must leave
      // subsequent attempts working from the same published versions.
      const invalid = ['0' + v, v + '..rc', v + '.01', 'v' + v, '9007199254740992.0.0'][this.index % 5]
      assert.throws(() => attempt(registry, invalid, event), /Invalid release version/)
      const broken = { ...registry, 'dist-tags': { ...registry['dist-tags'], latest: invalid } }
      assert.throws(() => attempt(broken, '2.0.0', event), /Invalid release version/)
    } else if (this.kind === 'conflict') assert.throws(run, /differs/)
    else if (!known && channel === 'latest' && order.indexOf(v) <= order.indexOf(model.tags.latest)) {
      assert.throws(run, /roll back/)
    } else {
      const plan = run()
      assert.equal(plan.channel, channel)
      assert.equal(plan.publish, !known)
      // Only the external publisher changes the registry. Rehearsals, refusals
      // and exact retries leave both channels where they were.
      if (event === 'push' && plan.publish) {
        registry.versions[v] = published(v)
        registry['dist-tags'][plan.channel] = v
        model.seen.push(v)
        model.tags[channel] = v
      }
    }
    assert.deepEqual(registry['dist-tags'], model.tags)
    assert.deepEqual(Object.keys(registry.versions), model.seen)
  }
}

test('rehearsals, publications and retries keep stable and preview releases independent', () => {
  const action = fc.tuple(fc.constantFrom('publish', 'rehearse', 'retry', 'conflict', 'malformed'),
    fc.nat(candidates.length - 1)).map(args => new Attempt(...args))
  check(fc.property(fc.array(action, { minLength: 5, maxLength: 30 }), commands => {
    const model = { seen: Object.values(original), tags: { ...original } }
    const registry = {
      name, 'dist-tags': { ...original },
      versions: Object.fromEntries(model.seen.map(v => [v, published(v)]))
    }
    fc.modelRun(() => ({ model, real: registry }), commands)
  }))
})
