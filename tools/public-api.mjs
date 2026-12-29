import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const baseline = new URL('../api/1.x.md', import.meta.url)

export function runtimeExports(namespace) {
  return Object.keys(namespace).sort().map(key => {
    const value = namespace[key]
    return key + ': ' + (typeof value === 'number' ? value : typeof value)
  }).join('\n')
}

// Preserve overload order and the local types used by public generics. The
// pinned printer ignores ordinary comments and most formatting differences.
const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
export function declarations(text) {
  const file = ts.createSourceFile('api.d.ts', text, ts.ScriptTarget.Latest)
  const error = file.parseDiagnostics[0]
  if (error) throw new SyntaxError(ts.flattenDiagnosticMessageText(error.messageText, '\n'))
  return printer.printFile(file).trimEnd()
}

export function apiChanges(expected, actual) {
  const labels = new Set([...Object.keys(expected), ...Object.keys(actual)])
  return [...labels].filter(key => expected[key] !== actual[key]).sort()
}

export async function publicApi(root) {
  const read = path => readFile(join(root, path), 'utf8')
  const load = async path => runtimeExports(await import(pathToFileURL(join(root, path))))
  const { name, type, main, types, exports } = JSON.parse(await read('package.json'))
  // Condition order affects resolution. Record it even for branches that the
  // current version of Node doesn't take.
  const api = { 'package.json': JSON.stringify({ name, type, main, types, exports }, null, 2) }
  for (const [subpath, entry] of Object.entries(exports)) {
    const specifier = name + subpath.slice(1)
    api[specifier] = await load(entry.node ?? entry.default)
    api[specifier + ' types'] = declarations(await read(entry.types))
  }

  for (const file of ['dist/ordinary-hours', 'dist/living-timeline']) {
    const script = file + '.global.js'
    const globals = {}
    runInNewContext(await read(script), globals, { filename: script })
    assert.deepEqual(Object.keys(globals).sort(), ['LivingTimeline', 'OrdinaryHours'], script)
    assert.equal(globals.OrdinaryHours, globals.LivingTimeline, script + ' must alias both names')
    const expected = { module: api[name], globals: api[name], types: api[name + ' types'] }
    const changes = apiChanges(expected, {
      module: await load(file + '.js'),
      globals: runtimeExports(globals.OrdinaryHours),
      types: declarations(await read(file + '.d.ts'))
    })
    assert.equal(changes.length, 0, 'Kit differs from ' + name + ' in ' + file + ' ' + changes.join(', '))
    api[file + '.js'] = 'Same as ' + name
    api[file + '.d.ts'] = 'Same as ' + name + ' types'
    api[script + ' (OrdinaryHours and LivingTimeline)'] = 'Same as ' + name
    api[file + '.global.d.ts'] = declarations(await read(file + '.global.d.ts'))
  }
  return api
}

async function report(root) {
  const sections = Object.entries(await publicApi(root)).map(([label, value]) =>
    '## ' + label + '\n\n```\n' + value + '\n```\n')
  return '# Ordinary Hours 1.x candidate API\n\n' + sections.join('\n')
}

export async function checkPublicApi(root) {
  const expected = (await readFile(baseline, 'utf8')).split(/\r?\n/)
  const actual = (await report(root)).split('\n')
  const line = expected.findIndex((text, i) => text !== actual[i])
  if (line !== -1 || expected.length !== actual.length) {
    const i = line === -1 ? expected.length : line
    throw new Error('Public API changed at api/1.x.md line ' + (i + 1) + '\n- ' +
      expected[i] + '\n+ ' + actual[i] + '\nSee docs/public-api.md before updating.')
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length === 3 && process.argv[2] === '--update') {
    await writeFile(baseline, await report(process.cwd()))
    console.log('Updated api/1.x.md. Review the diff and document migrations.')
  } else {
    assert.equal(process.argv.length, 2, 'Usage: node tools/public-api.mjs [--update]')
    await checkPublicApi(process.cwd())
    console.log('Public API matches api/1.x.md.')
  }
}
