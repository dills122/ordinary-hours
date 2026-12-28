import { choices, draw } from './random.js'

function sample(value, seed, id, key) {
  if (!Array.isArray(value)) return value
  const [lo, hi] = value
  return lo + Math.floor(draw(seed, id, key) * (hi - lo + 1))
}

// A cursor holds only the living state and unfinished work. No frame or day log.
export function cursor({ seed, epoch, origin, dayLength, clock, rules, plan, maxSteps }, resume) {
  const state = resume ? resume.state : structuredClone(origin)
  const active = resume?.active ?? new Map()
  const lastStart = resume?.lastStart ?? new Map()
  const queue = resume?.queue ?? []
  const counts = new Map()
  const daily = [...rules].filter(([, rule]) => rule.at !== undefined)
  let nextDay = resume?.nextDay ?? (plan || daily.length ? epoch : Infinity)
  let lastTime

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

  function scheduler(time, minDelay) {
    return (type, delay, data, duration) => {
      if (!rules.has(type)) throw new Error('Unknown rule ' + type)
      if (!Number.isSafeInteger(delay) || delay < minDelay) throw new RangeError('Invalid delay for ' + type)
      if (duration !== undefined && (!Number.isSafeInteger(duration) || duration < 0)) {
        throw new RangeError('Invalid duration for ' + type)
      }
      enqueue({ type, time: time + delay, data: structuredClone(data), duration })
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

  function start({ time, type, data, duration: override }) {
    const rule = rules.get(type)
    if (time !== lastTime) counts.clear()
    lastTime = time
    const index = counts.get(type) ?? 0
    counts.set(type, index + 1)
    const id = time + '/' + index + '/' + type
    if (lastStart.has(type) && time - lastStart.get(type) < rule.cooldown) return
    if (rule.chance < 1 && draw(seed, id, 'chance') >= rule.chance) return
    // Only accepted start/end hooks and the planner can write to living state.
    const candidate = () => ({ ...context(time, ['start', id]), state: structuredClone(state) })
    if (data === undefined) {
      data = rule.data ? structuredClone(rule.data(candidate())) : null
    }
    if (rule.when) {
      const allowed = rule.when({ ...candidate(), data: structuredClone(data) })
      if (typeof allowed !== 'boolean') throw new TypeError(type + '.when must return a boolean')
      if (!allowed) return
    }
    const duration = override ?? sample(rule.duration, seed, id, 'duration')
    const event = { id, type, start: time, end: time + duration, data }
    lastStart.set(type, time)
    rule.start?.({ ...context(time, ['start', id]), event: structuredClone(event), after: scheduler(time, 1) })
    if (duration > 0) {
      active.set(id, event)
      enqueue({ time: event.end, finish: event })
    }
    return event
  }

  function finish(event) {
    active.delete(event.id)
    rules.get(event.type).end?.({
      ...context(event.end, ['end', event.id]), event: structuredClone(event), after: scheduler(event.end, 1)
    })
  }

  function advance(until, record, slice, findType) {
    let steps = 0
    while (true) {
      const next = queue[0]
      const time = Math.min(nextDay, next?.time ?? Infinity)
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
        const event = start(queue.shift())
        if (event) {
          if (event.type === findType) return { done: true, steps, time, event }
          record?.(event)
        }
      }
    }
  }
  // Only expose completed samples. All future starts are strictly later, so
  // counts and lastTime (the ID counters for ties) restart empty on restore.
  const capture = () => structuredClone({ state, active, lastStart, queue, nextDay })
  return { advance, capture, snapshot: time => structuredClone({ state, active: visible(time) }) }
}
