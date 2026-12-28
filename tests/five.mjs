// The five simple parts, without a browser: what was saved before is read as them, own values win, nothing is lost.   node tests/five.mjs
import './no-browser.mjs'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), root = here + '/../site'
fs.mkdirSync(here + '/data', { recursive: true })
await createRequire(root + '/package.json')('esbuild').build({ stdin: { contents: "export * from './src/world/five'; export * from './src/studio/settings'; export { ballOf } from './src/world/setup'; export { met, outside } from './src/world/ball'; export { shownOf } from './src/world/wide'; export { laid } from './src/world/track'; export { spun, unspun } from './src/world/shift'; export { wayOf } from './src/world/setup'; export { carry } from './src/studio/carry'", resolveDir: root, loader: 'ts' }, outfile: here + '/data/five.mjs', bundle: true, format: 'esm', plugins: [{ name: 'no page', setup: (b) => { b.onResolve({ filter: /\/config$/ }, () => ({ path: 'config', namespace: 'x' })); b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({ contents: 'export const timeZoneAt = () => "UTC"' })) } }], nodePaths: [root + '/node_modules'], logLevel: 'error' })
const m = await import(pathToFileURL(here + '/data/five.mjs'))
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), near = (a, b, e = 0.03) => a.every((v, i) => Math.abs(v - b[i]) < e)
const usual = { c: [1, 2, 3], r: 9 }
ok('nothing said: the usual sphere, no path, nobody, no fog', eq(m.sphereOf(undefined, usual), usual) && !m.trackOf({}) && !m.meOf({}) && m.fogOf({}) === 0)
ok('old circle becomes the sphere', eq(m.sphereOf({ clean: { reach: 40, middle: [5, -6] } }, usual), { c: [5, 2, -6], r: 40 }))
ok('old circle without a middle keeps the usual one', eq(m.sphereOf({ clean: { reach: 40 } }, usual), { c: [1, 2, 3], r: 40 }))
ok('old haze is the fog, and the new one wins', m.fogOf({ look: { haze: 0.4 } }) === 0.4 && m.fogOf({ fog: 0, look: { haze: 0.4 } }) === 0)
ok('old spot of Dan', eq(m.meOf({ dan: { at: [1, 0, 2], yaw: 1 } }).at, [1, 0, 2]))
const keys = [0, 1, 2, 3, 4, 5].map((i) => ({ eye: [i, 5, 0], look: [0, 0, i] }))
const t = m.trackOf({ path: { seconds: 12, keys } })
ok('old camera path: its ends, three between, each look', eq(t.in, [0, 5, 0]) && eq(t.out, [5, 5, 0]) && t.via.length === 3 && t.look.length === 5 && t.seconds === 12, t)
ok('two keys: no dot between', m.trackOf({ path: { seconds: 12, keys: keys.slice(0, 2) } }).via.length === 0)
const w = m.trackOf({ walk: { azimuth: 0.5, pitch: 0.3, distance: 60, focus: [1, 4, 2] } })
const mid = m.ride(w, 0.5, [0, 0, 0])
ok('old arrival view is passed in the middle of the path', near([mid.eye.distanceTo(mid.look)], [60], 0.5) && near(mid.look.toArray(), [1, 4, 2]) && near([Math.atan2(mid.eye.x - 1, mid.eye.z - 2)], [0.5], 0.005), mid)
ok('and passed the way the worked-out path goes', (() => { const f = { in: [30, 5, 0], out: [0, 5, 30] }, g = { in: f.out, out: f.in }, s = { walk: { azimuth: 0.5, pitch: 0.3, distance: 60 } }; return eq(m.trackOf(s, f).in, m.trackOf(s, g).out) && !eq(m.trackOf(s, f).in, m.trackOf(s, g).in) })())

