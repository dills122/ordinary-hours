import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import * as root from 'ordinary-hours'
import * as helpers from 'ordinary-hours/helpers'
import * as testing from 'ordinary-hours/testing'
import { apiChanges, declarations, runtimeExports } from '../tools/public-api.mjs'
import { check } from './check.js'

// Model a series of edits to the real public entry points. Rebuilding a kit
// copies the current root, so undoing the source edit can still leave a stale kit.
const original = { root, helpers, testing, kit: root }
const entries = Object.keys(original)
const signatures = modules => Object.fromEntries(entries.map(key => [key, runtimeExports(modules[key])]))
const expected = signatures(original)

class Edit {
  constructor(kind, entry, name) { Object.assign(this, { kind, entry, name }) }
  check() { return true }
  toString() { return [this.kind, this.entry, this.name].join(' ') }
  run(model, candidate) {
    const { kind, entry, name } = this
    if (kind === 'build') {
      model.kit = new Set(model.root)
      candidate.kit = { ...candidate.root }
    } else if (kind === 'restore') {
      model[entry].delete(name)
      candidate[entry][name] = original[entry][name]
    } else {
      model[entry].add(name)
      const value = original[entry][name]
      if (kind === 'remove') delete candidate[entry][name]
      else candidate[entry][name] = typeof value === 'number' ? value + 1 : false
    }
    const changed = entries.filter(key => model[key].size > 0).sort()
    assert.deepEqual(apiChanges(expected, signatures(candidate)), changed)
  }
}

test('an export repair clears only the affected module and a rebuilt kit', () => {
  const members = entries.flatMap(key => Object.keys(original[key]).map(name => [key, name]))
  const edits = fc.commands([
    fc.tuple(fc.constantFrom('remove', 'replace', 'restore'), fc.constantFrom(...members))
      .map(([kind, [entry, name]]) => new Edit(kind, entry, name)),
    fc.constant(new Edit('build'))
  ], { maxCommands: 22, replayPath: process.env.FC_REPLAY_PATH })
  check(fc.property(fc.constantFrom(...Object.keys(root)), edits, (symbol, commands) => {
    const model = Object.fromEntries(entries.map(key => [key, new Set()]))
    const real = Object.fromEntries(entries.map(key => [key, { ...original[key] }]))
    new Edit('remove', 'root', symbol).run(model, real)
    new Edit('build').run(model, real)
    new Edit('restore', 'root', symbol).run(model, real)
    fc.modelRun(() => ({ model, real }), commands)
    for (const [entry, name] of members) {
      if (entry !== 'kit') new Edit('restore', entry, name).run(model, real)
    }
    new Edit('build').run(model, real)
    assert.deepEqual(signatures(real), expected)
  }))
})

test('changes to nested callback payloads, nullability and inference survive normalization', () => {
  const payload = fc.constantFrom('string', 'number', 'boolean', 'readonly number[]')
  const fields = fc.dictionary(fc.constantFrom('pier', 'who', 'shift', 'town', 'route'), payload, { minKeys: 1 })
  check(fc.property(fields, fc.nat(), fc.constantFrom('narrow', 'erase', 'drop', 'optional'), (data, n, edit) => {
    const keys = Object.keys(data)
    const key = keys[n % keys.length]
    const fields = keys.map(k => k + ': ' + data[k]).join('; ')
    const signature = 'export interface Rule<D = { ' + fields + ' }> { when?(ctx: { data: D | null }): boolean }'
    const prior = declarations(signature)
    const changed = {
      narrow: signature.replace('D | null', 'D'),
      erase: signature.replace(key + ': ' + data[key], key + ': any'),
      drop: signature.replace('when?', 'when'),
      optional: signature.replace(key + ':', key + '?:')
    }
    assert.notEqual(declarations(changed[edit]), prior)
    assert.equal(declarations('/** ' + key + ' */\n' + signature.replaceAll(': ', ':\n  ')), prior)
  }))
})
