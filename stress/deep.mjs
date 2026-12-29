import { spawnSync } from 'node:child_process'

// A GitHub rerun keeps its run number. A dispatch can also replay one exact seed.
function seeds() {
  const { DEEP_SEED, DEEP_ROTATION = '0' } = process.env
  if (DEEP_SEED) {
    const seed = Number(DEEP_SEED)
    if (!/^-?\d+$/.test(DEEP_SEED) || seed < -2147483648 || seed > 2147483647) {
      throw new Error('Use a signed 32-bit decimal integer for DEEP_SEED')
    }
    return [seed]
  }
  const rotation = Number(DEEP_ROTATION)
  if (!/^\d+$/.test(DEEP_ROTATION) || !Number.isSafeInteger(rotation)) {
    throw new Error('Use a nonnegative integer DEEP_ROTATION')
  }
  // Wrap in the same signed 32-bit range accepted for manual replays.
  return [424242, -179127, 987654321].map(seed => (seed + (rotation | 0)) | 0)
}

// Give each seed its own Node processes and fast-check shrink history.
const runs = Number(process.env.FC_RUNS ?? 1000)
if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('Use a positive integer FC_RUNS')
if (process.env.FC_SEED || process.env.FC_PATH || process.env.FC_REPLAY_PATH) {
  throw new Error('Use test:generated or a single test file for a specific seed or replay path')
}
const plan = seeds()
console.log('Deep seeds:', plan.join(', '), '· cases per property per seed:', runs)
for (const seed of plan) {
  console.log('FC_SEED=' + seed, 'FC_RUNS=' + runs, 'npm run test:generated')
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'test:generated'], {
    env: { ...process.env, FC_SEED: String(seed), FC_RUNS: String(runs) }, stdio: 'inherit'
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
