import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const runner = fileURLToPath(new URL('../stress/deep.mjs', import.meta.url))

// Exercise the real process boundary without recursively running the full suite.
function run(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ordinary-hours-deep-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = join(dir, 'npm.cjs')
  writeFileSync(cli, `
    if (process.argv.slice(2).join(' ') !== 'run test:generated') process.exit(2)
    const { FC_SEED, FC_RUNS, FAIL_SEED } = process.env
    console.log('child', FC_SEED, FC_RUNS)
    if (FC_SEED === FAIL_SEED) process.exitCode = 7
  `)
  const { status, stdout, stderr } = spawnSync(process.execPath, [runner], {
    env: { npm_execpath: cli, ...options }, encoding: 'utf8'
  })
  return { status, stdout, stderr, children: stdout.match(/^child .+$/gm) ?? [] }
}

test('deep runs keep the local seeds and rotate all three for each workflow run', t => {
  const local = run(t)
  assert.equal(local.status, 0, local.stderr)
  assert.deepEqual(local.children, ['child 424242 1000', 'child -179127 1000', 'child 987654321 1000'])
  const weekly = run(t, { DEEP_ROTATION: '7' })
  assert.equal(weekly.status, 0, weekly.stderr)
  assert.deepEqual(weekly.children, ['child 424249 1000', 'child -179120 1000', 'child 987654328 1000'])
  assert.match(weekly.stdout, /FC_SEED=-179120 FC_RUNS=1000 npm run test:generated/)
})

test('a manual seed repeats just that run, including zero and negative seeds', t => {
  for (const seed of ['0', '-2147483648']) {
    const result = run(t, { DEEP_ROTATION: '8', DEEP_SEED: seed, FC_RUNS: '10' })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.children, ['child ' + seed + ' 10'])
  }
})

test('deep runs reject invalid inputs before launching a child', t => {
  for (const options of [
    { DEEP_SEED: '1\n2' }, { DEEP_SEED: '2147483648' }, { DEEP_SEED: '1.5' },
    { DEEP_ROTATION: '-2' }, { FC_RUNS: '0' }, { FC_PATH: '0:2' }
  ]) {
    const result = run(t, options)
    assert.equal(result.status, 1, result.stderr)
    assert.deepEqual(result.children, [])
  }
})

test('the runner stops at the failing seed and propagates its exit status', t => {
  const result = run(t, { DEEP_ROTATION: '7', FAIL_SEED: '-179120' })
  assert.equal(result.status, 7, result.stderr)
  assert.deepEqual(result.children, ['child 424249 1000', 'child -179120 1000'])
})
