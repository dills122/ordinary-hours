import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
await mkdir('dist', { recursive: true })
const options = {
  entryPoints: ['src/index.js'], platform: 'browser', target: 'es2022', bundle: true,
  minify: true, banner: { js: '/*! Ordinary Hours ' + version + ' | MIT | Copyright (c) 2026 Dylan Steele */' }
}
await build({ ...options, format: 'esm', outfile: 'dist/ordinary-hours.js' })
await build({ ...options, format: 'iife', globalName: 'OrdinaryHours', outfile: 'dist/ordinary-hours.global.js',
  footer: { js: 'var LivingTimeline = OrdinaryHours;' } })
await copyFile('src/index.d.ts', 'dist/ordinary-hours.d.ts')
// Each alias also works as a standalone file in an existing jam entry.
for (const ext of ['.js', '.global.js', '.d.ts']) {
  await copyFile('dist/ordinary-hours' + ext, 'dist/living-timeline' + ext)
}
// Keep classic-script globals opt-in and reuse the matching module's types.
for (const [name, global] of [['ordinary-hours', 'OrdinaryHours'], ['living-timeline', 'LivingTimeline']]) {
  await writeFile('dist/' + name + '.global.d.ts',
    `declare var ${global}: typeof import('./${name}.js')\n`)
}
await copyFile('LICENSE', 'dist/LICENSE')
await copyFile('jam/README.md', 'dist/README.md')
await copyFile('jam/index.html', 'dist/index.html')
await copyFile('jam/world.js', 'dist/world.js')
