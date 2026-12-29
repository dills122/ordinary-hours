import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// npm pack supplies normalized package metadata. Keep tag and file names safe
// to pass between jobs, and require an exact changelog section for this version.
export function releasePlan(archive, tag, changelog, registry, eventName) {
  const { name, version, filename, integrity } = archive
  assert.equal(name, 'ordinary-hours')
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/)
  assert.equal(tag, 'v' + version, 'Tag must match the package version')
  assert.equal(filename, name + '-' + version + '.tgz')
  const section = changelog
    .split(/^## +/m)
    .slice(1)
    .find((s) => s.split(/\s/)[0] === version)
  assert.ok(section?.split('\n').slice(1).join('\n').trim(), 'Missing changelog entry for ' + version)
  // The first rehearsal has no registry entry. An alpha-only package can lack latest.
  if (registry === null) {
    assert.notEqual(eventName, 'push', 'Register the first npm version before pushing a tag. See RELEASING.md.')
  } else {
    assert.equal(registry.name, name, 'Unexpected npm registry response')
    assert.ok(registry.versions && registry['dist-tags'], 'Incomplete npm registry response')
  }
  const existing = registry?.versions[version]
  if (existing) {
    assert.equal(existing.dist.integrity, integrity, 'The npm archive differs from this release')
  }
  const channel = version.includes('-') ? 'next' : 'latest'
  const current = registry?.['dist-tags'].latest
  if (!existing && channel === 'latest' && current) {
    assert.match(current, /^\d+\.\d+\.\d+$/)
    assert.ok(
      version.localeCompare(current, 'en', { numeric: true }) > 0,
      'Refusing to roll back latest'
    )
  }
  return { filename, channel, publish: !existing, notes: '## ' + section.trim() + '\n' }
}

export function checkRepository(manifest) {
  const project = 'https://github.com/dills122/ordinary-hours'
  assert.equal(manifest.repository.url, 'git+' + project + '.git', 'Unexpected npm source repository')
  assert.equal(manifest.homepage, project, 'Unexpected npm homepage')
}

async function prepare() {
  const [file, tag, directory] = process.argv.slice(2)
  const [archive] = JSON.parse(readFileSync(file, 'utf8'))
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  checkRepository(manifest)
  assert.equal(archive.version, manifest.version)
  const response = await fetch('https://registry.npmjs.org/ordinary-hours', {
    signal: AbortSignal.timeout(15000),
  })
  assert.ok(response.status === 200 || response.status === 404, 'Could not verify the npm package')
  const { filename, channel, publish, notes } = releasePlan(
    archive,
    tag,
    readFileSync('CHANGELOG.md', 'utf8'),
    response.status === 404 ? null : await response.json(),
    process.env.GITHUB_EVENT_NAME
  )
  const bytes = readFileSync(join(directory, filename))
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
  assert.equal(integrity, archive.integrity, 'The archive changed after packing')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(directory, 'notes.md'), notes)
  console.log(
    tag,
    filename,
    channel,
    publish ? 'new version' : 'identical version already on npm',
    integrity
  )
  if (process.env.GITHUB_OUTPUT) {
    for (const [key, value] of Object.entries({ filename, channel, publish, sha256, integrity })) {
      appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n')
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await prepare()
}
