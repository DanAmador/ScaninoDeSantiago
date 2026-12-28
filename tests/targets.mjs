// Paths that look at several things, numbers only: the camera goes from the one to the next without a swing, never through any of them and
// never past its limits, all that was saved before is the same, and the studio's targets are only groups of equal spots.
//   node tests/targets.mjs [another track.ts, to compare the paths there are with those of before]
import './no-browser.mjs'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), root = here + '/../site'
fs.mkdirSync(here + '/data', { recursive: true })
const { build } = createRequire(root + '/package.json')('esbuild')
const config = { name: 'no page', setup: (b) => { b.onResolve({ filter: /\/config$/ }, () => ({ path: 'config', namespace: 'x' })); b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({ contents: 'export const timeZoneAt = () => "UTC", PHONE = false, REDUCED_MOTION = false, FIGURE = false' })) } }
const load = async (contents, name) => { await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, outfile: `${here}/data/${name}.mjs`, bundle: true, format: 'esm', plugins: [config], nodePaths: [root + '/node_modules'], logLevel: 'error' }); return import(pathToFileURL(`${here}/data/${name}.mjs`)) }
const m = await load("export * from './src/world/five'; export { laid, things, alike } from './src/world/track'; export { lettered } from './src/studio/handles/targets'; export { wayOf } from './src/world/setup'; export { Way } from './src/world/way'", 'targets')
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good && x === '' ? '' : JSON.stringify(x)) }
const apart = (a, b) => Math.hypot(...a.map((v, k) => v - b[k])), deg = 180 / Math.PI
const walked = (p, back = 1) => { const w = m.wayOf({ path: p }); return m.laid(w.eyes, w.looks ?? w.eyes.map(() => [0, 1, 0]), back, w.glass) }

