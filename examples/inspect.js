import { garden, relay } from './worlds.js'

const [name = 'garden', seed = 'Flint', date = '2026-01-04T22:00:00Z'] = process.argv.slice(2)
const make = new Map([['garden', garden], ['relay', relay]]).get(name)
const time = date === 'now' ? Date.now() : /Z$/.test(date) ? Date.parse(date) : NaN
if (!make || !Number.isFinite(time)) {
  console.error('Usage: node examples/inspect.js [garden|relay] [seed] [ISO time in UTC ending in Z, or now]')
  process.exitCode = 1
} else {
  console.log(JSON.stringify(make(seed).at(time), null, 2))
}
