// Create a portable copy that can run straight from disk, even without a server.
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = file => new URL(file, import.meta.url)
const read = file => readFile(here(file), 'utf8')

export async function standalone() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(here('play.js'))],
    bundle: true, write: false, target: 'es2022', minify: true
  })
  const css = await read('style.css')
  const license = await read('../../LICENSE')
  return (await read('index.html'))
    .replace('<html lang="en">', () => '<html lang="en">\n<!--\n' + license + '-->')
    .replace('<link rel="stylesheet" href="./style.css">', () => '<style>' + css + '</style>')
    .replace('<script type="module" src="./play.js"></script>', () => '<script>' + outputFiles[0].text + '</script>')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await mkdir(here('../../dist/'), { recursive: true })
  await writeFile(here('../../dist/little-harbour.html'), await standalone())
  console.log('Open dist/little-harbour.html in a browser.')
}
