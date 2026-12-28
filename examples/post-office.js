// Run with node examples/post-office.js. The town's post office delivers only
// the last draft posted before the morning collection.
import { createWorld, DAY, HOUR } from '../src/index.js'

const definition = {
  seed: 'harbour', epoch: 0,
  initial: { letters: [] },
  checkpoints: { key: 'post-office', revision: '1' },
  rules: {
    post: { start({ time, event, cancel, after }) {
      const wait = 7 * HOUR - time % DAY
      cancel('deliver')
      after('deliver', wait > 0 ? wait : wait + DAY, event.data)
    } },
    deliver: { start({ state, event }) { state.letters.push(event.data) } }
  }
}

const today = createWorld(definition)
today.record('post', 'First draft', 20 * HOUR)
today.at(21 * HOUR)
const checkpoint = JSON.parse(JSON.stringify(today.save()))
today.record('post', 'See you by the pier', 22 * HOUR)

// The host persisted the last input after the checkpoint. Supply the full log.
const resumed = createWorld({ ...definition, checkpoint, deeds: today.deeds })
resumed.at(22 * HOUR)
const updated = createWorld({ ...definition, checkpoints: { key: 'post-office', revision: '2' },
  initial: { letters: [], stamps: 0 } })
const migrated = updated.migrate(resumed.save(), {
  from: '1', migrateState: old => ({ ...old, stamps: 0 })
})

console.log(migrated.time, updated.at(DAY + 7 * HOUR).state)
// 79200000 { letters: [ 'See you by the pier' ], stamps: 0 }
