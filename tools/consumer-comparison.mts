import * as pinned from 'ordinary-hours-pinned'
import * as current from 'ordinary-hours'
import { compare, type ComparisonReport } from 'ordinary-hours/testing'

const before = { ...pinned, version: 'alpha.7' }
const after = { ...current, version: 'candidate' }
const seed = 'Pier'
const world = {
  seed, epoch: 0, initial: { count: 2 }, signals: () => ({ open: true }),
  checkpoints: { key: 'pier', revision: '1' }
}
const times = [0, 1] as const
const report: ComparisonReport = compare(before, after, {
  world, times,
  history: {
    seed, key: 'dock', revision: '1', initial: () => ({ boats: 3 }),
    step(state, day) { return { visitors: state.boats + day } }
  },
  days: [0, 1],
  visible({ time, day, frame, record }) {
    // @ts-expect-error inferred history records have no count field
    if (false) return record.count
    // @ts-expect-error state is inferred from the world
    if (false) return frame.state.missing
    return frame.signals.open ? frame.state.count + record.visitors + day + time : 0
  }
})
if (!report.empty.includes('logs') || report.counts.restoredVisible !== times.length) {
  throw new Error('Expected restored visible output on a quiet timeline')
}
compare(before, after, {
  world, times,
  visible(sample) {
    // @ts-expect-error world-only samples have no history
    if (false) return sample.record.visitors
    return sample.frame.state.count
  }
})
compare(before, after, {
  history: { seed, key: 'dock', revision: '1', initial: () => ({}), step: (_, day) => [day] },
  days: [0],
  visible(sample) {
    // @ts-expect-error history-only samples have no frame
    if (false) return sample.frame.state.count
    return sample.record.map(day => day + 1)
  }
})
if (false) {
  // @ts-expect-error a typed comparison cannot assume absent initial state
  compare<{ count: number }, {}, unknown>(before, after, { world: { seed, epoch: 0 }, times })
  // @ts-expect-error a typed comparison cannot assume absent signals
  compare<{}, { open: boolean }, unknown>(before, after, { world: { seed, epoch: 0 }, times })
  // @ts-expect-error comparison worlds require a stable seed
  compare(before, after, { world: { epoch: 0 }, times })
  // @ts-expect-error world comparisons require timestamps
  compare(before, after, { world })
  // @ts-expect-error testing stays outside the main entry point
  current.compare(before, after, { world, times })
}
