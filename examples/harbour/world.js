import { createWorld, DAY, HOUR, MINUTE } from '../../src/index.js'

export const defaults = { seed: 'Driftwood', interval: 3, fog: 'Auto', flocks: 6 }
export const crossing = 90 * MINUTE

// A single day on a clock starting at midnight. All the decisions live here.
// The renderer can be replaced without changing a single crossing.
export function harbour({ seed, interval, fog, flocks }) {
  return createWorld({
    seed, epoch: 0,
    initial: ({ pick, random }) => ({
      hull: pick('hull', ['vermilion', 'teal', 'ochre', 'blue']),
      landscape: Math.floor(random('landscape') * 65536),
      crossings: 0
    }),
    plan({ after, random, pick }) {
      // Schedule fog first so a departure at exactly the same instant sees it.
      const mist = (start, duration) => after('fog', start, null, duration)
      if (fog === 'Dense') mist(0, DAY)
      if (fog === 'Auto') {
        const morning = 4 * HOUR + Math.floor(random('mist') * 90) * MINUTE
        mist(morning, 150 * MINUTE)
        if (random('bank') < 0.6) mist(12 * HOUR, 80 * MINUTE)
      }
      after('light', 0, null, 6 * HOUR)
      after('light', 18 * HOUR, null, 6 * HOUR)
      for (let hour = 6; hour <= 21; hour += interval) after('ferry', hour * HOUR)
      // Pick without replacement so every flock has a clickable time slot.
      // Named draws keep earlier flocks fixed when another one is added.
      const slots = Array.from({ length: 11 }, (_, i) => (6 * 60 + i * 66) * MINUTE)
      for (let i = 0; i < flocks; i++) {
        const start = i === 0 ? 18 * HOUR + 20 * MINUTE : pick('start/' + i, slots)
        if (i > 0) slots.splice(slots.indexOf(start), 1)
        after('gulls', start, { count: 4 + Math.floor(random('birds/' + i) * 4) }, HOUR)
      }
    },
    rules: {
      fog: {}, light: {}, gulls: {},
      ferry: {
        duration: crossing,
        when: ({ active }) => !active.some(event => event.type === 'fog'),
        end({ state }) { state.crossings++ }
      }
    },
    signals({ active, dayProgress }) {
      const foggy = active.some(event => event.type === 'fog')
      return {
        foggy,
        beacon: active.some(event => event.type === 'light'),
        hour: dayProgress * 24
      }
    }
  })
}

// Inspect a private replay. A 'when' rejection has no event or end time.
export function timetable(world) {
  const trips = world.events(0, DAY)
  const cancelled = world.trace(0, DAY).entries
    .filter(event => event.type === 'ferry' && event.outcome === 'when')
    .map(({ time }) => ({ type: 'ferry', start: time, end: time + crossing, cancelled: true }))
  return [...trips, ...cancelled].sort((a, b) => a.start - b.start)
}
