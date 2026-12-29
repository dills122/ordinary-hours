import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkRepository } from './release.mjs'
import { checkPublicApi } from './public-api.mjs'
import { checkGuideLinks, guideExamples, guides } from './author-guide.mjs'
import { providerMatrix } from './consumer-matrix.mjs'

// Build first, then exercise exactly the files a package consumer receives.
// The scratch project has no access to the checkout's node_modules.
const dir = await mkdtemp(join(tmpdir(), 'ordinary-hours-pack-'))
const run = (args, cwd = dir) => execFileSync(process.execPath, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
})
const npm = [process.env.npm_execpath, '--cache', join(dir, 'cache'), '--offline', '--ignore-scripts']
const pack = cwd => join(dir, run([...npm, 'pack', '--silent', '--pack-destination', dir], cwd).trim())
const install = [...npm, 'install', '--engine-strict', '--no-audit', '--no-fund', '--package-lock=true']
try {
  const { name, version } = JSON.parse(await readFile('package.json', 'utf8'))
  assert.equal(name, 'ordinary-hours')
  const archive = process.argv[2] ? resolve(process.argv[2]) : pack(process.cwd())
  const files = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split(/\r?\n/)
    .map(file => file.replace(/^package\//, ''))
  for (const path of ['src/index.js', 'src/index.d.ts', 'src/helpers.js', 'src/helpers.d.ts',
    'dist/ordinary-hours.global.js',
    'dist/ordinary-hours.global.d.ts', 'dist/living-timeline.global.d.ts',
    'dist/ordinary-hours.js', 'dist/ordinary-hours.d.ts', 'dist/living-timeline.global.js',
    'dist/living-timeline.js', 'dist/living-timeline.d.ts', 'dist/world.js', 'dist/index.html', 'dist/README.md',
    'examples/after-hours.js', 'examples/post-office.js', 'LICENSE', 'README.md', 'CHANGELOG.md', ...guides]) {
    assert.ok(files.includes(path), 'Missing ' + path)
  }
  const testing = ['tools/compare.mjs', 'tools/compare.d.mts', 'tools/outcomes.mjs']
  for (const path of testing) assert.ok(files.includes(path), 'Missing ' + path)
  for (const path of files) {
    if (testing.includes(path) || guides.includes(path)) continue
    assert.match(path, /^(src\/|dist\/|examples\/|LICENSE$|package\.json$|README\.md$|CHANGELOG\.md$|TESTING\.md$)/)
  }
  await writeFile(join(dir, 'package.json'), '{"private":true,"type":"module"}')
  const root = join(dir, 'node_modules', name)
  // Repack the pinned release locally. The consumer always imports the real
  // package name, with a new Node process on each side of the lockfile change.
  await copyFile('tools/upgrade-consumer.mjs', join(dir, 'upgrade.mjs'))
  run([...install, pack(resolve('node_modules/ordinary-hours-alpha4'))])
  assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, '0.3.0-alpha.4')
  const old = JSON.parse(run(['upgrade.mjs']))
  run([...install, archive])
  run([...npm, 'ci', '--no-audit', '--no-fund'])
  assert.deepEqual(JSON.parse(run(['upgrade.mjs', JSON.stringify(old.point)])), old)
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  checkRepository(metadata)
  await checkPublicApi(root)
  await checkGuideLinks(root)
  const examples = await guideExamples(root)
  // Run the original JS and compile the starter a second time as strict TS.
  const typed = []
  for (const { name, source, lang, expected } of examples) {
    if (lang === 'js') {
      await writeFile(join(dir, name + '.mjs'), source)
      assert.equal(run([name + '.mjs']).trim(), expected, name)
    }
    if (lang === 'ts' || name === 'ferry') {
      await writeFile(join(dir, name + '.mts'), source)
      typed.push(name + '.mts')
    }
  }
  assert.equal(metadata.name, name)
  assert.equal(metadata.version, version)
  assert.ok(!metadata.private)
  assert.deepEqual(Object.keys(metadata.dependencies ?? {}), [])
  assert.deepEqual(await readFile(join(root, 'dist/LICENSE')), await readFile(join(root, 'LICENSE')))
  assert.deepEqual(await readFile(join(root, 'dist/README.md')), await readFile('jam/README.md'))
  for (const ext of ['.js', '.global.js', '.d.ts']) {
    const built = await readFile(join(root, 'dist/ordinary-hours' + ext), 'utf8')
    assert.equal(built, await readFile(join(root, 'dist/living-timeline' + ext), 'utf8'))
    if (ext === '.d.ts') assert.equal(built, await readFile(join(root, 'src/index.d.ts'), 'utf8'))
  }
  await copyFile('tools/consumer.mts', join(dir, 'consumer.mts'))
  await copyFile('tools/consumer-providers.mts', join(dir, 'consumer-providers.mts'))
  await copyFile('tools/consumer-kit.mts', join(dir, 'consumer-kit.mts'))
  // Mirror a pinned npm alias without contacting the registry.
  await cp('node_modules/ordinary-hours-alpha7', join(dir, 'node_modules/ordinary-hours-pinned'), { recursive: true })
  await copyFile('tools/consumer-testing.mjs', join(dir, 'consumer-testing.mjs'))
  await copyFile('tools/consumer-comparison.mts', join(dir, 'consumer-comparison.mts'))
  run(['consumer-testing.mjs'])
  await cp(join(root, 'dist'), join(dir, 'kit'), { recursive: true })
  const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'))
  const strict = [tsc, '--strict', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess',
    '--verbatimModuleSyntax', '--target', 'ES2022']
  const portable = [...strict, '--lib', 'ES2022']
  try {
    run([...strict, '--lib', 'ES2022,DOM', '--module', 'NodeNext', '--noEmitOnError', ...typed])
    run([...portable, '--module', 'NodeNext', '--noEmitOnError',
      'consumer.mts', 'consumer-comparison.mts', 'consumer-providers.mts'])
    // Strict mode alone must reject explicit undefined as well as missing providers.
    await writeFile(join(dir, 'matrix.mts'), providerMatrix(false))
    run([tsc, '--strict', '--target', 'ES2022', '--lib', 'ES2022', '--module', 'NodeNext',
      '--noEmit', 'consumer-providers.mts', 'matrix.mts'])
    await writeFile(join(dir, 'matrix.mts'), providerMatrix(true))
    run([...portable, '--module', 'ESNext', '--moduleResolution', 'bundler', '--noEmit',
      'consumer.mts', 'consumer-kit.mts', 'consumer-comparison.mts', 'consumer-providers.mts', 'matrix.mts'])
  } catch (error) {
    console.error(error.stdout)
    throw error
  }
  for (const { name, expected } of examples) {
    if (typed.includes(name + '.mts')) assert.equal(run([name + '.mjs']).trim(), expected, name)
  }
  run(['consumer.mjs'])
  run(['consumer-providers.mjs'])
  run(['consumer-comparison.mjs'])
  // Give the same consumer a private copy with two incompatible edits. Verify
  // the compiler catches both even if someone approves a new API report.
  const source = await readFile(join(root, 'src/index.d.ts'), 'utf8')
  const broken = source.replace('export const HOUR: number', '').replace('at(time?: number)', 'at(time?: 0)')
  await writeFile(join(dir, 'broken.d.ts'), broken)
  const consumer = await readFile(join(dir, 'consumer.mts'), 'utf8')
  await writeFile(join(dir, 'probe.mts'), consumer.replace("from 'ordinary-hours'", "from './broken.js'"))
  assert.throws(() => run([...portable, '--module', 'NodeNext', '--noEmit', 'probe.mts']), error => {
    assert.match(error.stdout, /TS2305: .*HOUR/)
    assert.match(error.stdout, /TS2345: .*parameter of type '0/)
    return true
  })
  console.log('Public API, guide links,', examples.length, 'examples and compiler regression probes passed.')
  console.log(name, version, files.length, 'files. Offline alpha.4 upgrade, clean install, declarations and runtime passed.')
} finally {
  await rm(dir, { recursive: true, force: true })
}
