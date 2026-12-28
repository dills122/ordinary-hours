import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR } from '../src/index.js'

const options = {
  seed: 's', epoch: 0, initial: { n: 0 }, checkpoints: { key: 'k', revision: '1', keep: 1 },
  rules: { gift: { at: 12 * HOUR, chance: 0.5, start({ state }) { state.n++ } } }
}
const v2 = { ...options, checkpoints: { ...options.checkpoints, revision: '2' },
  rules: { gift: { ...options.rules.gift, chance: 0.3 } } }
const copy = x => JSON.parse(JSON.stringify(x))

test('migration preserves the 44 gifts, changes future planning and pins a durable floor', async () => {
  const old = createWorld(options), game = createWorld(v2)
  const time = 100 * DAY
  assert.equal(old.at(time).state.n, 44)
  assert.equal(createWorld(v2).at(time).state.n, 20)
  const saved = old.save()
  assert.equal(game.restore(saved), false)
  const boundary = game.migrate(saved, { from: '1', migrateState: s => ({ n: s.n, updated: true }) })
  assert.deepEqual(game.at(time).state, { n: 44, updated: true })
  assert.deepEqual(game.save(), boundary)
  assert.equal(old.restore(boundary), false)
  assert.equal(old.save().data, saved.data)
  const tomorrow = game.at(time + DAY)
  for (let i = 2; i < 9; i++) { game.at(time + i * DAY); game.save() }
  const resumed = createWorld({ ...v2, checkpoint: copy(game.save()) })
  assert.deepEqual(resumed.at(time + DAY), tomorrow)
  assert.deepEqual(resumed.at(time), game.at(time))
  for (const w of [game, resumed]) {
    assert.throws(() => w.at(time - 1), /boundary/)
    assert.throws(() => w.events(time - 1, time + 1), /boundary/)
    await assert.rejects(w.atAsync(0), /boundary/)
    await assert.rejects(w.eventsAsync(0, time), /boundary/)
    assert.equal(w.restore(saved), false)
  }
})

test('carry active ends, queued starts, cooldowns and adopted state across a revision', () => {
  const before = { ...options, dayLength: 100, rules: {
    shift: { at: 1, duration: 20, end({ state }) { state.n++ } },
    guest: { cooldown: 120 }
  }, plan({ after }) { after('guest', 4); after('guest', 15); after('guest', 130) } }
  const w = createWorld(before)
  w.at(10)
  const source = w.save()
  const next = { ...v2, dayLength: 100, rules: {
    shift: { end({ state, after }) { state.n += 5; after('new', 1) } },
    guest: { cooldown: 120 },
    new: { at: 8 }
  } }
  const game = createWorld(next)
  game.migrate(source, { from: '1' })
  assert.deepEqual(game.at(10).active, w.at(10).active)
  assert.equal(game.at(21).state.n, 5)
  assert.deepEqual(game.events(11, 132).map(e => [e.type, e.start]), [['new', 22], ['new', 108], ['guest', 130]])
  assert.throws(() => createWorld({ ...next, rules: { guest: {} } }).migrate(source, { from: '1' }), /shift/)
  assert.throws(() => createWorld({ ...next, rules: { shift: {} } }).migrate(source, { from: '1' }), /guest/)
})

test('corruption, the wrong world, unsafe transforms and late migrations fail atomically', () => {
  const a = createWorld(options), b = createWorld(v2)
  a.at(100)
  const cp = a.save()
  for (const change of [{ seed: 'x' }, { epoch: 1 }, { dayLength: DAY + 1 },
    { checkpoints: { key: 'other', revision: '2' } }]) {
    assert.throws(() => createWorld({ ...v2, ...change }).migrate(cp, { from: '1' }))
  }
  assert.throws(() => b.migrate({ ...cp, checksum: -1 }, { from: '1' }))
  assert.throws(() => b.migrate(cp, { from: 'wrong' }))
  assert.throws(() => b.migrate(cp, { from: '1', migrateState: async s => s }))
  assert.throws(() => b.migrate(cp, { from: '1', migrateState: () => ({ invalid: NaN }) }))
  assert.throws(() => b.migrate(cp, { from: '1', migrateState() { throw Error('stop') } }), /stop/)
  assert.deepEqual(b.at(0), createWorld(v2).at(0))
  assert.throws(() => b.migrate(cp, { from: '1' }), /fresh/)
})

test('applied actions compact at migration, keep their IDs distinct and cannot double-run', () => {
  const game = createWorld(options)
  const one = game.record('gift', 1, 0)
  const second = createWorld(v2)
  second.migrate(game.save(), { from: '1' })
  assert.deepEqual(second.deeds, [])
  const two = second.record('gift', 1, 0)
  assert.notEqual(one.id, two.id)
  const restored = createWorld({ ...v2, checkpoint: copy(second.save()) })
  assert.deepEqual(restored.deeds, [two])
  assert.deepEqual(restored.at(0), second.at(0))
  assert.deepEqual(restored.at(DAY), second.at(DAY))
  const extended = createWorld({ ...v2, checkpoint: copy(second.save()), deeds: [two] })
  assert.deepEqual(extended.at(0), second.at(0))
})

test('migration folds only applied inputs and preserves later ones across two upgrades', () => {
  const rules = { gift: { start({ state }) { state.n++ } } }
  const game = createWorld({ ...options, rules })
  game.record('gift', 1, 0)
  game.record('gift', 2, 100)
  game.at(50)
  const next = createWorld({ ...v2, rules })
  next.migrate(game.save(), { from: '1' })
  assert.deepEqual(next.deeds, game.deeds.slice(1))
  const v3 = createWorld({ ...v2, rules, checkpoints: { key: 'k', revision: '3' } })
  v3.migrate(next.save(), { from: '2' })
  assert.equal(v3.at(100).state.n, 2)
  assert.equal(v3.record('gift', 3, 101).id, 'deed/3')
})
