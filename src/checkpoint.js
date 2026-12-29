import { draw } from './random.js'
import { latest, migrateStarts, restoreStarts, serializeStarts } from './cooldown.js'

// Timelines without deeds or a migration still emit the alpha.2 byte format.
const ENGINE = '0.3.0-alpha.2'
const FORMAT = 1
const safe = Number.isSafeInteger

export function portable(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (Number.isFinite(value) && !Object.is(value, -0)) return
  const keys = Array.isArray(value) ? Object.keys(value) : null
  if (typeof value !== 'object' || seen.has(value) || (keys
    ? keys.length !== value.length || keys.some((key, i) => key !== String(i))
    : Object.getPrototypeOf(value) !== Object.prototype)) {
    throw new TypeError('Checkpoints require a JSON tree with finite numbers and no shared references')
  }
  seen.add(value)
  for (const entry of Object.values(value)) portable(entry, seen)
}

export function validateOptions(options, dayLength) {
  const { key, revision, keep = 8, interval = dayLength } = options ?? {}
  for (const [name, s] of Object.entries({ key, revision })) {
    if (typeof s !== 'string' || !s.trim()) throw new TypeError('checkpoints.' + name + ' must be a nonempty string')
  }
  if (!safe(keep) || keep < 1 || !safe(interval) || interval < 1) {
    throw new RangeError('Checkpoint keep and interval must be positive integers')
  }
  return { key, revision, keep, interval }
}

export function settings(config, options) {
  const { key, revision, keep, interval } = validateOptions(options, config.dayLength)
  const { seed, epoch, dayLength, origin, rules, plan } = config
  portable(origin)
  const structure = [...rules].map(([type, r]) => [
    type, r.at, typeof r.duration === 'function' ? 'selector' : r.duration,
    typeof r.cooldown === 'number' ? r.cooldown : { every: r.cooldown.every },
    r.chance, !!r.when, !!r.data, !!r.start, !!r.end,
    // Older runtimes must refuse keyed saves. Leave every legacy tuple unchanged.
    ...(r.occurrenceKey ? ['occurrenceKey'] : [])
  ])
  // Code and external inputs cannot be inferred. Authors version them in revision.
  const definition = [ENGINE, key, revision, seed, epoch, dayLength, origin, !!plan, structure]
  const identity = JSON.stringify([FORMAT, ...definition])
  const gameIdentity = JSON.stringify(['game/1', ...definition])
  return { identity, gameIdentity, keep, interval, config, scheduled: !!plan || structure.some(row => row[1] !== undefined) }
}

function rowOf({ state, active, lastStart, queue, nextDay }) {
  portable(state)
  for (const item of queue) {
    if (item.finish) portable(item.finish.data)
    else if (item.data !== undefined) portable(item.data)
  }
  // A finish carries the full event. Preserve active insertion order separately.
  return {
    state, active: [...active.keys()], lastStart: serializeStarts(lastStart), queue,
    nextDay: nextDay === Infinity ? null : nextDay
  }
}

function pack(spec, time, row, deeds, base) {
  const extended = deeds.length || base
  const data = JSON.stringify(extended ? { ...row, deeds, base } : row)
  const identity = extended ? spec.gameIdentity : spec.identity
  return Object.freeze({ time, identity, data, checksum: draw(identity, time, data) })
}

export function encode(spec, time, cursor) {
  const captured = cursor.capture()
  const { deeds, base } = spec.config.journal
  // A save during a rewind must still know the player's later inputs.
  return pack(spec, time, rowOf(captured), deeds, base)
}

function decodeRow(spec, time, row) {
  const { epoch, dayLength, rules } = spec.config
  const expected = epoch + (Math.floor((time - epoch) / dayLength) + 1) * dayLength
  if (row.nextDay !== (spec.scheduled ? expected : null) || !Object.hasOwn(row, 'state') ||
      !Array.isArray(row.queue) || !Array.isArray(row.active) || !Array.isArray(row.lastStart)) return
  const lastStart = restoreStarts(row.lastStart, rules, epoch, time)
  if (!lastStart) return
  const finishes = new Map()
  let previous = time, wasStart = false
  for (const item of row.queue) {
    if (!safe(item.time) || item.time <= time || item.time < previous) return
    const event = item.finish
    if (event) {
      if ((previous === item.time && wasStart) || !rules.has(event.type) ||
          !safe(event.start) || event.start < epoch || event.start > time ||
          event.end !== item.time || typeof event.id !== 'string' || finishes.has(event.id) ||
          !lastStart.has(event.type) || latest(lastStart.get(event.type)) < event.start) return
      finishes.set(event.id, event)
    } else if (!rules.has(item.type) || (item.duration !== undefined &&
               (!safe(item.duration) || item.duration < 0))) return
    wasStart = !event
    previous = item.time
  }
  const active = new Map()
  for (const id of row.active) {
    if (!finishes.has(id) || active.has(id)) return
    active.set(id, finishes.get(id))
  }
  if (active.size !== finishes.size) return
  let applied = 0
  while (applied < (row.deeds?.length ?? 0) && row.deeds[applied].time <= time) applied++
  return { state: row.state, lastStart, active, queue: row.queue, nextDay: row.nextDay ?? Infinity, applied }
}

