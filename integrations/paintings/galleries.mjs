import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DAY, HOUR } from 'ordinary-hours'
import { worldTime } from 'ordinary-hours/helpers'

const load = (root, file) => import(pathToFileURL(join(root, file)))

// Replay the authoring review's seven elapsed times. People Watching shifts
// the viewer clock before scaling, so give the original host the raw instant.
function checkClock(jam, manifest, epoch) {
  const { speed, utcOffset } = manifest
  const offsets = utcOffset === undefined ? [0] : [-8, 0, 5.5]
  for (const offset of offsets) {
    const shift = (offset - (utcOffset ?? 0)) * HOUR
    for (const elapsed of [0, 1, 999, 60_000, DAY - 1, DAY, 365 * DAY]) {
      const wall = epoch + elapsed - shift
      const expected = jam.worldTime(manifest, wall, offset)
      const actual = worldTime({ epoch, speed }, wall + shift)
      if (actual !== expected) {
        throw new Error(`clock mismatch at ${wall} offset ${offset}, expected ${expected}, observed ${actual}`)
      }
    }
  }
}

export async function gallery({ repo, scene, root, runtime, version }) {
  // Living Paintings keeps the original alpha.1 judging files beside the
  // alpha.7 upgrade. Follow the upgrade's stage.py manifest selection.
  const upgrade = repo === 'living-paintings'
  const folder = join(root, 'scenes', scene)
  const manifestDir = upgrade ? join(root, 'upgrade/proofs', scene) : folder
  const manifest = JSON.parse(await readFile(join(manifestDir, 'manifest.json'), 'utf8'))
  const jam = await load(root, upgrade ? 'upgrade/jam/runtime.js' : 'jam/runtime.js')
  if (manifest.id !== scene || manifest.engine !== jam.version) throw new Error('Scene manifest mismatch')
  const module = await load(folder, 'world.js')
  const epoch = Date.parse(manifest.epoch)
  if (version === 'candidate') checkClock(jam, manifest, epoch)
  const checkpoints = { key: repo + '/' + scene, revision: '1' }
  const world = { seed: manifest.seed, epoch, checkpoints }
  if (repo === 'people-watching') {
    const { dice } = await load(root, 'jam/people.js')
    return people(runtime, jam, manifest, module, world, dice)
  }

  const [before, during, after] = manifest.reviewUTC.map(Date.parse)
  const scaled = jam.worldTime(manifest, epoch + runtime.MINUTE)
  const boundary = epoch + runtime.DAY
  return {
    world,
    times: [scaled, epoch, boundary - 1, boundary, before, during, after, before, during],
    createWorld: () => jam.buildWorld(manifest, { ...module.default, checkpoints }),
    visible: ({ frame }) => frame.signals,
    clock: manifest.speed + '× from UTC epoch, reviewUTC in world time',
    notes: 'Renderer signals, no pixels. ' + (upgrade ? 'Upgrade checkpoints.' : 'Test-only checkpoints.')
  }
}

// People Watching hides the two saves inside buildWorld. Bind the same host
// callbacks separately so compare() can resume both at the first visible frame.
function people(runtime, jam, manifest, module, world, dice) {
  const { seed, epoch } = world
  const { days, ...timeline } = module.default
  const history = { key: 'living-paintings/' + manifest.id, seed, revision: days.revision ?? '1', keep: 40 }
  const local = time => jam.localTime(manifest, time)
  function createHistory() {
    const story = runtime.createHistory({
      ...history,
      initial: () => days.initial({ random: dice(seed + '/start') }),
      step: (state, day) => days.step(state, day, {
        random: dice(seed + '/day/' + day), local: local(epoch + day * runtime.DAY)
      })
    })
    return {
      at: day => ({ today: story.at(day), yesterday: day > 0 ? story.at(day - 1) : undefined }),
      save: story.save, restore: story.restore
    }
  }
  const at = (day, time) => jam.instant(manifest, day, time)
  const boundary = epoch + runtime.DAY
  const lunch = at(0, '12:00')
  return {
    world, history,
    createWorld: () => runtime.createWorld({ ...timeline, ...world }),
    createHistory,
    times: [lunch, epoch, boundary - 1, boundary, at(3, '18:30'), at(41, '09:30'), lunch, boundary],
    days: [0, 1, 3, 41, 0, 1],
    visible({ frame, record, time }) {
      // The host's walk check uses these fields. Some cast members also
      // contain private path functions, which cannot travel in a snapshot.
      return module.cast({ ...frame, ...record, local: local(time) })
        .map(({ id, x, y, edge }) => ({ id, x, y, edge }))
    },
    clock: 'Story day starts at ' + manifest.dayStart + ':00, viewer matches UTC offset ' + manifest.utcOffset,
    notes: 'Cast IDs, positions and edges, no pixels. Test-only world checkpoints and host daily history.'
  }
}
