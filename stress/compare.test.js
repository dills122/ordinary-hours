import test from 'node:test'
import assert from 'node:assert/strict'
import * as first from 'living-timeline-alpha1'
import * as previous from 'ordinary-hours-alpha6'
import * as pinned from 'ordinary-hours-alpha7'
import * as source from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { farwell } from '../tools/compare-farwell.mjs'

const current = { ...source, version: 'checkout' }

for (const [version, runtime] of [['alpha.6', previous], ['alpha.7', pinned]]) {
  test('Farwell reads and restores the published ' + version + ' world and host history', () => {
    const report = compare({ ...runtime, version }, current, farwell())
    assert.deepEqual(report.unsupported, [])
    assert.deepEqual(report.passed, ['frames', 'world restore', 'logs', 'records', 'history restore'])
  })
}

test('alpha.1 can compare frames and logs without claiming to support saves or host history', () => {
  assert.deepEqual(compare({ ...first, version: 'alpha.1' }, current, farwell()), {
    passed: ['frames', 'logs'], unsupported: ['world restore', 'records', 'history restore']
  })
})
