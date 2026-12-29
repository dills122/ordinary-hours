import { createWorld, recurring, DAY, MINUTE } from '../src/index.js'

const interval = 4 * MINUTE
const departures = recurring({ every: interval })
const schedule = {
  seed: 'Depot',
  plan({ after }) {
    for (const offset of departures) after('dispatch', offset)
  }
}
const dispatch = {
  duration: interval,
  data: ({ pick }) => pick('route', ['North', 'South', 'East', 'West'])
}

// The running count depends on yesterday. Resume it from a recent save.
export const depot = {
  ...schedule, epoch: 0, initial: { sent: 0 },
  checkpoints: { key: 'depot', revision: '1' },
  rules: { dispatch: { ...dispatch, start({ state }) { state.sent++ } } }
}

// If only the current route matters, each fixed day stands alone. No trip
// extends past midnight and the route draw depends on the absolute start ID.
export function nearbyDispatches() {
  const days = new Map()
  return {
    get size() { return days.size },
    active(time) {
      const day = Math.floor(time / DAY)
      for (const key of days.keys()) if (Math.abs(day - key) > 1) days.delete(key)
      if (!days.has(day)) {
        days.set(day, createWorld({ ...schedule, epoch: day * DAY, rules: { dispatch } }))
      }
      return days.get(day).at(time).active
    }
  }
}
