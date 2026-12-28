// Executed separately from npm run check so normal CI load does not skew timings.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createWorld, DAY, HOUR, MINUTE } from 'living-timeline-alpha1'

const epoch = Date.UTC(2026, 11, 20)
const target = epoch + 21900 * DAY + 10 * MINUTE
const start = target - 10 * DAY
const options = {
  seed: 'x', epoch, initial: { n: 0 },
  plan({ after, random }) {
    for (let h = 0; h < 24; h++) {
      after('tick', h * HOUR + Math.floor(random('t' + h) * 10 * MINUTE), null, 20 * MINUTE)
    }
  },
  rules: { tick: { end({ state }) { state.n++ } } }
}
assert.throws(() => createWorld(options).at(target), /maxSteps/)
const reference = createWorld({ ...options, maxSteps: 1_200_000 })
const first = reference.at(start), expected = reference.at(target)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const js = await readFile(new URL('../dist/living-timeline.global.js', import.meta.url))
  await page.route('**/*', route => route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: js })
    : route.fulfill({ contentType: 'text/html', body: '<script src="/runtime.js"></script>' }))
  await page.goto('http://localhost:13439/')
  const read = (time, cold) => page.evaluate(async ({ epoch, time, cold }) => {
    const { openWorld, DAY, HOUR, MINUTE } = window.LivingTimeline
    const t0 = performance.now()
    const w = await openWorld({
      seed: 'x', epoch, initial: { n: 0 },
      // Do not replace the checkpoint with a closer one during the benchmark.
      checkpoints: { key: 'benchmark', revision: '1', interval: 30 * DAY },
      plan({ after, random }) {
        for (let h = 0; h < 24; h++) {
          after('tick', h * HOUR + Math.floor(random('t' + h) * 10 * MINUTE), null, 20 * MINUTE)
        }
      },
      rules: { tick: { end({ state }) { state.n++ } } }
    })
    let batches = 0
    const snapshot = cold ? await w.atAsync(time, {
      budget: 1_200_000, batchSize: 4096, onProgress() { batches++ }
    }) : w.at(time)
    const ms = performance.now() - t0
    if (cold && !(await w.flush())) throw Error('No IndexedDB checkpoint')
    return { snapshot, ms, batches, storage: w.persistence }
  }, { epoch, time, cold })
  const cold = await read(start, true)
  assert.deepEqual(cold.snapshot, first)
  console.log('First visit to create checkpoint (ms, batches)', cold.ms, cold.batches)
  const times = []
  for (let i = 0; i < 30; i++) {
    await page.reload()
    const sample = await read(target, false)
    assert.equal(sample.storage, 'indexeddb')
    assert.deepEqual(sample.snapshot, expected)
    times.push(sample.ms)
  }
  times.sort((a, b) => a - b)
  const p95 = times[Math.ceil(times.length * 0.95) - 1]
  console.log({ chromium: browser.version(), runs: times.length, min: times[0],
    median: (times[14] + times[15]) / 2, p95, max: times.at(-1) })
  assert.ok(p95 < 100, '95th percentile exceeded the 100 ms target')
} finally { await browser.close() }