const track = { in: [0, 5, 30], via: [[20, 6, 10]], out: [30, 5, -20], look: [0, 0, 0] }
let far = 0, least = 9, last = m.ride(track, 0, [0, 0, 0]).eye
for (let i = 1; i <= 200; i++) { const p = m.ride(track, i / 200, [0, 0, 0]).eye, d = p.distanceTo(last); far = Math.max(far, d); least = Math.min(least, d); last = p }
ok('no halt and no leap from end to end', far / least < 4 && near(last.toArray(), track.out), [least, far])
const walked = (s, back) => { const w = m.wayOf(s); return m.laid(w.eyes, w.looks ?? w.eyes.map(() => [0, 0, 0]), back) }
ok('the studio plays exactly what the walk goes along, wide and upright', [1, 1.12].every((back) => [0, 0.3, 0.77, 1].every((k) => { const a = walked({ path: track }, back).at(k), b = m.ride(track, k, [0, 0, 0], back); return near(a.eye, b.eye.toArray(), 1e-9) && near(a.look, b.look.toArray(), 1e-9) })))
ok('turned and larger, there and back', near(m.unspun(m.spun([3, 4, 5], 0.7, 1.6), { turn: 0.7, size: 1.6 }), [3, 4, 5], 1e-9))
ok('an old view of a turned scan stays where it was chosen', (() => { const s = { shift: { turn: 0.7, size: 1.6 }, walk: { azimuth: 0.5, pitch: 0.3, distance: 60, focus: [1, 4, 2] } }, w = m.wayOf(s); return near(w.looks[1], [1, 4, 2], 1e-6) && near([Math.hypot(...w.eyes[1].map((v, i) => v - w.looks[1][i]))], [60], 1e-6) })())
ok('all in one spot does not break', m.ride({ in: [1, 1, 1], out: [1, 1, 1] }, 0.4, [0, 0, 0]).eye.toArray().every(Number.isFinite))
ok('without a look it looks at the middle of the sphere, also after that moved', near(m.ride({ in: [0, 0, 9], out: [9, 0, 0] }, 0.3, [1, 2, 3]).look.toArray(), [1, 2, 3], 1e-9))

const auto = { sphere: { c: [0, 1, 0], r: 20 }, path: track, me: { at: [1, 1, 1], from: 'guess', sure: 0.3 }, fog: 0.2, limits: { pitch: [0, 1] } }
const mine = { clean: { reach: 50 }, walk: { azimuth: 1, pitch: 0.3, distance: 60, focus: [0, 4, 0] }, dan: { at: [7, 0, 7] }, look: { haze: 0.6 } }
const both = m.put(m.yields(auto, mine), mine)
ok('own old values beat new worked-out ones', m.sphereOf(both, usual).r === 50 && !both.path?.in && m.trackOf(both, track).look[1] === 4 && eq(m.meOf(both).at, [7, 0, 7]) && m.fogOf(both) === 0.6 && both.limits, both)
ok('own new values beat both', (() => { const b = m.put(m.yields(auto, { ...mine, fog: 0.1, sphere: usual }), { ...mine, fog: 0.1, sphere: usual }); return b.fog === 0.1 && b.sphere.r === 9 })())
ok('one own part leaves the others alone', (() => { const b = m.put(m.yields(auto, { fog: 0.1 }), { fog: 0.1 }); return b.sphere.r === 20 && eq(b.path, track) })())
ok('a worked-out sphere cuts nothing, a chosen one does', !m.cut(auto, {}).clean && (() => { const s = m.cut({ ...auto, sphere: usual }, { sphere: usual }); return s.clean.reach === 9 && eq(s.clean.middle, [1, 3]) })())

