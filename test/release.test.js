import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkRepository, releasePlan } from '../tools/release.mjs'

const name = 'ordinary-hours'
const alpha = '0.3.0-alpha.4'
const integrity = 'sha512-tested'
const pkg = (version = alpha) => ({ name, version, filename: name + '-' + version + '.tgz', integrity })
const registry = (tags = {}, versions = {}) => ({ name, versions, 'dist-tags': tags })
const notes = '# Releases\n\n## ' + alpha + ' · Ordinary Hours\n\nA new name.\n\n## 0.3.0-alpha.3\nOlder.'
const plan = metadata => releasePlan(pkg(), 'v' + alpha, notes, metadata)

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('both release jobs require the canonical repository and ignore deleted tags', () => {
  const workflow = read('.github/workflows/release.yml')
  const guard = "github.repository == 'dills122/ordinary-hours' && !github.event.deleted"
  for (const job of ['verify', 'prepare']) {
    const block = workflow.split('\n  ' + job + ':\n')[1]?.split(/\n  [\w-]+:\n/)[0]
    assert.equal(block?.match(/^    if: (.+)$/m)?.[1], guard, job)
  }
})

test('the release manifest, lockfile and notes describe the same Ordinary Hours package', () => {
  const manifest = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  checkRepository(manifest)
  for (const repo of ['dills122/living-timeline', 'someone/ordinary-hours']) {
    const repository = { url: 'git+https://github.com/' + repo + '.git' }
    assert.throws(() => checkRepository({ ...manifest, repository }), /source repository/)
  }
  assert.equal(manifest.name, name)
  assert.equal(lock.version, manifest.version)
  assert.equal(lock.packages[''].version, manifest.version)
  const archive = pkg(manifest.version)
  const tag = 'v' + manifest.version
  const rehearsal = releasePlan(archive, tag, read('CHANGELOG.md'), registry(), 'workflow_dispatch')
  assert.deepEqual(releasePlan(archive, tag, read('CHANGELOG.md'), registry(), 'push'), rehearsal)
  assert.equal(rehearsal.channel, manifest.publishConfig.tag)
})

test('the install guide pins the package and offline kit for this release', () => {
  const { version, homepage } = JSON.parse(read('package.json'))
  const guide = read('README.md')
  assert.ok(guide.split('\n').includes('npm install --save-exact ordinary-hours@' + version),
    'Update the exact npm install command')
  const kit = 'ordinary-hours-jam-kit-v' + version + '.zip'
  assert.ok(guide.includes(homepage + '/releases/download/v' + version + '/' + kit),
    'Update the versioned jam kit link')
})

test('a missing registry entry permits rehearsal but blocks a release tag', () => {
  const missing = event => releasePlan(pkg(), 'v' + alpha, notes, null, event)
  assert.equal(missing('workflow_dispatch').channel, 'next')
  assert.throws(() => missing('push'), /Register the first npm version/)
})

test('rehearsal works before registration and with only a next tag', () => {
  for (const metadata of [null, registry({ next: '0.3.0-alpha.3' })]) {
    const result = plan(metadata)
    assert.equal(result.channel, 'next')
    assert.equal(result.publish, true)
    assert.equal(result.filename, pkg().filename)
    assert.equal(result.notes, '## ' + alpha + ' · Ordinary Hours\n\nA new name.\n')
  }
})

test('only the expected project, filename, tag and exact changelog section can be released', () => {
  for (const fields of [{ name: 'living-timeline' }, { filename: '../other.tgz' }, { version: '0.3.0/path' }]) {
    assert.throws(() => releasePlan({ ...pkg(), ...fields }, 'v' + alpha, notes, null))
  }
  assert.throws(() => releasePlan(pkg(), 'v0.3.0', notes, null), /Tag/)
  for (const invalid of [notes.replace(alpha, alpha + '1'), '## ' + alpha + '\n\n## old\nold']) {
    assert.throws(() => releasePlan(pkg(), 'v' + alpha, invalid, null), /changelog/)
  }
  assert.throws(() => plan({ name: 'other', versions: {}, 'dist-tags': {} }))
  assert.throws(() => plan({ name }))
})

test('retry only skips an existing version when the archive integrity matches', () => {
  const existing = registry({ next: alpha }, { [alpha]: { dist: { integrity } } })
  assert.equal(plan(existing).publish, false)
  existing.versions[alpha].dist.integrity = 'sha512-other'
  assert.throws(() => plan(existing), /differs/)
})

test('stable releases use latest and cannot move it backwards', () => {
  const stable = current => releasePlan(pkg('0.10.0'), 'v0.10.0', '## 0.10.0\nReady.', registry(current))
  assert.equal(stable({ latest: '0.9.0' }).channel, 'latest')
  assert.equal(stable({ next: alpha }).channel, 'latest')
  assert.throws(() => stable({ latest: '0.11.0' }), /roll back/)
})

test('a first stable release can replace the original alpha on latest', () => {
  const tags = { latest: alpha, next: '0.3.0-alpha.9' }
  for (const version of ['0.3.0', '1.0.0', '1.0.0-rc.1']) {
    const attempt = event => releasePlan(pkg(version), 'v' + version, '## ' + version + '\nReady.', registry(tags), event)
    const result = attempt('workflow_dispatch')
    assert.equal(result.channel, version === '1.0.0-rc.1' ? 'next' : 'latest')
    assert.equal(result.publish, true)
    assert.deepEqual(attempt('push'), result)
  }
  assert.deepEqual(tags, { latest: alpha, next: '0.3.0-alpha.9' })
})

test('stable promotion checks numeric precedence and rejects malformed versions', () => {
  const attempt = (version, latest) => releasePlan(pkg(version), 'v' + version,
    '## ' + version + '\nReady.', registry({ latest }))
  assert.equal(attempt('1.2.10', '1.2.10-rc.2').channel, 'latest')
  assert.equal(attempt('1.10.0', '1.9.99').channel, 'latest')
  for (const current of ['1.2.10', '1.2.11-alpha.1', '1.10.0-beta', '2.0.0']) {
    assert.throws(() => attempt('1.2.10', current), /roll back/)
  }
  for (const invalid of ['', '1.0', '1.0.0-', '1.0.0-alpha..3', '01.0.0', '1.0.0-rc.01', 'v1.0.0']) {
    assert.throws(() => attempt(invalid, alpha), /version/)
    assert.throws(() => attempt('1.0.0', invalid), /version/)
  }
})

test('the manifest must select the channel for its release version', () => {
  const manifest = JSON.parse(read('package.json'))
  for (const [version, tag] of [['1.0.0', 'latest'], ['1.0.0-rc.1', 'next']]) {
    const candidate = { ...manifest, version, publishConfig: { tag } }
    checkRepository(candidate)
    const wrong = tag === 'next' ? 'latest' : 'next'
    assert.throws(() => checkRepository({ ...candidate, publishConfig: { tag: wrong } }), /publishConfig.tag/)
    assert.throws(() => checkRepository({ ...candidate, publishConfig: {} }), /publishConfig.tag/)
  }
})
