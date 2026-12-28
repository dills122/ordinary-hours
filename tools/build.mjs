import { build } from 'esbuild'
import { copyFile, mkdir, readFile } from 'node:fs/promises'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
await mkdir('dist', { recursive: true })
const options = {
  entryPoints: ['src/index.js'], platform: 'browser', target: 'es2022', bundle: true,
  minify: true, banner: { js: '/*! Living Timeline ' + version + ' | MIT | Copyright (c) 2026 Dylan Steele */' }
}
await build({ ...options, format: 'esm', outfile: 'dist/living-timeline.js' })
await build({ ...options, format: 'iife', globalName: 'LivingTimeline', outfile: 'dist/living-timeline.global.js' })
await copyFile('src/index.d.ts', 'dist/living-timeline.d.ts')
await copyFile('LICENSE', 'dist/LICENSE')
await copyFile('jam/index.html', 'dist/index.html')
await copyFile('jam/world.js', 'dist/world.js')
