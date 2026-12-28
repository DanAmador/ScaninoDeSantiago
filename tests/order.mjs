// The order of versions from answers: node tests/order.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const { transformSync } = createRequire(path.join(root, 'site/package.json'))('esbuild')
const file = path.join(os.tmpdir(), `order-${process.pid}.mjs`)
fs.writeFileSync(file, transformSync(fs.readFileSync(path.join(root, 'site/src/studio/order.ts'), 'utf8'), { loader: 'ts' }).code)
const { orderOf, moved } = await import(pathToFileURL(file))
fs.rmSync(file)
let seed = 5
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
let most = 0
for (let round = 0; round < 600; round++) {
  const n = 2 + Math.floor(random() * 10)
  const ways = Array.from({ length: n }, (_, i) => 'w' + i)
  const few = round % 3 ? ways.slice(0, 5) : ways
  const worth = Object.fromEntries(ways.map((w) => [w, Math.floor(random() * n)]))
  const log = []
  const asked = { favourite: 0, others: 0, three: 0 }
  const top = (l) => Math.max(...l.map((w) => worth[w]))
  let was
  for (let o; (o = orderOf(log, ways, few)).ask; was = o.ask) {
    const { a, b, stage, left } = o.ask
    assert(a !== b && left >= 1)
    if (was?.stage === stage) assert(left < was.left, 'one question less each time')
    // Whoever stops after a stage has the favourite of all that were asked about
    if (was && was.stage !== stage) assert.equal(worth[o.tiers[0][0]], top(stage === 'others' ? few : ways), 'the favourite is right')
    const d = worth[a] - worth[b]
    log.push({ key: 'k' + log.length, a, b, win: d ? (d > 0 ? 'a' : 'b') : 'same' })
    asked[stage]++
    assert(log.length < 60)
  }
  assert(asked.favourite <= few.length - 1 && asked.favourite + asked.others <= n - 1, 'one question for each version')
  const { tiers, open } = orderOf(log, ways, few)
  assert.equal(open.length, 0)
  const three = tiers.slice(0, 3)
  assert.deepEqual(three.map((t) => new Set(t.map((w) => worth[w])).size), three.map(() => 1))
  // The best three in their order, and nothing better among the rest
  assert.deepEqual(three.map((t) => worth[t[0]]), [...new Set(Object.values(worth))].sort((a, b) => b - a).slice(0, 3))
  if (n === 10) most = Math.max(most, log.length)
  // Taking the last answer back asks the same thing again
  const last = log.at(-1); const again = orderOf(log.slice(0, -1), ways, few).ask
  assert.deepEqual([again.a, again.b].sort(), [last.a, last.b].sort())
}
const o = (log, ways = ['a', 'b', 'c']) => orderOf(log, ways)
assert.deepEqual(o([{ key: '1', order: [['c'], ['a'], ['b']] }]).tiers, [['c'], ['a'], ['b']])
assert.deepEqual(o([{ key: '1', order: [['c'], ['a'], ['b']] }, { key: '2', a: 'b', b: 'c', win: 'a' }]).tiers, [['b'], ['c'], ['a']])
assert.deepEqual(o([{ key: '1', order: [['c'], ['gone'], ['b']] }]), { ...o([{ key: '1', order: [['c'], ['b']] }]) })
assert.deepEqual(o([{ key: '1', order: [['c'], ['b']] }]).open, ['a'])
assert.deepEqual(o([], ['a']), { tiers: [], open: ['a'] })
assert.deepEqual(o([{ key: '1', a: 'a', b: 'gone', win: 'b' }]).tiers, [])
// Damaged entries are passed over
assert.deepEqual(o([null, 7, {}, { key: 'x', order: 'abc' }, { key: 'y', win: 'a' }, { key: '1', order: [['c']] }]).tiers, [['c']])
assert.deepEqual(moved([['a', 'b'], ['c']], 'c', 0), [['c'], ['a'], ['b']])
console.log('order: all fine; ten versions: 4 questions for the favourite of five, 5 more for the others, at most', most, 'with second and third place')
