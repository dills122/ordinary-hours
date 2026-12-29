import { pathToFileURL } from 'node:url'
import { createWorld, createHistory, DAY } from '../src/index.js'
import { compare } from './compare.mjs'

// The clock supplies the day. Only the host knows who's on the sidewalk.
export function diner() {
  const seed = 'Juniper'
  return {
    world: { seed, epoch: 0, checkpoints: { key: 'diner', revision: '1' } },
    times: [0, 399, 400, DAY - 1, DAY, DAY + 400, 399],
    history: {
      seed, key: 'sidewalk', revision: '1', keep: 1,
      initial: () => ({ queue: ['Ada', 'Bea', 'Cal'] }),
      step({ queue }, day) {
        const cast = queue.slice(0, 2)
        queue.push(queue.shift())
        return { day, cast }
      }
    },
    days: [0, 1, 0]
  }
}

// This host holds the opening pose when its 400 ms lookback precedes the
// story. The strict variant reproduces a host which rejects that lookup.
export function pedestrians({ strict = false } = {}) {
  function position(time, lane) {
    if (strict && time < 0) throw new RangeError('Movement before story at ' + time)
    return (lane * 50 + Math.floor(Math.max(0, time) / 100)) % 100
  }
  return ({ time, record }) => record.cast.map((who, lane) => ({
    who, x: position(time, lane), previousX: position(time - 400, lane)
  }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const strict = process.argv.includes('--shared')
  const missing = process.argv.includes('--missing'), moved = process.argv.includes('--moved')
  const before = { createWorld, createHistory, version: 'before', visible: pedestrians({ strict }) }
  const draw = pedestrians({ strict })
  const after = { createWorld, createHistory, version: 'after', visible(sample) {
    const people = draw(sample)
    if (sample.time === 400 && missing) people.pop()
    if (sample.time === 400 && moved) people[0].x++
    return people
  } }
  try {
    console.log(compare(before, after, diner()))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
