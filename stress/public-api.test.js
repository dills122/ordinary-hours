import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkPublicApi, declarations } from '../tools/public-api.mjs'

test('declaration comments and layout can change without hiding a change in overload order', () => {
  const first = "export function pick(key: 'day'): number"
  const second = 'export function pick(key: string): string'
  const expected = declarations(first + '\n' + second)
  assert.equal(declarations(`/** First overload. */
    export function pick( key : "day" ) : number;
    ${second}; // fallback`), expected)
  assert.notEqual(declarations(second + '\n' + first), expected)
  assert.throws(() => declarations('export function broken('), SyntaxError)
})

// Use a fresh module URL for each mutation, even if the previous candidate
// imported successfully. Never edit the checkout or its build products.
async function candidate(t) {
  const root = await mkdtemp(join(tmpdir(), 'ordinary-hours-api-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const path of ['package.json', 'src', 'dist', 'tools/compare.mjs', 'tools/compare.d.mts', 'tools/outcomes.mjs']) {
    await cp(path, join(root, path), { recursive: true })
  }
  return root
}

test('release version and npm channel can change without moving the API baseline', async t => {
  const root = await candidate(t)
  const path = join(root, 'package.json')
  const manifest = JSON.parse(await readFile(path, 'utf8'))
  for (const [version, tag] of [['1.0.0-rc.1', 'next'], ['1.0.0', 'latest']]) {
    manifest.version = version
    manifest.publishConfig.tag = tag
    await writeFile(path, JSON.stringify(manifest))
    await checkPublicApi(root)
  }
})

const changed = /Public API changed at api\/1\.x\.md/
for (const [label, file, edit, error] of [
  ['removed export', 'src/helpers.js', () => 'export {}', changed],
  ['narrower parameter', 'src/helpers.d.ts', ts => ts.replace('now: number', 'now: 0'), changed],
  ['new fallback for a Node-only import', 'package.json', json => {
    const manifest = JSON.parse(json)
    manifest.exports['./testing'].default = manifest.exports['./testing'].node
    return JSON.stringify(manifest)
  }, changed],
  ['extra module export', 'dist/ordinary-hours.js', js => js + '\nexport const extra = 0', /Kit differs/],
  ['detached classic alias', 'dist/living-timeline.global.js',
    js => js + '\nLivingTimeline = { ...OrdinaryHours }', /must alias both names/],
  ['untyped classic global', 'dist/ordinary-hours.global.d.ts', () => 'declare var OrdinaryHours: any', changed]
]) {
  test('the candidate check detects ' + label, async t => {
    const root = await candidate(t)
    const path = join(root, file)
    await writeFile(path, edit(await readFile(path, 'utf8')))
    await assert.rejects(checkPublicApi(root), error)
  })
}