/** What a visitor feels: how far the head turns and how much passes for each step of the way, and how that changes. */
function felt(way, N = 6000) {
  const q = Array.from({ length: N + 1 }, (_, i) => way.at(i / N))
  const to = q.map(({ eye, look }) => { const d = apart(eye, look); return look.map((v, k) => (v - eye[k]) / d) })
  // The whole picture, not only its middle: looking steeply down it whirls round that.
  const full = to.map(([x, y, z]) => { const l = Math.hypot(x, z) || 1, [s, c] = [x / l, z / l]; return [x, y, z, -c, 0, s, -s * y, l, -c * y] })
  const turn = full.slice(1).map((d, i) => 2 * Math.asin(Math.min(1, apart(d, full[i]) / Math.sqrt(8))) * N)
  const pass = q.slice(1).map((p, i) => (Math.max(apart(p.eye, q[i].eye), apart(p.look, q[i].look)) / Math.min(apart(p.eye, p.look), apart(q[i].eye, q[i].look))) * N)
  return { q, turn, pass, most: Math.max(...turn), notch: (Math.max(...turn) * deg * 700) / Math.min(20000, 2400 + 1400 * way.long), quick: Math.max(...pass) / way.long, jolt: Math.max(...turn.slice(1).map((v, i) => Math.abs(v - turn[i]))) / way.long, high: Math.max(...to.map((d) => Math.abs(d[1]))) }
}
const A = [-2, 1.5, 0], B = [2, 1.5, -6]
// In past the left one, between them and round the right one, out behind it.
const weave = { in: [-6, 2.5, 5], via: [[-4.5, 1.6, 0], [-2.5, 1.5, -3], [0, 1.5, -2.8], [1.5, 1.6, -3], [4.6, 1.6, -5], [4, 1.8, -8.5]], out: [-1, 2.6, -11], look: [A, A, A, B, B, B, B, B] }
for (const [name, p] of Object.entries({
  'an S between two sculptures': weave,
  'from one to the other and back': { ...weave, look: [A, A, B, B, A, B, B, A] },
  'straight between them, one on each side': { in: [0, 1.6, 8], via: [[0, 1.6, 3], [0, 1.6, -3]], out: [0, 1.6, -8], look: [[-3, 1.5, 0], [-3, 1.5, 0], [3, 1.5, 0], [3, 1.5, 0]] },
  'standing still and turning the head': { in: [0, 1.6, 8], via: [[0, 1.6, 3], [0, 1.6, 3]], out: [0, 1.6, -4], look: [[-3, 1.5, 0], [-3, 1.5, 0], [4, 1.5, 3], [4, 1.5, 3]] },
  'eight dots between, three things': { in: [-8, 3, 6], via: Array.from({ length: 8 }, (_, i) => [-6 + i * 1.8, 1.6, 3 + 2.2 * Math.sin(i * 1.4)]), out: [10, 3, 6], look: [A, A, A, [2, 1, 0], [2, 1, 0], A, [2, 1, 0], [7, 2, 0], [7, 2, 0], [7, 2, 0]] },
})) for (const back of [1, 1.12]) {
  const way = walked(p, back), pts = m.points(p).length
  if (!way) { ok(`${name}: is a way`, false); continue }
  const f = felt(way)
  ok(`${name}${back > 1 ? ', upright' : ''}: no swing, no hurry, no jolt`, f.most / way.long < 1.25 && f.quick < 1.35 && f.jolt < 0.08, { long: +way.long.toFixed(1), turn: +(f.most / way.long).toFixed(2), pass: +f.quick.toFixed(2), jolt: +f.jolt.toFixed(3) })
  ok('  no more than main has anywhere for one notch of the wheel, with the longest way there is', f.notch < 30, +f.notch.toFixed(0))
  ok('  every dot is passed where it says, and looks at what it should', way.dots.length === pts && way.dots.every((t, i) => apart(way.at(t).look, m.looks(p, [0, 0, 0])[i]) < 0.05 && (back > 1 || apart(way.at(t).eye, m.points(p)[i]) < 0.05)), way.dots.map((t, i) => +apart(way.at(t).look, m.looks(p, [0, 0, 0])[i]).toFixed(3)))
  const spots = m.things(m.looks(p, [0, 0, 0])).map((q) => q.at), far = m.points(p).map((e, i) => apart(e, m.looks(p, [0, 0, 0])[i]))
  ok('  the head is never tipped over, the eye never comes nearer than its dots', f.high < 0.75 && way.near > 0.6 * Math.min(...far), [f.high, way.near, Math.min(...far)])
  ok('  before and after it goes on without a bend', apart(way.at(-0.01).look, way.at(0).look) < 0.01 && apart(way.at(1.01).look, way.at(1).look) < 0.01 && spots.length > 1)
}
// Any path somebody may draw: random dots round two to four things, never nearer than half a metre.
{
  let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  let worst = { turn: 0, pass: 0, jolt: 0 }, none = 0, fast = [], near = 0, n = 0, loops = 0
  for (let k = 0; k < 600; k++) {
    const spots = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => [rnd() * 16 - 8, 1 + rnd(), rnd() * 16 - 8])
    const dots = Array.from({ length: 4 + Math.floor(rnd() * 7) }, () => { for (;;) { const p = [rnd() * 24 - 12, 1 + rnd() * 3, rnd() * 24 - 12]; if (spots.every((s) => apart(s, p) > 1)) return p } })
    let at = 0; const look = dots.map(() => spots[(at = rnd() < 0.45 ? (at + 1) % spots.length : at)])
    if (m.things(look).length < 2 || m.things(look).length === dots.length) continue
    n++
    const p = { in: dots[0], via: dots.slice(1, -1), out: dots.at(-1), look }, way = walked(p)
    if (!way) { none++; continue }
    // Who draws a way right over the head of a statue gets that: upright, one can only whirl round there.
    if (Array.from({ length: 401 }, (_, i) => way.at(i / 400).eye).some((e) => spots.some((s) => Math.hypot(e[0] - s[0], e[2] - s[2]) < 0.5))) { near++; continue }
    const f = felt(way, 3000)
    worst = { turn: Math.max(worst.turn, f.most / way.long), pass: Math.max(worst.pass, f.quick), jolt: Math.max(worst.jolt, f.jolt) }
    fast.push(f.notch)
    // Between two dots it goes no detour.
    for (let i = 1; i < dots.length; i++) { let l = 0, a = way.at(way.dots[i - 1]).eye; for (let j = 1; j <= 40; j++) { const b = way.at(way.dots[i - 1] + ((way.dots[i] - way.dots[i - 1]) * j) / 40).eye; l += apart(a, b); a = b } if (l > 1.6 * apart(dots[i], dots[i - 1]) + 0.1) loops++ }
  }
  ok(`${n - near} random paths: none swings, hurries or jolts`, worst.turn < 1.5 && worst.pass < 1.5 && worst.jolt < 0.3, Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(2)])))
  fast.sort((a, b) => a - b); ok('  for a notch of the wheel half of them turn as calmly as other ways, and hardly one of the wildest twice as fast', fast[fast.length >> 1] < 30 && fast[Math.floor(fast.length * 0.9)] < 60, [0.5, 0.9, 0.99].map((k) => +fast[Math.floor(fast.length * k)].toFixed(0)))
  ok('  nor goes a loop between two dots', !loops, loops); ok('  hardly one leads right through what it looks at', none < n * 0.05, none)
}
// Right over a thing that is looked at at another moment: that is told, and quite through it nobody goes.
{
  const T = [-2, 1.5, 0], p = (y, z) => ({ in: [-6, y, z], via: [[-4, y, z], [0, y, z]], out: [9, y, z], look: [T, T, [0, 1, -6], [9, 1, -6]] })
  ok('through a thing leads no way', !walked(p(1.5, 0)) && !m.leads(p(1.5, 0), [0, 0, 0]) && apart(m.ride(p(1.5, 0), 0.5, [0, 0, 0]).eye.toArray(), [-2, 1.5, 0]) < 0.01)
  const by = walked(p(1.5, 0.3)); ok('how near it comes to each of them is known', by && by.by < 0.4, by?.by)
}
// Letters: by the order of the dots, and kept from one visit to the next.
{
  const box = {}; globalThis.localStorage = { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v } }
  const names = (l) => l.map((t) => t.key + ':' + t.dots.join('')).join(' ')
  m.lettered('x', [A, A, A]); m.lettered('x', [B, A, A]); await new Promise((r) => setTimeout(r, 500))
  ok('a new thing gets the next letter', names(m.lettered('x', [B, A, A])) === '0:12 1:0', names(m.lettered('x', [B, A, A])))
  m.lettered('y', [A, B]); ok('after another scan, or a reload, it has it still', names(m.lettered('x', [B, A, A])) === '0:12 1:0', names(m.lettered('x', [B, A, A])))
  ok('where nothing was kept they go by the dots', names(m.lettered('z', [B, A, A])) === '0:0 1:12')
}
// Everything there is stays as it was.
if (process.argv[2]) {
  await build({ entryPoints: [process.argv[2]], outfile: here + '/data/before.mjs', bundle: true, format: 'esm', logLevel: 'error' })
  const old = await import(pathToFileURL(here + '/data/before.mjs')), other = []
  const all = Object.entries(JSON.parse(fs.readFileSync(here + '/../pipeline/simple.json', 'utf8')).places).map(([id, q]) => [id, q.scene]).concat(JSON.parse(fs.readFileSync(root + '/public/data/journey.json', 'utf8')).places.map((p) => [p.id, p.scene]), process.argv[3] ? Object.entries(JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).places).map(([id, q]) => [id, q.scene]) : [])
  let n = 0
  for (const [id, scene] of all) { const w = m.wayOf(scene); if (!w) continue; n++; for (const back of [1, 1.12]) { const l = w.looks ?? w.eyes.map(() => scene.sphere?.c ?? [0, 2, 0]), [a, b] = [old, m].map((q) => q.laid(w.eyes, l, back, w.glass)); if (!a !== !b || (a && (a.long !== b.long || Array.from({ length: 61 }, (_, i) => i / 50 - 0.1).some((t) => JSON.stringify(a.at(t)) !== JSON.stringify(b.at(t)))))) other.push(id) } }
  ok(`${n} paths of before are the same to the last digit`, n > 60 && !other.length, other)
}
console.log(bad ? bad + ' BAD' : 'all good'); process.exit(bad ? 1 : 0)
