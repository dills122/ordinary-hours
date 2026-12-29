import { isDeepStrictEqual, parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compare } from 'ordinary-hours/testing'
import { pair } from '../../tools/outcomes.mjs'
import { checkout, json, paintings, stage } from './sources.mjs'
import { gallery } from './galleries.mjs'
import { standalone } from './standalone.mjs'

function inputs({ world, times, days, clock, notes }) {
  return { seed: world.seed, epoch: world.epoch, times, days, clock, notes }
}

function unwrap(result) {
  if (result.status === 'rejected') throw result.reason
  return result.value
}

// Check setup on both sides. An identical host crash is a failure with its
// own category, even if neither side gets as far as the first frame.
export async function probe(load, versions) {
  try {
    const setup = await Promise.allSettled(versions.map(async version => load(version)))
    const [a, b] = pair('Host setup', () => unwrap(setup[0]), () => unwrap(setup[1]))
    if (!isDeepStrictEqual(inputs(a), inputs(b))) throw new Error('Host inputs differ')
    if (!a.times.some((t, i) => i && t < a.times[i - 1])) throw new Error('Missing rewind')
    const result = compare(a, b, a)
    return { status: result.passed.includes('visible') ? 'matched' : 'no-visible-output',
      inputs: inputs(a), ...result }
  } catch (error) {
    return { status: error.code ?? 'difference', error: error.message }
  }
}

function candidate() {
  const source = new URL('../../src/', import.meta.url)
  const hash = createHash('sha256')
  for (const file of readdirSync(source).filter(f => f.endsWith('.js')).sort()) {
    hash.update(file).update(readFileSync(new URL(file, source)))
  }
  return { version: json(new URL('../../package.json', import.meta.url)).version, source: hash.digest('hex') }
}

async function run({ only, sources }) {
  const selected = paintings.filter(({ id, repo }) => !only || id === only || repo === only)
  if (!selected.length) throw new Error('Unknown painting or repository ' + only)
  const directory = mkdtempSync(join(tmpdir(), 'ordinary-hours-paintings-'))
  const baseline = { version: '0.3.0-alpha.7', entry: import.meta.resolve('ordinary-hours-alpha7') }
  const current = { version: 'candidate', entry: import.meta.resolve('ordinary-hours') }
  const results = []
  const sourcesByRepo = new Map()
  try {
    for (const item of selected) {
      const { id, repo, scene } = item
      if (!sourcesByRepo.has(repo)) {
        try {
          sourcesByRepo.set(repo, checkout(item, directory, sources && resolve(sources)))
        } catch (error) {
          console.error(repo, error.message)
          sourcesByRepo.set(repo, null)
        }
      }
      if (!sourcesByRepo.get(repo)) {
        const failed = { status: 'source-unavailable', error: 'See checkout or dependency install log' }
        results.push({ ...item, upgrade: failed, rollback: failed })
        continue
      }
      const adapter = repo === scene ? standalone : gallery
      async function load({ version, entry }) {
        const root = mkdtempSync(join(directory, 'host-'))
        stage(sourcesByRepo.get(repo), root, entry)
        const runtime = await import(entry)
        return { version, ...await adapter({ ...item, root, runtime, version }) }
      }
      // Use fresh modules in both directions, even for hosts with private
      // caches. Rollback loads saves created by the candidate into alpha.7.
      const upgrade = await probe(load, [baseline, current])
      const rollback = await probe(load, [current, baseline])
      results.push({ ...item, upgrade, rollback })
      console.error(id, upgrade.status, rollback.status)
    }
    return { baseline: baseline.version, candidate: candidate(), results }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { only: { type: 'string' }, sources: { type: 'string' } } })
  const report = await run(values)
  console.log(JSON.stringify(report, null, 2))
  if (report.results.some(row => row.upgrade.status !== 'matched' || row.rollback.status !== 'matched')) {
    process.exitCode = 1
  }
}
