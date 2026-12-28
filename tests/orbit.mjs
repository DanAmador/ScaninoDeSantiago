// The ways round the scans, as numbers and without a browser: that three points between in and out are enough for them, that they go
// at an even pace without swaying, and that everything the walk shows can be explored.   node tests/orbit.mjs [simple.json]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), site = here + '/../site/'
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-')), 'track.mjs')
await createRequire(site + 'package.json')('esbuild').build({ entryPoints: [site + 'src/world/track.ts'], outfile: file, bundle: true, format: 'esm', logLevel: 'error' })
const { laid } = await import(pathToFileURL(file))
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? 'ok  ' : 'FAIL', what, more); if (!yes) bad++ }
const deg = 180 / Math.PI, N = 200, apart = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]))
/** What the eye sees of a way: how far away, which direction, and how much passes in each step. */
function felt(way) {
  const q = Array.from({ length: N + 1 }, (_, i) => way.at(i / N))
  const far = q.map(({ eye, look }) => apart(eye, look))
  const az = [Math.atan2(q[0].eye[0] - q[0].look[0], q[0].eye[2] - q[0].look[2])]
  for (const { eye, look } of q.slice(1)) { const a = Math.atan2(eye[0] - look[0], eye[2] - look[2]), b = az.at(-1); az.push(b + Math.atan2(Math.sin(a - b), Math.cos(a - b))) }
  const pace = q.slice(1).map((p, i) => Math.max(apart(p.eye, q[i].eye), apart(p.look, q[i].look)) / far[i])
  return { far, az, pace, turned: Math.abs(az.at(-1) - az[0]) * deg, uneven: Math.max(...pace) / Math.min(...pace) }
}
// A true circle through n points between.
const circle = (n, span) => laid(Array.from({ length: n + 2 }, (_, i) => { const a = (span / deg) * (i / (n + 1)); return [5 * Math.sin(a), 0, 5 * Math.cos(a)] }), Array(n + 2).fill([0, 0, 0]))
for (const n of [1, 2, 3, 5]) { const f = felt(circle(n, 320)); console.log(`     ${n} between, 320 degrees: at worst ${(100 * (1 - Math.min(...f.far) / 5)).toFixed(0)}% nearer than the circle, quickest ${f.uneven.toFixed(2)} times the slowest`) }
{ const f = felt(circle(3, 320)); ok('three points between are enough for nearly all the way round', Math.min(...f.far) > 4.3 && Math.max(...f.far) < 5.1 && f.uneven < 1.2, `${(5 - Math.min(...f.far)).toFixed(2)} m of 5 nearer`) }

const from = process.argv[2] ?? here + '/../pipeline/simple.json'
const places = Object.entries(JSON.parse(fs.readFileSync(from, 'utf8')).places), rows = [], wrong = { points: [], pace: [], sway: [], back: [], near: [], said: [] }
for (const [id, { scene, way }] of places) {
  const p = scene.path, eyes = [p.in, ...p.via, p.out], looks = Array.isArray(p.look[0]) ? p.look : eyes.map(() => p.look)
  for (const back of scene.setting === 'indoor' ? [1] : [1, 1.12]) {
    const t = laid(eyes, looks, back)
    if (!t || p.via.length > 3) { wrong.points.push(id); break }
    const f = felt(t)
    if (f.uneven > 1.35) wrong.pace.push(`${id} ${f.uneven.toFixed(2)}`)
    // In, once near, and out: every other to and fro is felt.
    const low = Math.min(...f.far), sway = f.far.slice(1).reduce((s, d, i) => s + Math.abs(Math.log(d / f.far[i])), 0) - Math.log(f.far[0] / low) - Math.log(f.far.at(-1) / low)
    if (sway > 0.35) wrong.sway.push(`${id} ${sway.toFixed(2)}`)
    if (way?.kind !== 'along') { const s = Math.sign(f.az.at(-1) - f.az[0]); if (f.az.slice(1).some((a, i) => (a - f.az[i]) * s < -0.002)) wrong.back.push(id) }
    if (low < 0.12) wrong.near.push(id)
    if (back === 1) rows.push(way?.kind === 'along' ? 0 : f.turned)
  }
  if (!way || !(way.sure > 0 && way.sure <= 1) || !/^[A-Z].*\.$/.test(way.why)) wrong.said.push(id)
}
ok('every path is one, with at most three points between', !wrong.points.length, wrong.points.join())
ok('they go at an even pace', !wrong.pace.length, wrong.pace.join(', '))
ok('they come nearer and go away once', !wrong.sway.length, wrong.sway.join(', '))
ok('they never turn back', !wrong.back.length, wrong.back.join())
ok('never too near', !wrong.near.length, wrong.near.join())
ok('each says how sure it is and why', !wrong.said.length, wrong.said.join())
const many = (a) => rows.filter((d) => d >= a).length
console.log(`${places.length} scans: ${many(180)} go at least half round, ${many(270)} at least 270 degrees, ${many(90)} at least 90; median ${rows.sort((a, b) => a - b)[rows.length >> 1].toFixed(0)}`)
ok('most scans are gone round', many(120) > places.length / 2)
process.exit(bad ? 1 : 0)
