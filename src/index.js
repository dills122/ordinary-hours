import { playback } from './replay.js'
import { validateOptions } from './checkpoint.js'
import { choices, draw } from './random.js'
import { freshSeed, openSeed } from './seed.js'
import { persistence } from './storage.js'
import { DAY, integer, timestamp } from './time.js'
export { openSeed } from './seed.js'
export { createHistory } from './history.js'
export { SECOND, MINUTE, HOUR, DAY, recurring, overnight, seasonalTransition } from './time.js'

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
    rule.duration = typeof rule.duration === 'function'
      ? callback(rule.duration, name + '.duration')
      : range(rule.duration, name + '.duration')
    const cd = rule.cooldown
    if (cd && typeof cd === 'object' && !Array.isArray(cd)) {
      const every = integer(cd.every, name + '.cooldown.every', 1)
      if (typeof cd.by !== 'function') throw new TypeError(name + '.cooldown.by must be a function')
      rule.cooldown = { every, by: callback(cd.by, name + '.cooldown.by') }
    } else integer(cd, name + '.cooldown', 0)
    if (!Number.isFinite(rule.chance) || rule.chance < 0 || rule.chance > 1) {
      throw new RangeError(name + '.chance must be between 0 and 1')
    }
    for (const key of ['when', 'data', 'start', 'end', 'occurrenceKey']) {
      rule[key] = callback(rule[key], name + '.' + key)
    }
    entries.set(name, rule)
  }
  return entries
}

export function createWorld(options) {
  return build(options)
}

function timeSource(clock) {
  const read = callback(clock, 'clock')
  return () => timestamp(read ? read() : Date.now(), 'clock time')
}

export async function openWorld(options) {
  if (typeof window === 'undefined') throw new Error('openWorld requires a browser window')
  const { epoch, backstory = 0, dayLength = DAY } = options
  const checkpoints = validateOptions(options.checkpoints, dayLength)
  integer(backstory, 'backstory', 0)
  if (epoch !== undefined && options.backstory !== undefined) throw new TypeError('Choose either epoch or backstory')
  if (options.seed !== undefined && (typeof options.seed !== 'string' || !options.seed.length)) {
    throw new TypeError('A seed string is required')
  }
  const now = timeSource(options.clock)
  const visit = options.seed === undefined ? await openSeed(checkpoints.key) : null
  const seed = visit?.seed ?? options.seed
  const storage = persistence(checkpoints.key, seed, visit?.mode !== 'memory')
  return build({ ...options, checkpoints, seed, epoch, backstory }, storage, now)
}

function build({
  seed = freshSeed(), epoch, dayLength = DAY, initial = {}, rules = {}, plan, signals, maxSteps = 250_000,
  checkpoints, checkpoint, clock: source, deeds, backstory = 0
}, storage, now = timeSource(source)) {
  if (typeof seed !== 'string' || !seed.length) throw new TypeError('A seed string is required')
  const personal = storage && epoch === undefined
  const start = timestamp(personal ? now() - backstory : epoch, 'epoch')
  integer(dayLength, 'dayLength', 1)
  integer(maxSteps, 'maxSteps', 1)
  const definitions = prepare(rules, dayLength)
  const planner = callback(plan, 'plan')
  const sample = callback(signals, 'signals')
  const origin = structuredClone(typeof initial === 'function'
    ? callback(initial, 'initial')(choices(seed, 'initial')) : initial)

  // A competing tab can establish another epoch during restoration. Only the
  // clock and playback depend on that choice. Prepare the author's state once.
  function open(epoch) {
    const clock = worldClock(seed, epoch, dayLength)
    const config = { seed, epoch, origin, dayLength, clock, now, rules: definitions, plan: planner, maxSteps }
    return playback(config, sample, checkpoints, checkpoint, storage, deeds)
  }
  return personal ? storage.firstVisit(start, open) : open(start)
}

function worldClock(seed, epoch, dayLength) {
  return function clock(time, field = 'time') {
    timestamp(time, field)
    if (time < epoch) throw new RangeError(field + ' is before the epoch (' + epoch + ' milliseconds)')
    const elapsed = timestamp(time - epoch, 'time since epoch')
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
}
