import { garden, relay } from './worlds.js'
import { HOUR } from '../src/index.js'

const [name = 'garden', seed = 'Flint', date = '2026-01-04T22:00:00Z', flag, hours, extra] = process.argv.slice(2)
const make = new Map([['garden', garden], ['relay', relay]]).get(name)
const time = date === 'now' ? Date.now() : /Z$/.test(date) ? Date.parse(date) : NaN
const horizon = Number(hours) * HOUR
if (!make || !Number.isFinite(time) || extra !== undefined ||
    (flag !== undefined && (flag !== '--trace' || !Number.isSafeInteger(horizon) || horizon < 1))) {
  console.error('Usage: node examples/inspect.js [garden|relay] [seed] [ISO time in UTC ending in Z, or now] [--trace hours]')
  process.exitCode = 1
} else if (flag) {
  const { active, entries, truncated } = make(seed).trace(time, time + horizon)
  const accepted = entries.filter(e => e.outcome === 'accepted')
  console.log(JSON.stringify({
    from: time, to: time + horizon,
    ongoing: active.filter(e => e.start < time),
    startingNow: accepted.filter(e => e.time === time),
    upcoming: accepted.filter(e => e.time > time),
    rejected: entries.filter(e => e.outcome !== 'accepted'),
    truncated
  }, null, 2))
} else {
  console.log(JSON.stringify(make(seed).at(time), null, 2))
}
