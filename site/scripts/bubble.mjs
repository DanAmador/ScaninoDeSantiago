// Measures the ground around the subject of a phone scan, so that the scan can be shown wider than its subject (places[].stand.wide,
// src/world/wide.ts). Used by bake-splat-info.mjs, and alone:
//   node scripts/bubble.mjs [luma-vakner ...]     writes public/data/patches/<id>.bin and `around` in splat-info.json. No ids: all.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { pct, turn } from './ground.mjs'

const N = 128

/** b: the unpacked .spz. Everything in metres east, up and south of the subject. */
export function bubble(place, b) {
  const { transform: t, stand } = place
  const { edge, focus } = stand
  // Rooms and small things need finer ground, squares and churches more of it.
  const core = Math.max(...[stand.wide?.core ?? 0].flat())
  const CELL = edge > 12 ? 1 : Math.max(edge, core) < 2.7 || place.scene?.setting === 'indoor' ? 0.25 : 0.75
  const half = (N * CELL) / 2
  const n = b.readUInt32LE(8), frac = 1 / (1 << b[13]), alpha = 16 + n * 9, col = alpha + n, scl = col + n * 3
  const l = Math.hypot(...t.rotation), q = t.rotation.map((v) => v / l)
  const cells = Array.from({ length: N * N }, () => [])
  // How much of a cell its points fill, by height: a smooth floor or wall is made of a few large ones.
  const spread = []
  for (let i = 0; i < n; i++) {
    const a = b[alpha + i] / 255
    if (a < 0.35) continue
    const size = [0, 1, 2].map((k) => Math.exp(b[scl + i * 3 + k] / 16 - 10) * t.scale).sort((p, q) => q - p)
    if (size[0] > 0.8) continue
    const o = 16 + i * 9
    const raw = [0, 1, 2].map((k) => (((b[o + k * 3] | (b[o + k * 3 + 1] << 8) | (b[o + k * 3 + 2] << 16)) << 8) >> 8) * frac)
    const p = turn(q, raw).map((v, k) => v * t.scale + t.offset[k])
    const [cx, cz] = [Math.floor((p[0] - focus[0] + half) / CELL), Math.floor((p[2] - focus[2] + half) / CELL)]
    if (cx < 0 || cz < 0 || cx >= N || cz >= N || p[1] < -25 || p[1] > 25) continue
    cells[cz * N + cx].push([p[1], ...[0, 1, 2].map((k) => Math.min(1, Math.max(0, 0.5 + 0.282095 * ((b[col + i * 3 + k] / 255 - 0.5) / 0.15)))), a])
    if (size[0] > CELL * 0.4) spread.push([p, size[0], (a * size[0] * size[1] * 4) / CELL ** 2])
  }
  const around = (i, r) => {
    const x = i % N, z = (i - x) / N, out = []
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (x + dx >= 0 && z + dz >= 0 && x + dx < N && z + dz < N) out.push((z + dz) * N + x + dx)
    return out
  }
  const mean = (v) => v.reduce((s, a) => s + a, 0) / v.length
  const known = (g, i, r) => around(i, r).map((k) => g[k]).filter((v) => !Number.isNaN(v))
  const far = (i) => Math.hypot(((i % N) + 0.5) * CELL - half, (Math.floor(i / N) + 0.5) * CELL - half)
  // The lowest that is there in some number. Reflections and stray points lie below it, one by one.
  const low = cells.map((c) => (c.length > 5 ? pct(c.map((p) => p[0]).sort((a, z) => a - z), 0.08) : NaN))
  // From the subject outwards: ground is what goes on from ground, or drops from it like a bank with much to see below. A bush, a wall or a car stands on it, and hides it.
  const ground = new Array(N * N).fill(NaN)
  const order = low.map((_, i) => i).sort((a, z) => far(a) - far(z))
  const seeds = order.filter((i) => far(i) < edge)
  const level = pct(seeds.map((i) => low[i]).filter((v) => !Number.isNaN(v)).sort((a, z) => a - z), 0.35)
  for (const i of seeds) if (Math.abs(low[i] - level) < 0.25 + 0.2 * edge && low[i] < level + 0.7) ground[i] = low[i]
  for (let pass = 0; pass < 3; pass++) for (const i of order) {
    if (!Number.isNaN(ground[i]) || Number.isNaN(low[i])) continue
    const near = known(ground, i, 3)
    if (near.length < 3) continue
    const d = low[i] - mean(near)
    if (d < 0.22 + 0.4 * CELL && (d > -0.35 - 0.6 * CELL || (d > -3.5 && cells[i].length > 25))) ground[i] = low[i]
  }
  const sure = ground.map((v) => !Number.isNaN(v))
  // Where nothing was seen it runs on evenly.
  let g = ground.map((v, i) => (Number.isNaN(v) ? v : pct(known(ground, i, 1).sort((a, z) => a - z), 0.3)))
  const fill = (v) => {
    const fixed = v.map((a) => !Number.isNaN(a)), all = mean(v.filter((a) => !Number.isNaN(a)))
    for (let k = 0; k < N && v.some(Number.isNaN); k++) v = v.map((a, i) => { if (!Number.isNaN(a)) return a; const m = known(v, i, 1); return m.length ? mean(m) : NaN })
    v = v.map((a) => (Number.isNaN(a) ? all : a))
    for (let k = 0; k < 60; k++) v = v.map((a, i) => (fixed[i] ? a : mean(around(i, 1).map((j) => v[j]))))
    return v
  }
  g = fill(g)
  // Smooth, but never above what was measured: the land must not come up through the scan.
  g = g.map((_, i) => mean(around(i, 1).map((j) => g[j]))).map((v, i) => (sure[i] ? Math.min(v, ground[i] + 0.04) : v))
  let rgb = [1, 2, 3].map((k) => fill(cells.map((c, i) => {
    const flat = sure[i] ? c.filter((p) => p[0] < g[i] + 0.3) : []
    const w = flat.reduce((s, p) => s + p[4], 0)
    return w ? flat.reduce((s, p) => s + p[k] * p[4], 0) / w : NaN
  })))
  // The part that was seen: cells with something in them up to the height of a man, in one piece with the subject, small holes closed.
  // Houses and trees behind cars or a hedge count as well, though nobody saw what they stand on.
  const inside = place.scene?.setting === 'indoor'
  const laid = new Float32Array(N * N)
  for (const [p, size, part] of spread) {
    const k = Math.min(3, Math.round(size / CELL)), [cx, cz] = [Math.floor((p[0] - focus[0] + half) / CELL), Math.floor((p[2] - focus[2] + half) / CELL)]
    const all = around(cz * N + cx, k)
    for (const i of all) if (p[1] < g[i] + 2.2) laid[i] += part / all.length
  }
  const full = cells.map((c, i) => (laid[i] > 0.5 || c.filter((p) => p[0] < g[i] + 2.2).length > (inside ? 1 : 5) || (!inside && c.filter((p) => p[0] < g[i] + 15).length > 12) ? 1 : 0))
  let solid = full.map((_, i) => (mean(around(i, 2).map((j) => full[j])) > (inside ? 0.3 : 0.4) || far(i) < edge ? 1 : 0))
  // Over a gap of a few steps it goes on: a car, the shade of a tree.
  if (!inside) {
    const wider = solid.map((_, i) => (around(i, 2).some((j) => solid[j]) ? 1 : 0))
    solid = wider.map((_, i) => (around(i, 2).every((j) => wider[j]) ? 1 : 0))
  }
  const seen = new Uint8Array(N * N), piece = [(N / 2) * N + N / 2]
  seen[piece[0]] = 1
  for (let k = 0; k < piece.length; k++) for (const j of around(piece[k], 1)) if (solid[j] && !seen[j]) { seen[j] = 1; piece.push(j) }
  const cover = Array.from(seen).map((_, i) => Math.min(1, mean(around(i, 2).map((j) => seen[j])) * 1.25))
  const file = Buffer.alloc(N * N * 6)
  for (let i = 0; i < N * N; i++) {
    for (let k = 0; k < 3; k++) file[i * 4 + k] = Math.round(mean(around(i, 1).map((j) => rgb[k][j])) * 255)
    file[i * 4 + 3] = Math.round(cover[i] * 255)
    file.writeInt16LE(Math.max(-32000, Math.min(32000, Math.round(g[i] * 100))), N * N * 4 + i * 2)
  }
  // Light and colour of the subject's own ground against those further out. In the shade of trees a phone sees blue.
  const tint = (from, to) => { const all = order.filter((i) => sure[i] && far(i) >= from && far(i) < to); return all.length > 12 ? rgb.map((c) => mean(all.map((i) => c[i]))) : undefined }
  const [own, out] = [tint(0, edge), tint(edge * 1.5, Math.min(half * 0.8, edge * 6))]
  let tone = [1, 1, 1]
  if (own && out) {
    const lum = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15
    const light = Math.min(1.6, Math.max(0.75, lum(own) / lum(out)))
    // Another colour of the ground is no other light: beside a lawn a grey square would turn green. Only where it is blue out there.
    const blue = Math.min(1, Math.max(0, (out[2] / out[0] - 0.98) / 0.12))
    tone = own.map((v, k) => Math.round(1000 * light * Math.min(1.35, Math.max(0.74, v / lum(own) / (out[k] / lum(out)))) ** blue) / 1000)
  }
  const cm = (v) => Math.round(v * 100) / 100
  return { around: { n: N, cell: CELL, at: [cm(focus[0]), cm(focus[2])], tone }, file: zlib.deflateRawSync(file, { level: 9 }), covers: Math.round(piece.length * CELL * CELL), sure: sure.filter(Boolean).length / piece.length }
}
/** Phone scans whose size and subject are known. */
export const wideable = (p) => p.transform?.offset && p.transform.rotation && p.transformCertain === false && p.stand?.focus && p.stand.edge > 0

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const env = path.join(here, '../.env.local')
  const extra = fs.existsSync(env) ? /^SPLAT_DIRS=(.*)$/m.exec(fs.readFileSync(env, 'utf8'))?.[1] ?? '' : ''
  const folders = [path.join(here, '../../public/splats'), ...(process.env.SPLAT_DIRS ?? extra).trim().split(';').filter(Boolean)]
  const data = path.join(here, '../public/data')
  const [journey, info] = ['journey', 'splat-info'].map((f) => JSON.parse(fs.readFileSync(path.join(data, f + '.json'), 'utf8')))
  const only = process.argv.slice(2)
  for (const p of journey.places) {
    if (!wideable(p) || (only.length && !only.includes(p.id))) continue
    const { url } = p.assets.find((a) => a.type === 'splat') ?? {}
    const file = url && folders.map((f) => path.join(f, path.basename(url))).find((f) => fs.existsSync(f))
    if (!file || !info[url]) { console.warn('missing', p.id); continue }
    const { around, file: patch, covers, sure } = bubble(p, zlib.gunzipSync(fs.readFileSync(file)))
    fs.writeFileSync(path.join(data, 'patches', p.id + '.bin'), patch)
    info[url].around = around
    console.log(p.id.padEnd(40), `cell ${around.cell}, covers ${covers} m2, ground seen in ${Math.round(sure * 100)}%, tone ${around.tone.join(' ')}, ${Math.round(patch.length / 1024)} KB`)
  }
  fs.writeFileSync(path.join(data, 'splat-info.json'), JSON.stringify(info))
}
