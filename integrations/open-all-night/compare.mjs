// Read both checkouts as independent ES module trees.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

async function load(root) {
  const source = file => import(pathToFileURL(resolve(root, 'src', file + '.js')))
  return { ...await source('town'), ...await source('almanac'), ...await source('plan') }
}
const [before, after] = process.argv.slice(2)
if (!before || !after) throw Error('Pass baseline and adapted repository directories')
const a = await load(before), b = await load(after)
const { DAY, START } = a
const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const check = (x, y, label) => assert.equal(digest(x), digest(y), label)
let histories = 0, moments = 0, days = 0

for (const [town, seed] of [['Kittisea', ''], ['Eelby', '0-aaaaa'], ['Codmouth', '4r-k3f9x']]) {
  const x = a.theTown(town, seed), y = b.theTown(town, seed)
  a.forgetPlans()
  b.forgetPlans()
  for (let n = x.opened; n < x.opened + 365; n++) {
    check(x.day(n), y.day(n), town + ' day ' + n)
    histories++
  }
  check(x.log, y.log, town + ' story log')
  for (const offset of [0, 1, 4, 26, 90, 174, 270, 364, 3]) {
    const n = x.opened + offset
    check(a.plan(n), b.plan(n), town + ' plan ' + n)
    days++
    const times = [0, 1, ...Array.from({ length: 95 }, (_, i) => (i + 1) * DAY / 96),
      DAY - 1, 137.5, 0]
    for (const ms of times) {
      const t = n * DAY + START + ms
      const original = a.now(t), adapted = b.now(t)
      check([original.tracks, original.cups], [adapted.tracks, adapted.cups], town + ' at ' + t)
      moments++
    }
  }
  console.log(town, 'matched')
}
console.log({ histories, days, moments })
