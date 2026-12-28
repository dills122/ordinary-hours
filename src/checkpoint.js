import { draw } from './random.js'

// Alpha.3 preserves the alpha.2 world format and deterministic playback.
const ENGINE = '0.3.0-alpha.2'
const FORMAT = 1
const safe = Number.isSafeInteger

function portable(value, seen = new Set()) {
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
    type, r.at, r.duration, r.cooldown, r.chance, !!r.when, !!r.data, !!r.start, !!r.end
  ])
  // Code and external inputs cannot be inferred. Authors version them in revision.
  const identity = JSON.stringify([FORMAT, ENGINE, key, revision, seed, epoch, dayLength, origin, !!plan, structure])
  return { identity, keep, interval, config, scheduled: !!plan || structure.some(row => row[1] !== undefined) }
}

export function encode(spec, time, cursor) {
  const { state, active, lastStart, queue, nextDay } = cursor.capture()
  portable(state)
  for (const item of queue) {
    if (item.finish) portable(item.finish.data)
    else if (item.data !== undefined) portable(item.data)
  }
  // A finish carries the full event. Preserve active insertion order separately.
  const data = JSON.stringify({
    state, active: [...active.keys()], lastStart: [...lastStart], queue,
    nextDay: nextDay === Infinity ? null : nextDay
  })
  const identity = spec.identity
  return Object.freeze({ time, identity, data, checksum: draw(identity, time, data) })
}

function decode(spec, point) {
  const { time, identity, data, checksum } = point
  const { epoch, dayLength, rules } = spec.config
  if (identity !== spec.identity || !safe(time) || time < epoch || !safe(time - epoch) ||
      typeof data !== 'string' || checksum !== draw(identity, time, data)) return
  const row = JSON.parse(data)
  const expected = epoch + (Math.floor((time - epoch) / dayLength) + 1) * dayLength
  if (row.nextDay !== (spec.scheduled ? expected : null) || !Object.hasOwn(row, 'state') ||
      !Array.isArray(row.queue) || !Array.isArray(row.active) || !Array.isArray(row.lastStart)) return
  const lastStart = new Map(row.lastStart)
  if (lastStart.size !== row.lastStart.length) return
  for (const [type, t] of lastStart) {
    if (!rules.has(type) || !safe(t) || t < epoch || t > time) return
  }
  const finishes = new Map()
  let previous = time, wasStart = false
  for (const item of row.queue) {
    if (!safe(item.time) || item.time <= time || item.time < previous) return
    const event = item.finish
    if (event) {
      if ((previous === item.time && wasStart) || !rules.has(event.type) ||
          !safe(event.start) || event.start < epoch || event.start > time ||
          event.end !== item.time || typeof event.id !== 'string' || finishes.has(event.id) ||
          !lastStart.has(event.type) || lastStart.get(event.type) < event.start) return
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
  return { state: row.state, lastStart, active, queue: row.queue, nextDay: row.nextDay ?? Infinity }
}

// Persist only complete, detached records. Ignore damaged or incompatible cache entries.
export function accept(spec, input) {
  try {
    const { time, identity, data, checksum } = input
    const point = Object.freeze({ time, identity, data, checksum })
    if (decode(spec, point)) return point
  } catch { /* unreadable checkpoint */ }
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
  function restore(input) {
    const point = accept(spec, input)
    if (!point) return false
    remember(points, point, spec.keep)
    return true
  }
  function save(time, live) {
    const point = encode(spec, time, live)
    remember(points, point, spec.keep)
    return point
  }
  return {
    save, restore,
    before: (time, strict) => points.find(p => strict ? p.time < time : p.time <= time),
    resume: point => decode(spec, point)
  }
}
