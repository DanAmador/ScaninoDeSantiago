// "Circle it", "Half circle", "Pass by": are the ways that come out of the few dots as round, as far and as long as was asked?
//   node tests/whole-paths.mjs
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), root = here + '/../site'
const esbuild = createRequire(root + '/package.json')('esbuild')
const none = { name: 'none', setup(b) { b.onResolve({ filter: /handles\/(history|look|parts|store)$|move\/scan$/ }, () => ({ path: 'x', namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const MOST = 3, round = (v, n = 2) => +v.toFixed(n), change = 0, pathOf = 0, wall = 0, sphere = 0, track = 0, put = 0, is = 0, targets = 0, targetOf = 0', loader: 'js' })) } }
fs.mkdirSync(here + '/data', { recursive: true })
await esbuild.build({ stdin: { contents: `export { dots } from './site/src/studio/path/whole'; export { ride } from './site/src/studio/handles/simple'; export * as THREE from 'three'`, resolveDir: here + '/..' }, outfile: here + '/data/whole.mjs', bundle: true, format: 'esm', nodePaths: [root + '/node_modules'], plugins: [none], define: { 'import.meta.env': '{}', __STUDIO__: 'true' }, logLevel: 'error' })
globalThis.document ??= { baseURI: 'http://x/' }; globalThis.matchMedia ??= () => ({ matches: false }); globalThis.location ??= { hash: '', href: 'http://x/', search: '' }
const { dots, ride, THREE } = await import(pathToFileURL(here + '/data/whole.mjs'))
let bad = 0
const ok = (what, good, x) => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, JSON.stringify(x)) }
const m = new THREE.Vector3(3, 2, -4), c = { high: (x, z) => 0.1 * x }
for (const clock of [true, false]) for (const round of [0, 90, 180, 270, 360]) {
  const s = { round, clock, high: 1.5, far: 6, start: 200 }, l = dots(c, m, s)
  const t = { in: l[0], via: l.slice(1, -1), out: l.at(-1), look: m.toArray() }
  let sum = 0, last, r = [], h = []
  for (let i = 0; i <= 400; i++) { const e = ride(t, i / 400, m.toArray()).eye, a = Math.atan2(e.x - m.x, -(e.z - m.z)); if (last !== undefined) sum += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; r.push(Math.hypot(e.x - m.x, e.z - m.z)); h.push(e.y - c.high(e.x)) }
  const deg = sum * 180 / Math.PI, [lo, hi] = [Math.min(...r), Math.max(...r)], name = `${round || 'past'}${clock ? '' : ', other way'}`
  ok(`${name}: at most five dots`, l.length <= 5 && l.length >= 2, l.length)
  if (round) { ok(`${name}: goes that far round`, Math.abs(Math.abs(deg) - round) < 2 && deg > 0 === clock, +deg.toFixed(1)); ok(`${name}: round, and as far away as asked`, lo > 6 * 0.88 && hi < 6 * 1.12, [+lo.toFixed(2), +hi.toFixed(2)]) }
  else ok('past: nearest in the middle', Math.abs(lo - 6) < 0.1 && r.indexOf(lo) > 150 && r.indexOf(lo) < 250, [+lo.toFixed(2), +hi.toFixed(2)])
  ok(`${name}: above the ground all along`, Math.min(...h) > 1, +Math.min(...h).toFixed(2))
}
// In a room: much shorter, and not through its wall.
for (const clock of [true, false]) for (const x of [99, 5.2]) {
  const l = dots({ high: () => 0 }, new THREE.Vector3(), { round: 0, clock, high: 1.5, far: 6, start: 30 }, (a, b) => b[0] < x), long = Math.hypot(l[0][0] - l[2][0], l[0][2] - l[2][2])
  ok(`past in a room${x < 9 ? ', a wall near' : ''}${clock ? '' : ', other way'}`, long < 4.5 && long > 0.5 && l.length === 3 && (x > 9 || l.every((p) => p[0] < x)), +long.toFixed(2))
}
console.log(bad ? bad + ' WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
