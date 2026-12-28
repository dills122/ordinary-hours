import fc from 'fast-check'

const seed = Number(process.env.FC_SEED ?? 20261228)
const numRuns = Number(process.env.FC_RUNS ?? 300)
if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(numRuns) || numRuns < 1) {
  throw new Error('Use integer FC_SEED and positive integer FC_RUNS')
}

// fast-check reports the seed, shrunk input and path on failure.
export function check(property) {
  return fc.assert(property, { seed, numRuns, path: process.env.FC_PATH ?? '' })
}

export const names = fc.oneof(
  fc.string({ minLength: 1, maxLength: 24, unit: 'grapheme' }),
  fc.constantFrom('🌌', '__proto__', 'a/b:0', '0', 'é', 'e\u0301', 'a\u0000b', 'constructor')
)
