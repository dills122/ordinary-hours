import { pathToFileURL } from 'node:url'
import * as source from '../src/index.js'
import { compare } from './compare.mjs'

const { DAY, HOUR, MINUTE } = source
const seed = 'Farwell', noon = 12 * HOUR

export function farwell(names = ['Ada', 'Bea']) {
  return {
    world: {
      seed, epoch: 0, dayLength: DAY, checkpoints: { key: 'cafe', revision: '1' },
      initial: { served: 0 },
      plan({ after }) {
        for (const who of names) after('lunch', noon, { who })
      },
      rules: { lunch: {
        duration: [12 * MINUTE, 50 * MINUTE],
        end({ state }) { state.served++ }
      } },
      signals: ({ dayProgress }) => ({ daylight: dayProgress })
    },
    times: [noon, noon + MINUTE, DAY - 1, DAY, DAY + noon, noon, noon],
    history: {
      seed, key: 'town', revision: '1', keep: 2,
      initial: () => ({ lunches: 0 }),
      step(state, day) {
        state.lunches += names.length
        return { day, lunches: state.lunches }
      }
    },
    days: [4, 5, 6, 0, 7]
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const previous = await import('ordinary-hours-alpha7')
  const candidate = { ...source, version: 'checkout' }
  const fixture = farwell()
  if (process.argv.includes('--edit')) {
    candidate.createWorld = () => source.createWorld(farwell(['Cal', 'Ada', 'Bea']).world)
    // Compare existing guests by name before comparing their positions in the list.
    fixture.visible = ({ frame }) => ({
      durationMs: Object.fromEntries(frame.active.map(e => [e.data.who, e.end - e.start]))
    })
  }
  try {
    console.log(compare({ ...previous, version: 'alpha.7' }, candidate, fixture))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
