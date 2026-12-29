import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const gallery = Array.from({ length: 10 }, (_, i) => 'e' + String(i + 1).padStart(2, '0'))
const scenes = {
  'living-paintings': gallery,
  'living-paintings-claude': gallery,
  'people-watching': ['cafe', 'courtyard', 'diner', 'market', 'marrakech', 'station']
}

const pins = {
  'capitol-park': '66d45002e19859a8c79e06a4d11ef52ef26af03c',
  'library-street': '9c9b328c8625a577ddedcce175cba8ce4df87ac8',
  'living-paintings-claude': '45f97b247bc30daf025302ef4a31bc4533d77682',
  'living-paintings': 'b8055039026d7aed27bbfe81611cd0784ce3fac3',
  'open-all-night': '38cb897ebdb2580ab3c2dd7e1b98d9061e32504f',
  'people-watching': 'c5f55838dbb2110d3bdaf0fe5d2f0f4c002bb488'
}

export const paintings = Object.entries(pins).flatMap(([repo, revision]) =>
  (scenes[repo] ?? [repo]).map(scene => ({
    repo, revision, scene, id: scene === repo ? repo : repo + '/' + scene
  })))

export const json = file => JSON.parse(readFileSync(file, 'utf8'))

// Check out just code and data from exact commits. A supplied working tree may
// have local edits, so use only its Git objects and never run in that tree.
export function checkout({ repo, revision }, directory, sources) {
  const git = (...args) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' })
  const source = join(directory, repo)
  if (sources) {
    mkdirSync(source)
    const tree = join(sources, repo)
    const files = git('-C', tree, 'ls-tree', '-rz', '--name-only', revision)
      .split('\0').filter(file => /\.(?:[cm]?js|json)$/.test(file))
    const archive = execFileSync('git', ['-C', tree, 'archive', revision, '--', ...files],
      { maxBuffer: 32 * 1024 * 1024 })
    execFileSync('tar', ['-xf', '-', '-C', source], { input: archive })
  } else {
    git('init', '--quiet', repo)
    git('-C', repo, 'remote', 'add', 'origin', 'https://github.com/dills122/' + repo + '.git')
    git('-C', repo, 'fetch', '--quiet', '--depth=1', '--filter=blob:none', 'origin', revision)
    git('-C', repo, 'sparse-checkout', 'set', '--no-cone', '*.js', '*.json', '*.mjs', '*.cjs')
    git('-C', repo, 'checkout', '--quiet', '--detach', revision)
  }
  const pkg = json(join(source, 'package.json'))
  if (pkg.dependencies['ordinary-hours'] !== '0.3.0-alpha.7') throw new Error('Unexpected engine pin in ' + repo)
  if (repo === 'open-all-night') {
    // Its town math imports Three. Use the host's own lockfile in the temporary
    // parent so every isolated copy resolves the same dependency.
    for (const file of ['package.json', 'package-lock.json']) cpSync(join(source, file), join(directory, file))
    execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'], {
      cwd: directory, stdio: ['ignore', 'ignore', 'inherit']
    })
  }
  return source
}

export function stage(source, root, entry) {
  cpSync(source, root, { recursive: true, filter: file => basename(file) !== '.git' })
  const modules = join(root, 'node_modules')
  mkdirSync(modules)
  // Use the installed alpha.7 alias or this checkout. The published example
  // and candidate must never resolve to the same nested host installation.
  const target = fileURLToPath(new URL('../', entry))
  const pkg = json(join(target, 'package.json'))
  if (pkg.name !== 'ordinary-hours') throw new Error('Unexpected runtime')
  const alias = join(modules, 'ordinary-hours')
  mkdirSync(alias)
  writeFileSync(join(alias, 'package.json'), JSON.stringify({ type: 'module', exports: './index.js' }))
  writeFileSync(join(alias, 'index.js'), 'export * from ' + JSON.stringify(entry) + '\n')
  if (basename(source) === 'living-paintings') {
    writeFileSync(join(root, 'engine/living-timeline.js'), "export * from 'ordinary-hours'\n")
  }
}
