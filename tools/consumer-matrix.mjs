// The second column says whether an empty object would be missing a field.
// Keep these expectations independent of the conditional types under test.
const shapes = [
  ['{}', false],
  ['object', false],
  ['Record<string, number>', false],
  ['{ a?: number }', false],
  ['{ a: number } | { b?: string }', false],
  ['{ a: number }', true],
  ['{ a: undefined }', true],
  ['{ a: number } | { b: number }', true],
  ['readonly [number, string]', true],
  ['{ readonly nested: { x?: string } }', true]
]

// Compile all pairs against the installed package. Each negative case must
// produce a diagnostic, and the matching complete definitions must compile.
export function providerMatrix(exact) {
  const lines = ["import { createWorld, openWorld, type WorldOptions, type OpenWorldOptions } from 'ordinary-hours'"]
  for (const [i, [shape]] of shapes.entries()) lines.push(`declare const v${i}: ${shape}`)
  const accepts = (required, value) => {
    if (value === 'undefined') return !exact && !required
    return value !== '' || !required
  }
  for (const [i, [, needsState]] of shapes.entries()) {
    for (const [j, [, needsSignals]] of shapes.entries()) {
      const types = `<typeof v${i}, typeof v${j}>`
      for (const initial of ['', 'undefined', `v${i}`, `() => v${i}`]) {
        for (const signals of ['', 'undefined', `() => v${j}`]) {
          const valid = accepts(needsState, initial) && accepts(needsSignals, signals)
          const fields = [initial && 'initial: ' + initial, signals && 'signals: ' + signals].filter(Boolean).join(', ')
          const world = `{ epoch: 0, ${fields} }`
          const visit = `{ checkpoints: { key: 'a', revision: '1' }, backstory: 0, ${fields} }`
          const id = lines.length
          for (const example of [
            `createWorld${types}(${world})`,
            `openWorld${types}(${visit})`,
            `const w${id}: WorldOptions${types} = ${world}`,
            `const o${id}: OpenWorldOptions${types} = ${visit}`
          ]) {
            if (!valid) lines.push('// @ts-expect-error missing or undefined provider')
            lines.push(example)
          }
        }
      }
    }
  }
  return lines.join('\n')
}
