import { createWorld, recurring, DAY, HOUR, MINUTE } from '../src/index.js'

const width = 3 * MINUTE

// Each independent plan owns starts in [epoch, epoch + width). A visit can
// outlive its plan, so keep older starts for up to the longest possible visit.
export function rollingVisits({ seed, longest, plan }) {
  if (!seed || !Number.isSafeInteger(longest) || longest < 0 || longest > DAY) {
    throw new RangeError('Supply a seed and a maximum visit length from zero to one day')
  }
  const cache = new Map()
  function ownedPlan({ after, ...context }) {
    return plan({ ...context, after(type, delay, data, duration) {
      if (delay >= width) throw new RangeError('Plan each start in its own three-minute interval')
      if (duration > longest) throw new RangeError('Visit exceeds declared length')
      after(type, delay, data, duration)
    } })
  }
  function startsAt(epoch) {
    if (!cache.has(epoch)) {
      const world = createWorld({ seed, epoch, dayLength: width, rules: { visit: {} }, plan: ownedPlan })
      cache.set(epoch, world.events(epoch, epoch + width))
    }
    return cache.get(epoch)
  }
  return {
    get size() { return cache.size },
    at(from) {
      if (!Number.isSafeInteger(from) || Math.abs(from) > Number.MAX_SAFE_INTEGER - DAY - width) {
        throw new RangeError('Expected a timestamp with room for the surrounding plans')
      }
      const to = from + width
      const first = Math.floor((from - longest) / width) * width
      for (const key of cache.keys()) if (key < first || key >= to) cache.delete(key)
      const starts = [], active = []
      for (let epoch = first; epoch < to; epoch += width) {
        for (const e of startsAt(epoch)) {
          if (e.start >= from && e.start < to) starts.push(e)
          if (e.start <= from && e.end > from) {
            active.push({ ...e, progress: (from - e.start) / (e.end - e.start) })
          }
        }
      }
      return structuredClone({ from, to, starts, active })
    }
  }
}

export function joinStarts(left, right) {
  if (right.from < left.from || right.from > left.to) throw new RangeError('Expected ordered, connected views')
  return left.starts.concat(right.starts.filter(e => e.start >= left.to))
}

// The host supplies both midnights. Scan real instants so the local clock
// naturally skips spring gaps and labels both occurrences of a repeated time.
export function detroitDepartures(seed, start, end) {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Detroit', hourCycle: 'h23', hour: '2-digit', minute: '2-digit'
  })
  const dayLength = end - start
  if (![23, 24, 25].includes(dayLength / HOUR) ||
      ![start, end].every(t => t % MINUTE === 0 && clock.format(t) === '00:00')) {
    throw new RangeError('Expected consecutive Detroit midnights')
  }
  const world = createWorld({
    seed, epoch: start, dayLength, rules: { depart: {} },
    plan({ after }) {
      for (const offset of recurring({ every: 30 * MINUTE, until: dayLength })) {
        const label = clock.format(start + offset)
        if (label === '01:30' || label === '02:30') after('depart', offset, label)
      }
    }
  })
  return world.events(start, end)
}
