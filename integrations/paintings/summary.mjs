import { json } from './sources.mjs'

const { baseline, candidate, results } = json(process.argv[2])
const directions = ['upgrade', 'rollback']
const passed = results.filter(row => directions.every(key => row[key].status === 'matched'))
const hosts = new Map(results.map(({ repo, revision }) => [repo, revision]))
const summary = [
  '# Painting compatibility',
  '',
  '**' + passed.length + ' of ' + results.length + ' matched in both directions.** ' +
    'Baseline ' + baseline + '. Candidate checkout version ' + candidate.version + '.',
  '',
  'Runtime source SHA-256 `' + candidate.source + '`.',
  '',
  '| Direction | Visible samples | Event starts | Daily records | Restores | Restored visible samples |',
  '| --- | ---: | ---: | ---: | ---: | ---: |'
]
for (const key of directions) {
  const counts = ['visible', 'events', 'records', 'restores', 'restoredVisible']
    .map(field => results.reduce((sum, row) => sum + (row[key].counts?.[field] ?? 0), 0))
  summary.push('| ' + [key, ...counts].join(' | ') + ' |')
}

summary.push('', 'These are sampled scene data comparisons. Pixel rendering and audio are outside this pass.',
  'Counts include completed probes. Empty logs and unsupported saves are listed separately below.', '',
  '| Painting | Seed | Clock | Upgrade | Rollback | Coverage gaps |', '| --- | --- | --- | --- | --- | --- |')
for (const { id, upgrade, rollback } of results) {
  const inputs = upgrade.inputs ?? rollback.inputs
  const gaps = new Set([upgrade, rollback].flatMap(report => [
    ...(report.unsupported ?? []).map(name => name + ' unavailable'),
    ...(report.empty ?? []).map(name => 'empty ' + name)
  ]))
  summary.push('| ' + [id, inputs?.seed ?? '—', inputs?.clock ?? '—', upgrade.status, rollback.status,
    [...gaps].join(', ') || '—'].map(value => value.replaceAll('|', '&#124;')).join(' | ') + ' |')
}
summary.push('', '## Source revisions', '')
for (const [repo, revision] of hosts) {
  summary.push('- [' + repo + ' @ ' + revision.slice(0, 10) + '](https://github.com/dills122/' + repo + '/tree/' + revision + ')')
}
console.log(summary.join('\n'))