// Identity is an ordered tuple written by settings(). Explain only the first
// mismatch. Never expose the saved seed or return a mutable decoded cursor.
function mismatch(spec, identity) {
  const saved = JSON.parse(identity)
  if (!Array.isArray(saved) || saved.length < 7) return 'invalid'
  const expected = JSON.parse(saved[0] === 'game/1' ? spec.gameIdentity : spec.identity)
  const fields = ['format', 'format', 'key', 'revision', 'seed', 'epoch', 'dayLength']
  return fields.find((_, i) => saved[i] !== expected[i]) ?? 'definition'
}

// Both inspection and restoration validate the same detached record. Only
// restore() puts it into the cache. Ignore invalid data on automatic loads.
function check(spec, input) {
  try {
    const { time, identity, data, checksum } = input
    if (typeof identity !== 'string' || typeof data !== 'string' ||
        !safe(time) || typeof checksum !== 'number') return { reason: 'invalid' }
    const extended = identity === spec.gameIdentity
    if (identity !== spec.identity && !extended) return { reason: mismatch(spec, identity) }
    const point = Object.freeze({ time, identity, data, checksum })
    if (checksum !== draw(identity, time, data)) return { reason: 'checksum' }
    spec.config.clock(time)
    const row = JSON.parse(data)
    if (extended ? !Array.isArray(row.deeds) : ('deeds' in row || 'base' in row)) return { reason: 'invalid' }
    const cursor = decodeRow(spec, time, row)
    if (!cursor) return { reason: 'invalid' }
    const base = row.base
    if (base !== undefined) {
      spec.config.clock(base.time)
      const pinned = JSON.parse(base.data)
      if (base.time > time || !safe(base.sequence) || base.sequence < 0 ||
          'deeds' in pinned || 'base' in pinned || !decodeRow(spec, base.time, pinned)) return { reason: 'invalid' }
    }
    const deeds = row.deeds ?? []
    validateDeeds(spec.config, deeds, base)
    return { point, cursor, deeds, base }
  } catch { /* unreadable checkpoint */ }
  return { reason: 'invalid' }
}

export function accept(spec, input) {
  return check(spec, input).point
}

export function validateDeeds(config, deeds, base) {
  if (!Array.isArray(deeds)) throw new TypeError('Expected a deeds array')
  let previous = base?.time ?? config.epoch
  for (const [i, deed] of deeds.entries()) {
    const sequence = (base?.sequence ?? 0) + i + 1
    if (!safe(sequence) || !deed || deed.id !== 'deed/' + sequence ||
        !safe(deed.time) || deed.time < previous ||
        !config.rules.has(deed.type) || Object.keys(deed).length !== 4) {
      throw new TypeError('Invalid or out-of-order deed at index ' + i)
    }
    config.clock(deed.time)
    portable(deed.data)
    previous = deed.time
  }
}

