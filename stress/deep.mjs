import { spawnSync } from 'node:child_process'

// Give each seed its own Node processes and fast-check shrink history.
const runs = Number(process.env.FC_RUNS ?? 1000)
if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('Use a positive integer FC_RUNS')
if (process.env.FC_SEED || process.env.FC_PATH || process.env.FC_REPLAY_PATH) {
  throw new Error('Use test:generated or a single test file for a specific seed or replay path')
}
for (const seed of [424242, -179127, 987654321]) {
  console.log('FC_SEED=' + seed, 'FC_RUNS=' + runs, 'npm run test:generated')
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'test:generated'], {
    env: { ...process.env, FC_SEED: String(seed), FC_RUNS: String(runs) }, stdio: 'inherit'
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
