import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Build first, then exercise exactly the files a package consumer receives.
// The scratch project has no access to the checkout's node_modules.
const dir = await mkdtemp(join(tmpdir(), 'living-timeline-pack-'))
const run = (args, cwd = dir) => execFileSync(process.execPath, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
})
const npm = [process.env.npm_execpath, '--cache', join(dir, 'cache'), '--offline', '--ignore-scripts']
try {
  const [pack] = JSON.parse(run([...npm, 'pack', '--json', '--pack-destination', dir], process.cwd()))
  const files = pack.files.map(f => f.path)
  for (const path of ['src/index.js', 'src/index.d.ts', 'dist/living-timeline.global.js',
    'dist/living-timeline.js', 'dist/living-timeline.d.ts', 'dist/world.js', 'dist/index.html',
    'examples/after-hours.js', 'LICENSE', 'README.md', 'CHANGELOG.md']) {
    assert.ok(files.includes(path), 'Missing ' + path)
  }
  for (const path of files) {
    assert.match(path, /^(src\/|dist\/|examples\/|LICENSE$|package\.json$|README\.md$|CHANGELOG\.md$|TESTING\.md$)/)
  }
  await writeFile(join(dir, 'package.json'), '{"private":true,"type":"module"}')
  run([...npm, 'install', '--no-audit', '--no-fund', './' + pack.filename])
  const root = join(dir, 'node_modules', 'living-timeline')
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  assert.equal(metadata.name, 'living-timeline')
  assert.equal(metadata.version, pack.version)
  assert.ok(!metadata.private)
  assert.deepEqual(Object.keys(metadata.dependencies ?? {}), [])
  assert.equal(await readFile(join(root, 'src/index.d.ts'), 'utf8'), await readFile(join(root, 'dist/living-timeline.d.ts'), 'utf8'))
  await copyFile('tools/consumer.mts', join(dir, 'consumer.mts'))
  const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'))
  try {
    run([tsc, '--strict', '--target', 'ES2022', '--module', 'NodeNext', '--noEmitOnError', 'consumer.mts'])
  } catch (error) {
    console.error(error.stdout)
    throw error
  }
  run(['consumer.mjs'])
  console.log(pack.filename, pack.size, 'bytes,', files.length, 'files. Offline install, declarations and runtime passed.')
} finally {
  await rm(dir, { recursive: true, force: true })
}
