import { cursor } from './timeline.js'
import { choices, draw } from './random.js'
import { freshSeed } from './seed.js'
export { openSeed } from './seed.js'

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

function integer(value, label, min = Number.MIN_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(label + ' must be an integer of at least ' + min)
  }
  return value
}

function range(value, label, max = Number.MAX_SAFE_INTEGER) {
  const pair = Array.isArray(value) ? value : [value, value]
  const lo = integer(pair[0], label, 0)
  const hi = integer(pair[1], label, lo)
  if (pair.length !== 2 || hi > max) {
    throw new RangeError(label + ' must be a time or ordered pair within bounds')
  }
  return Array.isArray(value) ? [...pair] : value
}

function record(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(label + ' must be an object')
  }
}

// Reject async declarations before calling them, and ordinary functions that
// return a promise before their partial changes can become visible.
function callback(fn, label) {
  if (fn === undefined) return
  if (typeof fn !== 'function') throw new TypeError(label + ' must be a function')
  const message = label + ' must be synchronous'
  if (Object.prototype.toString.call(fn) === '[object AsyncFunction]') throw new TypeError(message)
  return ctx => {
    const result = fn(ctx)
    if (typeof result?.then === 'function') {
      Promise.resolve(result).catch(() => {}) // The caller receives a synchronous error instead.
      throw new TypeError(message)
    }
    return result
  }
}

function prepare(rules, dayLength) {
  record(rules, 'rules')
  const entries = new Map()
  for (const [name, definition] of Object.entries(rules)) {
    record(definition, name)
    const rule = { duration: 0, chance: 1, cooldown: 0, ...definition }
    if (rule.at !== undefined) rule.at = range(rule.at, name + '.at', dayLength - 1)
    rule.duration = range(rule.duration, name + '.duration')
    integer(rule.cooldown, name + '.cooldown', 0)
    if (!Number.isFinite(rule.chance) || rule.chance < 0 || rule.chance > 1) {
      throw new RangeError(name + '.chance must be between 0 and 1')
    }
    for (const key of ['when', 'data', 'start', 'end']) {
      rule[key] = callback(rule[key], name + '.' + key)
    }
    entries.set(name, rule)
  }
  return entries
}

export function createWorld({
  seed = freshSeed(), epoch, dayLength = DAY, initial = {}, rules = {}, plan, signals, maxSteps = 250_000
}) {
  if (typeof seed !== 'string' || !seed.length) throw new TypeError('A seed string is required')
  integer(epoch, 'epoch')
  integer(dayLength, 'dayLength', 1)
  integer(maxSteps, 'maxSteps', 1)
  const definitions = prepare(rules, dayLength)
  const planner = callback(plan, 'plan')
  const sample = callback(signals, 'signals')
  const origin = structuredClone(typeof initial === 'function'
    ? callback(initial, 'initial')(choices(seed, 'initial')) : initial)

  function clock(time) {
    const elapsed = integer(time, 'time') - epoch
    integer(elapsed, 'time since epoch', 0)
    const phase = period => (elapsed % integer(period, 'period', 1)) / period
    function drift(key, period) {
      const f = phase(period)
      const i = Math.floor(elapsed / period)
      const a = draw(seed, 'drift', key, i)
      const b = draw(seed, 'drift', key, i + 1)
      return a + (b - a) * f * f * (3 - 2 * f)
    }
    return { time, day: Math.floor(elapsed / dayLength), dayProgress: phase(dayLength), phase, drift }
  }

  const config = { seed, epoch, origin, dayLength, clock, rules: definitions, plan: planner, maxSteps }
  let live, lastTime
  function at(time = Date.now()) {
    const { day, dayProgress, phase, drift } = clock(time)
    if (!live || time < lastTime) live = cursor(config)
    try {
      live.advance(time)
    } catch (error) {
      live = undefined // Discard any partial changes made by a failed rule.
      throw error
    }
    lastTime = time
    const snapshot = { time, day, dayProgress, ...live.snapshot(time) }
    const channels = sample ? sample({ ...structuredClone(snapshot), phase, drift }) : {}
    return { ...snapshot, signals: channels }
  }

  // A separate cursor keeps browsing history independent of the live world.
  function events(from, to) {
    clock(from)
    integer(to, 'to', from)
    clock(to)
    const log = []
    if (to > from) cursor(config).advance(to - 1, event => {
      if (event.start >= from) log.push(event)
    })
    return log
  }

  return { get seed() { return seed }, at, events }
}
