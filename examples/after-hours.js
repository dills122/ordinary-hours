import { createWorld, DAY, HOUR, MINUTE, recurring, overnight, seasonalTransition } from '../src/index.js'

// The scene owns its clock. Here a fictional year has exactly 365 days.
const epoch = Date.UTC(2026, 0, 1)
const nights = recurring({ from: 22 * HOUR, until: DAY + 5 * HOUR, every: 3 * HOUR })
const garlands = { start: 330 * DAY, end: 8 * DAY, fadeIn: 3 * DAY, fadeOut: 2 * DAY, period: 365 * DAY }

export function afterHours(seed) {
  return createWorld({
    seed, epoch,
    rules: {
      closed: overnight(21 * HOUR, 7 * HOUR),
      watch: { duration: 5 * MINUTE }
    },
    plan({ after, day, random }) {
      for (const at of nights) {
        const delay = Math.floor(random('watch/' + at) * 10 * MINUTE)
        after('watch', at + delay, { shiftDay: day })
      }
    },
    signals: ({ time, active }) => ({
      closed: active.some(e => e.type === 'closed'),
      garlands: seasonalTransition(time - epoch, garlands)
    })
  })
}
