import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'

export const guides = ['docs/api.md', 'docs/cookbook.md', 'docs/troubleshooting.md']

// Check the inline links and ATX headings used in the shipped guides. Resolve
// links to main against the checkout so even a new PR can be tested offline.
export async function checkGuideLinks(root) {
  const main = 'https://github.com/dills122/ordinary-hours/blob/main/'
  const prose = async path => (await readFile(path, 'utf8')).replace(/^```[^\n]*\n[^]*?^```\s*$/gm, '')
  for (const file of ['README.md', 'CHANGELOG.md', 'TESTING.md', 'dist/README.md', ...guides]) {
    const source = resolve(root, file)
    for (const [, href] of (await prose(source)).matchAll(/\]\(([^)\s]+)\)/g)) {
      const repo = href.startsWith(main)
      if (!repo && href.startsWith('https://')) continue
      const [target, fragment] = (repo ? href.slice(main.length) : href).split('#')
      const base = repo ? process.cwd() : dirname(source)
      const path = target ? resolve(base, decodeURIComponent(target)) : source
      const location = file + ' → ' + href
      assert.ok(path.startsWith(resolve(repo ? '.' : root) + sep), location)
      const text = await prose(path).catch(error => { throw new Error(location, { cause: error }) })
      if (fragment) {
        const headings = [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, title]) =>
          title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-'))
        assert.ok(headings.includes(decodeURIComponent(fragment)), location)
      }
    }
  }
}

export async function readmeExample(root, heading) {
  const text = (await readFile(join(root, 'README.md'), 'utf8')).replaceAll('\r\n', '\n')
  const section = text.split('### ' + heading + '\n')[1]?.split('\n##')[0]
  const source = section?.match(/^```js\n([^]*?)^```$/m)?.[1]
  assert.ok(source, 'Missing example under ' + heading)
  return source
}

export async function guideExamples(root) {
  const ferry = await readmeExample(root, 'First painting')
  const cookbook = (await readFile(join(root, 'docs/cookbook.md'), 'utf8')).replaceAll('\r\n', '\n')
  const recipes = [...cookbook.matchAll(/^```(js|ts)\n([^]*?)^```$/gm)].map(([, lang, source], index) => {
    const name = 'recipe-' + (index + 1)
    const expected = source.trimEnd().match(/^\/\/ => (.+)$/m)?.[1]
    assert.ok(expected, name + ' needs an expected output')
    return { name, lang, source, expected }
  })
  assert.ok(recipes.some(r => r.lang === 'ts') && recipes.filter(r => r.lang === 'js').length >= 4,
    'Missing JavaScript or TypeScript recipes')
  return [{ name: 'ferry', lang: 'js', source: ferry, expected: 'Day · blue ferry 50% across' }, ...recipes]
}