// A migration accepts a specific old revision, never a different world.
// Validate against the source structure first, then check all unfinished
// work against the target. No old code runs and no hooks are fired here.
export function migrate(spec, input, { from, migrateState } = {}) {
  const point = { time: input.time, data: input.data, identity: input.identity, checksum: input.checksum }
  const fields = JSON.parse(point.identity)
  const target = JSON.parse(spec.identity)
  if (!Array.isArray(fields) || fields.length !== 10 ||
      ![FORMAT, 'game/1'].includes(fields[0]) || ![1, 2, 4, 5, 6].every(i => fields[i] === target[i]) ||
      typeof from !== 'string' || fields[3] !== from || from === target[3]) {
    throw new Error('Incompatible world or source revision')
  }
  const structure = fields[9]
  const source = {
    identity: JSON.stringify([FORMAT, ...fields.slice(1)]),
    gameIdentity: JSON.stringify(['game/1', ...fields.slice(1)]),
    config: { ...spec.config, rules: new Map(structure.map(rule => [rule[0], { cooldown: rule[3] }])) },
    scheduled: fields[8] || structure.some(rule => rule[1] !== null)
  }
  const { cursor, deeds, base } = check(source, point)
  if (!cursor) throw new Error('Invalid source checkpoint')
  const { rules, dayLength, epoch } = spec.config
  for (const item of cursor.queue) {
    const type = item.finish?.type ?? item.type
    if (!rules.has(type)) throw new Error('Missing rule for unfinished event: ' + type)
  }
  migrateStarts(cursor.lastStart, rules)
  const time = point.time
  cursor.nextDay = spec.scheduled ? epoch + (Math.floor((time - epoch) / dayLength) + 1) * dayLength : Infinity
  if (migrateState !== undefined) {
    const state = migrateState(cursor.state)
    if (typeof state?.then === 'function') {
      Promise.resolve(state).catch(() => {})
      throw new TypeError('migrateState must be synchronous')
    }
    cursor.state = state
  }
  const row = rowOf(cursor)
  // Carry just one pinned baseline, independent of the rolling cache. A
  // subsequent migration replaces it and folds in the applied deed prefix.
  const boundary = { time, sequence: (base?.sequence ?? 0) + cursor.applied, data: JSON.stringify(row) }
  const remaining = deeds.slice(cursor.applied)
  validateDeeds(spec.config, remaining, boundary)
  return pack(spec, time, row, remaining, boundary)
}

function prefix(earlier, later) {
  return earlier.length <= later.length && earlier.every((d, i) =>
    d.id === later[i].id && d.time === later[i].time && d.type === later[i].type &&
    JSON.stringify(d.data) === JSON.stringify(later[i].data))
}

// A stale tab may add an earlier cache point, but must never replace an
// action or fork a migrated world. A new deed invalidates the old branch.
export function sameBranch(saved, incoming) {
  const a = JSON.parse(saved.data), b = JSON.parse(incoming.data)
  if (JSON.stringify(a.base) !== JSON.stringify(b.base) || !prefix(a.deeds, b.deeds)) {
    throw new Error('Conflicting saved game')
  }
  return a.deeds.length === b.deeds.length
}

function compatible(spec, input) {
  const result = check(spec, input)
  if (!result.point) return result
  const { journal } = spec.config
  if (!journal.locked) {
    if (!journal.explicit) return result
    try { validateDeeds(spec.config, journal.deeds, result.base) }
    catch { return { reason: 'deeds' } }
  } else if (JSON.stringify(journal.base) !== JSON.stringify(result.base)) return { reason: 'boundary' }
  const n = result.deeds.length
  if (journal.deeds[n]?.time < result.point.time ||
      !prefix(result.deeds, journal.deeds)) return { reason: 'deeds' }
  return result
}

export function inspect(spec, input) {
  if (!spec) return { ok: false, reason: 'disabled' }
  const { reason } = compatible(spec, input)
  return reason ? { ok: false, reason } : { ok: true }
}

export function remember(points, point, keep) {
  const index = points.findIndex(p => p.time === point.time)
  if (index >= 0) points.splice(index, 1)
  points.push(point)
  points.sort((a, b) => b.time - a.time)
  if (points.length > keep) points.length = keep
}

export function archive(spec) {
  const points = []
  const { journal } = spec.config
  function restore(input) {
    const { point, deeds, base } = compatible(spec, input)
    if (!point) return false
    if (!journal.locked) {
      if (!journal.explicit) journal.deeds = deeds
      journal.base = base
      journal.locked = true
    }
    remember(points, point, spec.keep)
    // A supplied journal can extend this point even at the very same tick.
    // The validated prefix is reusable, but the extra actions still need saving.
    return { time: point.time, complete: deeds.length === journal.deeds.length }
  }
  function save(time, live) {
    const point = encode(spec, time, live)
    remember(points, point, spec.keep)
    return point
  }
  return {
    save, restore,
    discardAfter(time) {
      while (points[0]?.time > time) points.shift()
    },
    before: (time, strict) => points.find(p => strict ? p.time < time : p.time <= time),
    resume: point => {
      if (point) return decodeRow(spec, point.time, JSON.parse(point.data))
      const { base } = journal
      if (base) return decodeRow(spec, base.time, JSON.parse(base.data))
    }
  }
}
