import { createWorld, DAY, MINUTE } from '../src/index.js'

// A resident's list repeats every fixed day. Only the first start must fit
// inside that day. A step can finish after midnight or even start there.
export function itinerary(residents) {
  const starts = []
  for (const { who, at, steps } of residents) {
    if (!Number.isSafeInteger(at) || at < 0 || at >= DAY) throw new RangeError('Start outside the day')
    let offset = at
    for (const { type, duration } of steps) {
      if (!Number.isSafeInteger(duration) || duration < 1) throw new RangeError('Expected a positive duration')
      if (duration > DAY - (offset - at)) throw new RangeError('List overlaps the next day’s plan')
      starts.push({ who, type, offset, duration })
      offset += duration
    }
  }
  return ({ after, day, time }) => {
    for (const { who, type, offset, duration } of starts) {
      if (!Number.isSafeInteger(time + offset + duration)) throw new RangeError('Activity end would overflow')
      after(type, offset, { who, planDay: day }, duration)
    }
  }
}

const steps = [
  { type: 'walk', duration: 10 * MINUTE },
  { type: 'stop', duration: 10 * MINUTE },
  { type: 'supper', duration: 20 * MINUTE }
]
const neighbours = ['Ada', 'Bea'].map(who => ({ who, at: DAY - 15 * MINUTE, steps }))
const occurrenceKey = ({ data }) => data.who

export function lateSupper(seed, plan = itinerary(neighbours)) {
  return createWorld({
    seed, epoch: 0, plan, checkpoints: { key: 'supper', revision: '1' },
    initial: { plates: [] },
    rules: {
      walk: { occurrenceKey },
      stop: { occurrenceKey, when: ({ data }) => data.planDay % 2 === 0 },
      supper: {
        occurrenceKey,
        start({ state, event, pick }) {
          state.plates.push({ id: event.id, who: event.data.who, dish: pick('dish', ['pie', 'soup', 'stew']) })
        },
        end({ state, event }) {
          state.plates = state.plates.filter(plate => plate.id !== event.id)
        }
      },
      leave: { start({ event, end }) { end(event.data) } }
    }
  })
}
