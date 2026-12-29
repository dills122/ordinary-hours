import { choices, draw } from './random.js'
import { validKey } from './cooldown.js'

const unread = Symbol('unread')
const handoffPrefix = 'handoff/'

// A deed can finish an activity after a save at this very tick. Tie counters
// are gone by then. One successor per finish, strictly later than its parent
// started, makes the root ID and finish time unique even across such restores.
function handoffId({ id, end }, type) {
  const root = id.startsWith(handoffPrefix) ? JSON.parse(id.slice(handoffPrefix.length))[2] : id
  return handoffPrefix + JSON.stringify([end, type, root])
}

function sample(value, seed, id, key) {
  if (!Array.isArray(value)) return value
  const [lo, hi] = value
  return lo + Math.floor(draw(seed, id, key) * (hi - lo + 1))
}

// A cursor holds only the living state and unfinished work. No frame or day log.
export function cursor({ seed, epoch, origin, dayLength, clock, rules, plan, maxSteps, journal }, resume) {
  const state = resume ? resume.state : structuredClone(origin)
  const active = resume?.active ?? new Map()
  const lastStart = resume?.lastStart ?? new Map()
  const queue = resume?.queue ?? []
  let applied = resume?.applied ?? 0
  const counts = new Map()
  const daily = [...rules].filter(([, rule]) => rule.at !== undefined)
  let nextDay = resume?.nextDay ?? (plan || daily.length ? epoch : Infinity)
  let lastTime, occurrenceIds

  function enqueue(item) {
    if (!Number.isSafeInteger(item.time)) throw new RangeError('Scheduled time out of range')
    // Ends before starts, then insertion order. Most paintings have small queues.
    let i = queue.length
    while (i > 0) {
      const prev = queue[i - 1]
      if (prev.time < item.time || (prev.time === item.time && (prev.finish || !item.finish))) break
      i--
    }
    queue.splice(i, 0, item)
  }

  function visible(time) {
    const result = []
    for (const event of active.values()) {
      // Other events finishing in the same millisecond may still be queued.
      if (time >= event.end) continue
      result.push({ ...event, progress: (time - event.start) / (event.end - event.start) })
    }
    return result
  }

  function context(time, scope) {
    return { ...clock(time), ...choices(seed, scope), state, active: structuredClone(visible(time)) }
  }

  // A selector can ask for a single field without cloning the town. Never
  // hand out a live object, even when the requested path is an entire record.
  function read(...path) {
    let value = state
    for (const key of path) {
      if (typeof key !== 'string' && !Number.isSafeInteger(key)) throw new TypeError('Invalid state path')
      if (value == null || !Object.hasOwn(value, key)) return undefined
      value = value[key]
    }
    return value !== null && (typeof value === 'object' || typeof value === 'function')
      ? structuredClone(value) : value
  }

  function candidate(time, id) {
    // Keep each callback's mutable, detached snapshot. Materialize it only
    // if the callback actually requests state or the list of active events.
    let copy = unread, events = unread
    return {
      ...clock(time), ...choices(seed, ['start', id]), read,
      get state() {
        if (copy === unread) copy = structuredClone(state)
        return copy
      },
      set state(value) { copy = value },
      get active() {
        if (events === unread) events = structuredClone(visible(time))
        return events
      },
      set active(value) { events = value }
    }
  }

  function select(fn, time, id, data) {
    const ctx = candidate(time, id)
    ctx.data = structuredClone(data)
    return fn(ctx)
  }

  function scheduler(time, minDelay, parent) {
    return (type, delay, data, duration) => {
      if (!rules.has(type)) throw new Error('Unknown rule ' + type)
      if (!Number.isSafeInteger(delay) || delay < minDelay) throw new RangeError('Invalid delay for ' + type)
      if (duration !== undefined && (!Number.isSafeInteger(duration) || duration < 0)) {
        throw new RangeError('Invalid duration for ' + type)
      }
      const item = { type, time: time + delay, data: structuredClone(data), duration }
      if (parent) item.id = handoffId(parent, type)
      enqueue(item)
    }
  }

  function beginDay(time) {
    const day = (time - epoch) / dayLength
    for (const [type, rule] of daily) {
      const offset = sample(rule.at, seed, [day, type], 'at')
      enqueue({ type, time: time + offset })
    }
    plan?.({ ...context(time, ['plan', day]), after: scheduler(time, 0) })
  }

  function cancel(type, matches) {
    if (!rules.has(type)) throw new Error('Unknown rule ' + type)
    if (matches !== undefined && typeof matches !== 'function') throw new TypeError('Expected a predicate')
    const selected = new Set()
    for (const item of queue) {
      if (item.finish || item.type !== type) continue
      const { time, data, duration } = item
      const yes = matches === undefined || matches({ type, time, data: structuredClone(data), duration })
      if (typeof yes !== 'boolean') {
        if (typeof yes?.then === 'function') Promise.resolve(yes).catch(() => {})
        throw new TypeError('Cancellation predicate must return a boolean')
      }
      if (yes) selected.add(item)
    }
    let kept = 0
    for (const item of queue) if (!selected.has(item)) queue[kept++] = item
    queue.length = kept
    return selected.size
  }

  function end(id, time) {
    const event = active.get(id)
    if (!event) return false
    const index = queue.findIndex(item => item.finish?.id === id)
    if (index < 0) return false
    queue.splice(index, 1)
    finish({ ...event, end: time })
    return true
  }

  function scheduledId(rule, type, time, data) {
    if (time !== lastTime) {
      counts.clear()
      occurrenceIds?.clear()
      lastTime = time
    }
    // Reserve an identity even for a rejected attempt. Keep only the current ties.
    if (rule.occurrenceKey) {
      const key = rule.occurrenceKey({ type, time, data: structuredClone(data) })
      if (key !== undefined) {
        if (!validKey(key)) {
          throw new TypeError(type + '.occurrenceKey must return a nonempty string, safe integer or undefined')
        }
        const id = 'key/' + JSON.stringify([time, type, key])
        occurrenceIds ??= new Set()
        if (occurrenceIds.has(id)) {
          throw new Error('Duplicate occurrenceKey ' + JSON.stringify(key) + ' for ' + type + ' at ' + time)
        }
        occurrenceIds.add(id)
        return id
      }
    }
    const index = counts.get(type) ?? 0
    counts.set(type, index + 1)
    return time + '/' + index + '/' + type
  }

  function start({ time, type, data, duration: override, id: assignedId }, decide) {
    const rule = rules.get(type)
    const id = assignedId ?? scheduledId(rule, type, time, data)
    const cooldown = rule.cooldown
    const previous = lastStart.get(type)
    const keyed = typeof cooldown === 'object'
    if (!keyed && previous !== undefined && time - previous < cooldown) {
      decide?.(time, type, id, 'cooldown')
      return
    }
    if (rule.chance < 1 && draw(seed, id, 'chance') >= rule.chance) {
      decide?.(time, type, id, 'chance')
      return
    }
    // Only accepted start/end hooks and the planner can write to living state.
    if (data === undefined) {
      data = rule.data ? structuredClone(rule.data(candidate(time, id))) : null
    }
    let key
    if (keyed) {
      key = cooldown.by({ type, time, data: structuredClone(data) })
      if (!validKey(key)) throw new TypeError(type + '.cooldown.by must return a nonempty string or safe integer')
      const at = previous?.keys.get(key)
      if (at !== undefined && time - at < cooldown.every) {
        decide?.(time, type, id, 'keyedCooldown')
        return
      }
    }
    if (rule.when) {
      const allowed = select(rule.when, time, id, data)
      if (typeof allowed !== 'boolean') throw new TypeError(type + '.when must return a boolean')
      if (!allowed) {
        decide?.(time, type, id, 'when')
        return
      }
    }
    const duration = override ?? (typeof rule.duration === 'function'
      ? select(rule.duration, time, id, data)
      : sample(rule.duration, seed, id, 'duration'))
    if (!Number.isSafeInteger(duration) || duration < 0) {
      throw new RangeError(type + '.duration must return a nonnegative safe integer')
    }
    const event = { id, type, start: time, end: time + duration, data }
    if (!Number.isSafeInteger(event.end)) throw new RangeError(type + '.duration gives an unsafe finish time')
    if (keyed) {
      const keys = previous?.keys ?? new Map()
      keys.set(key, time)
      lastStart.set(type, { latest: time, keys })
    } else lastStart.set(type, time)
    rule.start?.({ ...context(time, ['start', id]), event: structuredClone(event),
      after: scheduler(time, 1), cancel, end: target => end(target, time) })
    if (duration > 0) {
      active.set(id, event)
      enqueue({ time: event.end, finish: event })
    }
    decide?.(time, type, id, 'accepted')
    return event
  }

  function finish(event) {
    active.delete(event.id)
    const onEnd = rules.get(event.type).end
    if (!onEnd) return
    let available = true
    function handoff(type, data, duration) {
      if (!available) throw new Error('Use handoff once inside the end hook')
      if (event.end === event.start) throw new RangeError('A handoff requires positive elapsed time')
      available = false
      scheduler(event.end, 0, event)(type, 0, data, duration)
    }
    try {
      onEnd({ ...context(event.end, ['end', event.id]), event: structuredClone(event),
        after: scheduler(event.end, 1), handoff })
    } finally { available = false }
  }

  function advance(until, { record, slice, matches, decide, steps = 0 } = {}) {
    while (true) {
      const next = queue[0]
      const deed = journal.deeds[applied]
      const time = Math.min(nextDay, next?.time ?? Infinity, deed?.time ?? Infinity)
      if (time > until) return { done: true, steps, time: until }
      if (steps === slice) return { done: false, steps, time }
      if (++steps > maxSteps) {
        throw new RangeError('Replay exceeded maxSteps. Check the epoch and recurring rules or raise maxSteps.')
      }
      if (next?.time === time && next.finish) {
        finish(queue.shift().finish)
      } else if (time === nextDay) {
        nextDay += dayLength
        beginDay(time)
      } else {
        // Ends, planning, ordinary starts, then deeds in their recorded order.
        // Keep the journal separate so new input can follow a same-day save.
        const scheduled = next?.time === time
        if (!scheduled) applied++
        const event = start(scheduled ? queue.shift() : structuredClone(deed), decide)
        if (event) {
          if (matches?.(event)) return { done: true, steps, time, event }
          record?.(event)
        }
      }
    }
  }
  // All scheduled starts at the sampled time ran. Additional deeds have
  // independent IDs, as do their handoffs, so tie counters can restart empty.
  const capture = () => structuredClone({ state, active, lastStart, queue, nextDay, applied })
  return { advance, capture, visible, snapshot: time => structuredClone({ state, active: visible(time) }) }
}