// ---- the ball of the sphere
const drawn = (own, only) => m.ballOf(m.cut({ ...auto, ...own }, own, only))
ok('the ball: only Dan\'s sphere, unless the switch says otherwise', !drawn({}) && eq(drawn({ sphere: usual }), usual) && eq(drawn({}, true), auto.sphere) && !drawn({ sphere: usual }, false))
ok('looking at the automatic one does not move the camera', (() => { const c = m.cut(auto, {}, true).clean; return c.reach === undefined && c.middle === undefined })())
ok('the switch only takes away; a sphere of his shows more only when it goes past all that was measured as good', (() => {
  const info = { around: { n: 128, cell: 0.75, at: [0, 0], tone: [1, 1, 1] } }, sphere = { c: [0, 1, 0], r: 12 }
  const of = (scene) => { const q = m.shownOf({ id: 'x', transform: {}, transformCertain: false, stand: { edge: 4, focus: [0, 0, 0], wide: { r: [3, 9, 12, 5], close: [4, 12, 16, 8] } }, scene }, info); return Array.from({ length: 24 }, (_, i) => [q.r(i / 4), q.close(i / 4)]).flat() }
  const [plain, only, his, large] = [of({ sphere }), of({ sphere, clean: { ball: true } }), of(m.cut({ sphere }, { sphere })), of(m.cut({ sphere: { ...sphere, r: 18 } }, { sphere }))]
  return eq(plain, only) && near(plain, his, 1e-9) && large.every((v, i) => v >= Math.min(17, plain[i]))
})())
ok('it lies as the scan was turned and enlarged', (() => { const b = m.ballOf({ sphere: { c: [2, 1, 0], r: 3 }, clean: { ball: true }, shift: { size: 2 } }); return b.r === 6 && near(b.c, [4, 2, 0]) })())
ok('points above and below are outside too', m.outside({ x: 0, y: 1, z: 0, w: 2 }, 0, 3.5, 0) && m.outside({ x: 0, y: 1, z: 0, w: 2 }, 0, -1.5, 0) && !m.outside({ x: 0, y: 1, z: 0, w: 2 }, 1, 2, 0) && !m.outside({ x: 0, y: 0, z: 0, w: 0 }, 9, 9, 9))
ok('the land takes over where the ball meets the ground', (() => { const n = 20, d = new Uint8Array(n * n * 6).fill(255, 0, n * n * 4), sum = (y) => { const o = m.met(d, { n, cell: 1 }, { c: [0, y, 0], r: 5 }); let s = 0; for (let k = 0; k < n * n; k++) s += o[k * 4 + 3] / 255; return s }; return sum(0) > 78 && sum(4) < 45 && sum(4) > 28 && sum(6) === 0 })())

// ---- the studio (five.ts) and the visitors' data (pipeline/parts.py) read old values in the same way
const views = Array.from({ length: 7 }, (_, i) => ({ eye: [i, 5, i * i], look: [0, i, 1] }))
const olds = [2, 3, 4, 5, 6, 7].map((n) => ({ path: { seconds: 9, keys: views.slice(0, n) } }))
olds.push(mine, { walk: { azimuth: 2, distance: 30 } }, { walk: { azimuth: -2, pitch: 0.4, distance: 30, focus: [3, 2, 1] }, clean: { middle: [4, 5] } })
const cases = olds.flatMap((s) => [s, { ...s, shift: { turn: 0.6, size: 1.4 } }])
const py = spawnSync('python', ['-B', '-c', 'import sys, json; sys.path.insert(0, sys.argv[1]); import parts; a, l = json.load(sys.stdin); print(json.dumps([parts.older(s, a) for s in l]))', here + '/../pipeline'], { input: JSON.stringify([auto, cases]), encoding: 'utf8' })
const theirs = JSON.parse(py.stdout || '[]')
const flat = (v) => (Array.isArray(v) || (v && typeof v === 'object') ? Object.keys(v).sort().flatMap((k) => flat(v[k])) : [v])
const alike = (a, b) => { const [x, y] = [flat(a), flat(b)]; return x.length === y.length && x.every((v, i) => (typeof v === 'number' ? Math.abs(v - y[i]) < 0.012 : v === y[i])) }
const differ = cases.flatMap((s, i) => { const t = theirs[i] ?? {}; return [[m.trackOf(s, auto.path, auto.sphere.c), t.path], [m.said(s, 'sphere') ? m.sphereOf(s, auto.sphere) : undefined, t.sphere], [m.meOf(s), t.me]].flatMap(([a, b]) => (alike(a, b) ? [] : [[i, a, b]])) })
ok('the studio and the visitors read old values alike', theirs.length === cases.length && !differ.length, [py.stderr, differ[0]])

// ---- saving: a path is one value
const empty = { scene: { path: { ...track, via: [] } } }
ok('a path without dots replaces one with dots', eq(m.put({ scene: { path: track } }, empty).scene.path.via, []))
ok('all of the path is sent when one dot moved', eq(m.changes({ scene: { path: { ...track, in: [1, 5, 30] } } }, { scene: { path: track } }).scene.path, { ...track, in: [1, 5, 30] }))
ok('Reset is sent as taking away', eq(m.changes({ scene: { fog: 0.2 } }, { scene: { sphere: usual, fog: 0.2 } }), { scene: { sphere: null } }), m.changes({ scene: { fog: 0.2 } }, { scene: { sphere: usual, fog: 0.2 } }))
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
