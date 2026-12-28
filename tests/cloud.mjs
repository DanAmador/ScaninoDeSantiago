// Picking on real splats, without a browser:  node tests/cloud.mjs [one.spz ...]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { read } from './spz.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), site = path.join(here, '../site')
const esbuild = createRequire(site + '/package.json')('esbuild')
fs.mkdirSync(here + '/data', { recursive: true })
await esbuild.build({ entryPoints: [site + '/src/studio/move/cloud.ts'], outfile: here + '/data/cloud.mjs', format: 'esm', bundle: true, logLevel: 'error' })
const { digest, cast, touch, under, wall, crowd } = await import(pathToFileURL(here + '/data/cloud.mjs'))
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
const E = { lnScaleMin: -12, lnScaleMax: 9 }

// ---- a made-up place: floor, a wall, a speck in the air, and a huge pale sky
const pts = []
const put = (x, y, z, s, a) => pts.push([x, y, z, s, a])
for (let x = -40; x < 40; x += 0.4) for (let z = -40; z < 40; z += 0.4) put(x, 0, z, 0.25, 1)
for (let x = -10; x < 10; x += 0.2) for (let y = 0; y < 12; y += 0.2) put(x, y, -5, 0.2, 1)
put(3, 5, 10, 0.3, 1); put(0, 200, -900, 150, 1)
{
  const f = new Float32Array(1), u = new Uint32Array(f.buffer)
  const h = (v) => { f[0] = v; const x = u[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112; return e <= 0 ? s : s | (e << 10) | ((x >>> 13) & 1023) }
  const w = new Uint32Array(pts.length * 4)
  pts.forEach(([x, y, z, s, a], i) => { const k = Math.round(((Math.log(s) + 12) / 21) * 254) + 1; w.set([(a * 255) << 24, h(x) | (h(y) << 16), h(z) | (128 << 16) | (128 << 24), k | (k << 8) | (k << 16)].map((v) => v >>> 0), i * 4) })
  const c = digest(w, pts.length, E, [0, 1, 0], { at: [0, 0, 0], radius: 40 })
  const from = [3, 5, 30], far = { near: 0.3, far: 400 }
  const hit = cast(c, from, [0, 0, -1], far)
  ok('a speck in the air is passed, the wall behind it counts', Math.abs(hit - 35) < 0.6, hit)
  ok('with specks asked for, the speck', Math.abs(cast(c, from, [0, 0, -1], { ...far, loose: true }) - 20) < 0.6)
  ok('the sky is nothing', cast(c, [0, 20, 30], [0, 0.3, -1], far) === undefined)
  ok('the ground is at 0', Math.abs(under(c, [20, 9, 20])) < 0.1, under(c, [20, 9, 20]))
  ok('a wall is a wall, and air is air', wall(c, [0, 5, -5]) && !wall(c, [0, 5, 5]))
}
// ---- real ones
const place = path.resolve(site, '../../prep/splats')
for (const file of process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(place).filter((f) => /\.spz$/.test(f)).map((f) => path.join(place, f))) {
  const s = read(file)
  // Drone splats: z is up.
  let t = performance.now(); const c = digest(s.packed, s.n, s.enc, [0, 0, 1]); const made = performance.now() - t
  const cam = (az, pitch, dist) => { const C = Math.cos(pitch); return [c.mid[0] + Math.sin(az) * C * dist, c.mid[1] - Math.cos(az) * C * dist, c.mid[2] + Math.sin(pitch) * dist] }
  const times = []; let found = 0, all = 0, jump = []
  for (let k = 0; k < 12; k++) {
    const eye = cam(k * 0.52, 0.5, c.radius * (0.4 + (k % 4) * 0.6))
    const w = c.mid.map((v, i) => v - eye[i]), L = Math.hypot(...w), F = w.map((v) => v / L), R = [F[1], -F[0], 0].map((v, _, l) => v / Math.hypot(...l)), U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]]
    for (const [sx, sy] of [[0, 0], [0.4, -0.2], [-0.5, -0.4], [0.2, 0.3]]) {
      const ray = (dx, dy) => { const X = (sx + dx / 450) * 0.6, Y = (sy - dy / 450) * 0.38; return { o: eye, d: F.map((v, i) => v + R[i] * X + U[i] * Y) } }
      t = performance.now(); const h = touch(c, ray, { near: 0.3, far: c.radius * 12, most: 3.6 }); times.push(performance.now() - t); all++
      if (h !== undefined) { found++; const h2 = touch(c, (x, y) => ray(x + 1, y), { near: 0.3, far: c.radius * 12, most: 3.6 }); jump.push(h2 === undefined ? 1 : Math.abs(h2 / h - 1)) }
    }
  }
  times.sort((a, b) => a - b); jump.sort((a, b) => a - b)
  const known = c.floor.h.filter((v) => !Number.isNaN(v)).length / c.floor.h.length
  console.log(path.basename(file), s.n, `sorted in ${made.toFixed(0)} ms, radius ${c.radius.toFixed(0)}, middle ${c.mid.map((v) => v.toFixed(0))}, solid ${c.box.solid} of ${c.box.size.toFixed(2)} m, ground known ${(known * 100).toFixed(0)}%, found ${found}/${all}, time median ${times[times.length >> 1].toFixed(1)} worst ${times.at(-1).toFixed(1)} ms, one dot further: median ${(jump[jump.length >> 1] * 100).toFixed(1)}%, 9 of 10 below ${(jump[Math.floor(jump.length * 0.9)] * 100).toFixed(1)}%`)
  ok('worst pick after the first few under 10 ms', times[Math.floor(times.length * 0.95)] < 10, times.slice(-5))
}
process.exit(bad ? 1 : 0)
