import { createWorld, DAY, HOUR, MINUTE } from '../src/index.js'

export const epoch = Date.UTC(2026, 0, 1)

// Rule-driven. A shower can set off a chain lasting several nights.
export function garden(seed) {
  return createWorld({
    seed, epoch,
    initial: ({ pick }) => ({
      variety: pick('flower', ['evening primrose', 'desert lily', 'sand verbena']),
      blooms: 0, lastRain: null
    }),
    rules: {
      rain: {
        at: [3 * HOUR, 8 * HOUR], duration: [HOUR, 3 * HOUR],
        chance: 0.36, cooldown: 3 * DAY,
        end({ state, time, after }) {
          state.lastRain = time
          after('bloom', 30 * HOUR)
        }
      },
      bloom: {
        duration: [2 * DAY, 4 * DAY],
        when: ({ active }) => !active.some(e => e.type === 'bloom'),
        start({ state }) { state.blooms++ }
      },
      moths: {
        at: [20 * HOUR, 22 * HOUR], duration: [30 * MINUTE, 3 * HOUR],
        when: ({ active }) => active.some(e => e.type === 'bloom'),
        data: ({ pick }) => ({ count: pick('swarm', [2, 3, 5, 8, 13]) })
      }
    },
    signals: ({ active, dayProgress, drift }) => ({
      daylight: Math.max(0, -Math.cos(2 * Math.PI * dayProgress)),
      breeze: drift('wind', 20 * MINUTE),
      inBloom: active.some(e => e.type === 'bloom')
    })
  })
}

// Schedule-driven. Three transmitters take turns each six-hour orbit.
export function relay(seed) {
  const orbit = 6 * HOUR
  return createWorld({
    seed, epoch, dayLength: orbit,
    initial: ({ pick }) => ({
      band: pick('band', ['X', 'S', 'Ka']), packets: 0, lastSource: null
    }),
    plan({ random, after }) {
      for (const [slot, source] of ['Aster', 'Pavo', 'Io'].entries()) {
        const delay = 2 * slot * HOUR + Math.floor(random(source) * HOUR)
        const packets = 10 + Math.floor(random(source + '/load') * 90)
        after('contact', delay, { source, packets })
      }
    },
    rules: {
      interference: { at: [0, 4 * HOUR], duration: 90 * MINUTE, chance: 0.35 },
      contact: {
        duration: [5 * MINUTE, 25 * MINUTE],
        when: ({ active }) => !active.some(e => e.type === 'interference'),
        end({ state, event }) {
          state.packets += event.data.packets
          state.lastSource = event.data.source
        }
      }
    },
    signals: ({ phase, drift }) => ({
      orbit: phase(orbit),
      carrier: drift('carrier', 12 * MINUTE)
    })
  })
}
