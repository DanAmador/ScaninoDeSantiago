// Reads every splat named in journey.json once and stores a tiny summary (centre, size, ground,
// average ground colour) so the site can stand it on the terrain before the 15 MB file has arrived.
// Captures with a transform in journey.json (drone scenes, in metres) also get a patch file: ground
// height, ground colour and coverage every 4 m, which the terrain uses to grow into the capture.
// Usage: node scripts/bake-splat-info.mjs
// Looks in ../public/splats and in the folders named by SPLAT_DIRS in site/.env.local.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const env = path.join(here, '../.env.local')
const extra = fs.existsSync(env) ? /^SPLAT_DIRS=(.*)$/m.exec(fs.readFileSync(env, 'utf8'))?.[1] ?? '' : ''
const folders = [path.join(here, '../../public/splats'), ...extra.trim().split(';').filter(Boolean)]
const dataDir = path.join(here, '../public/data')
const journey = JSON.parse(fs.readFileSync(path.join(dataDir, 'journey.json'), 'utf8'))

// Luma's y axis normally points down. These captures were stored with another "up", judged by eye.
// Once pipeline/overrides.json has a transform for them, that wins and this entry can go.
const UP = {
  'splats/Cathedral_Santiago_Side.spz': [0, 1, 0],
  'splats/Negreira.spz': [-0.06, -0.56, 0.83],
}
/** Shortest rotation taking unit vector a to b, as [x, y, z, w]. */
function between(a, b) {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  if (d < -0.9999) return [1, 0, 0, 0]
  const q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d]
  const l = Math.hypot(...q)
  return q.map((v) => v / l)
}
const turn = ([x, y, z, w], [a, b, c]) => {
  const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]
  return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]]
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
const out = {}

/** Metric scenes: everything below is in metres east, up and south of the place. */
function survey(place, asset, b) {
  const n = b.readUInt32LE(8)
  const frac = 1 / (1 << b[13])
  const t = place.transform
  const q = t.rotation ?? [0, 0, 0, 1]
  const scale = t.scale ?? 1
  const offset = t.offset ?? [0, 0, 0]
  const alpha = 16 + n * 9
  const col = alpha + n
  const scl = col + n * 3
  const N = 128
  const CELL = 4
  const half = (N * CELL) / 2
  const cells = Array.from({ length: N * N }, () => [])
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = b[alpha + i] / 255
    if (a < 0.35) continue
    const size = Math.max(...[0, 1, 2].map((k) => Math.exp(b[scl + i * 3 + k] / 16 - 10))) * scale
    if (size > 4) continue
    const o = 16 + i * 9
    const raw = [0, 1, 2].map((k) => (((b[o + k * 3] | (b[o + k * 3 + 1] << 8) | (b[o + k * 3 + 2] << 16)) << 8) >> 8) * frac)
    const p = turn(q, raw).map((v, k) => v * scale + offset[k])
    const cx = Math.floor((p[0] + half) / CELL)
    const cz = Math.floor((p[2] + half) / CELL)
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue
    const c = [0, 1, 2].map((k) => Math.min(1, Math.max(0, 0.5 + 0.282095 * ((b[col + i * 3 + k] / 255 - 0.5) / 0.15))))
    cells[cz * N + cx].push([p[1], ...c, a])
    if (i % 10 === 0) pts.push(p)
  }
  const near = (g, i, r, f) => {
    const x = i % N
    const z = (i - x) / N
    const v = []
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (x + dx >= 0 && z + dz >= 0 && x + dx < N && z + dz < N) v.push(g[(z + dz) * N + x + dx])
    return f(v)
  }
  const mean = (v) => v.reduce((s, a) => s + a, 0) / v.length
  // Covered means at least a sixth of the typical number of points per cell.
  const counts = cells.map((c) => c.length)
  const typical = pct(counts.filter((c) => c > 8).sort((a, z) => a - z), 0.5)
  let solid = counts.map((c) => (c > typical / 6 ? 1 : 0))
  // Keep the one connected piece around the middle, with its small holes closed.
  solid = solid.map((_, i) => (near(solid, i, 1, mean) > 0.5 ? 1 : 0))
  const seen = new Uint8Array(N * N)
  let best = []
  for (let i = 0; i < N * N; i++) {
    if (!solid[i] || seen[i]) continue
    const piece = [i]
    seen[i] = 1
    for (let k = 0; k < piece.length; k++)
      for (const d of [1, -1, N, -N]) {
        const j = piece[k] + d
        if (j >= 0 && j < N * N && solid[j] && !seen[j]) {
          seen[j] = 1
          piece.push(j)
        }
      }
    if (piece.length > best.length) best = piece
  }
  let mask = new Float32Array(N * N)
  for (const i of best) mask[i] = 1
  mask = mask.map((_, i) => near(mask, i, 2, mean))
  // Ground: low points of each cell, opened so walls and tree crowns do not count, then smoothed.
  let h = cells.map((c) => (c.length > 8 ? pct(c.map((p) => p[0]).sort((a, z) => a - z), 0.12) : NaN))
  const inside = new Set(best)
  h = h.map((v, i) => (inside.has(i) ? v : NaN))
  const finite = (v) => v.filter((a) => !Number.isNaN(a))
  const low = h.map((v, i) => (Number.isNaN(v) ? v : near(h, i, 2, (a) => pct(finite(a).sort((m, k) => m - k), 0.15))))
  let ground = low.map((v, i) => (Number.isNaN(v) ? v : near(low, i, 2, (a) => mean(finite(a)))))
  let rgb = [1, 2, 3].map((k) =>
    cells.map((c, i) => {
      if (!inside.has(i)) return NaN
      const g = c.filter((p) => p[0] < ground[i] + 2.5)
      const w = g.reduce((s, p) => s + p[4], 0)
      return w ? g.reduce((s, p) => s + p[k] * p[4], 0) / w : NaN
    }),
  )
  const spread = (g) => {
    for (let k = 0; k < N && g.some(Number.isNaN); k++) g = g.map((v, i) => (Number.isNaN(v) ? near(g, i, 1, (a) => (finite(a).length ? mean(finite(a)) : NaN)) : v))
    return g
  }
  // Beyond the capture both fade evenly, colour towards its average.
  const relax = (g, pull) => {
    const known = g.map((v) => !Number.isNaN(v))
    const m = mean(finite(g))
    g = spread(g)
    for (let k = 0; k < 160; k++) g = g.map((v, i) => (known[i] ? v : near(g, i, 1, mean) * (1 - pull) + m * pull))
    return g
  }
  ground = relax(ground, 0)
  rgb = rgb.map((g) => relax(g, 0.01))
  const file = Buffer.alloc(N * N * 6)
  for (let i = 0; i < N * N; i++) {
    for (let k = 0; k < 3; k++) file[i * 4 + k] = Math.round(near(rgb[k], i, 1, mean) * 255)
    file[i * 4 + 3] = Math.round(mask[i] * 255)
    file.writeInt16LE(Math.max(-32000, Math.min(32000, Math.round(ground[i] * 100))), N * N * 4 + i * 2)
  }
  fs.mkdirSync(path.join(dataDir, 'patches'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'patches', place.id + '.bin'), zlib.deflateRawSync(file, { level: 9 }))
  const at = best.map((i) => Math.hypot(((i % N) + 0.5) * CELL - half, (Math.floor(i / N) + 0.5) * CELL - half)).sort((a, z) => a - z)
  const round = (v) => Math.round(v * 1000) / 1000
  const mid = near(ground, (N / 2) * N + N / 2, 2, mean)
  const info = {
    metric: true, points: n, center: [0, 0, 0], ground: round(mid), top: round(pct(pts.map((p) => p[1]).sort((a, z) => a - z), 0.98)),
    radius: round(pct(at, 0.8)), groundColor: rgb.map((g) => round(mean(best.map((i) => g[i])))), patch: { n: N, cell: CELL },
  }
  console.log(asset.url, 'metric, covers', best.length * CELL * CELL, 'm2, radius', info.radius, 'ground', info.ground, 'colour', info.groundColor.join())
  return info
}
for (const place of journey.places)
  for (const asset of place.assets) {
    if (asset.type !== 'splat') continue
    const file = folders.map((f) => path.join(f, path.basename(asset.url))).find((f) => fs.existsSync(f))
    if (!file) {
      console.warn('missing', asset.url)
      continue
    }
    const b = zlib.gunzipSync(fs.readFileSync(file))
    if (place.transform && place.transformCertain !== false) {
      out[asset.url] = { ...survey(place, asset, b), bytes: fs.statSync(file).size }
      continue
    }
    const version = b.readUInt32LE(4)
    const n = b.readUInt32LE(8)
    const frac = 1 / (1 << b[13])
    const pos = 16
    const alpha = pos + n * 9
    const col = alpha + n
    const scl = col + n * 3
    const step = Math.max(1, Math.floor(n / 100000))
    const up = UP[asset.url]
    const upright = up && between(up.map((v) => v / Math.hypot(...up)), [0, -1, 0])
    const pts = []
    for (let i = 0; i < n; i += step) {
      if (b[alpha + i] < 60) continue
      const o = pos + i * 9
      let c = [0, 1, 2].map((k) => (((b[o + k * 3] | (b[o + k * 3 + 1] << 8) | (b[o + k * 3 + 2] << 16)) << 8) >> 8) * frac)
      if (upright) c = turn(upright, c)
      const size = [0, 1, 2].map((k) => Math.exp(b[scl + i * 3 + k] / 16 - 10)).sort((a, z) => z - a)
      const rgb = [0, 1, 2].map((k) => Math.min(1, Math.max(0, 0.5 + 0.282095 * ((b[col + i * 3 + k] / 255 - 0.5) / 0.15))))
      pts.push([...c, ...rgb, Math.min(1, size[0] * size[1] * 4) * (b[alpha + i] / 255)])
    }
    const axis = (k) => pts.map((p) => p[k]).sort((a, z) => a - z)
    const ax = [axis(0), axis(1), axis(2)]
    // Median of everything, then re-centred on the dense core so far floaters do not pull it away.
    let c = ax.map((a) => pct(a, 0.5))
    let r = pts.map((p) => Math.hypot(p[0] - c[0], p[2] - c[2])).sort((a, z) => a - z)
    // The part worth looking at: captures orbit a subject, and half the points sit close to it.
    const core = Math.min(14, Math.max(2.2, pct(r, 0.5) * 1.3))
    const near = pts.filter((p) => Math.hypot(p[0] - c[0], p[2] - c[2]) < core)
    const ys = near.map((p) => p[1]).sort((a, z) => a - z)
    // Luma's y axis points down, so the ground is at the high end of y.
    const ground = pct(ys, 0.9)
    const g = near.filter((p) => Math.abs(p[1] - ground) < 0.12 * core)
    const mean = [3, 4, 5].map((k) => g.reduce((s, p) => s + p[k], 0) / Math.max(1, g.length))
    // Arrive from wherever the fewest points stand between the eye and the subject.
    const target = [c[0], Math.max(c[1], ground - 2), c[2]]
    let entry
    for (const dist of [1.2, 1.7, 2.3, 3, 3.8, 4.8, 6])
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * 2 * Math.PI
        const dir = [Math.sin(a) * 0.98, -0.2, Math.cos(a) * 0.98]
        let blocked = 0
        for (const p of pts) {
          const v = [p[0] - target[0], p[1] - target[1], p[2] - target[2]]
          const along = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]
          if (along < dist * 0.35 || along > dist + 0.5) continue
          const off = Math.hypot(v[0] - along * dir[0], v[1] - along * dir[1], v[2] - along * dir[2])
          const cone = 0.25 + Math.max(0, dist - along) * 0.4
          // Share of the view covered by this splat, scaled up for the ones not sampled.
          if (off < cone) blocked += (p[6] * step) / (Math.PI * cone * cone)
        }
        const score = Math.min(blocked, 12) * 1.5 + Math.abs(Math.log(dist / Math.min(4.2, Math.max(2.6, core)))) * 2.5
        if (!entry || score < entry.score) entry = { score, blocked, dir: dir.map((v) => Math.round(v * 1000) / 1000), dist }
      }
    const round = (v) => Math.round(v * 1000) / 1000
    out[asset.url] = {
      points: n,
      bytes: fs.statSync(file).size,
      center: c.map(round),
      ground: round(ground),
      top: round(pct(ys, 0.03)),
      radius: round(core),
      groundColor: mean.map(round),
      ...(upright && { upright: upright.map((v) => Math.round(v * 1e4) / 1e4) }),
      entry: { dir: entry.dir, dist: entry.dist },
    }
    const R = (p) => pct(r, p).toFixed(2)
    console.log(asset.url.padEnd(48), 'v' + version, 'sh' + b[12], n, 'c', c.map((v) => v.toFixed(2)).join(','), 'r25/50/70/90', R(0.25), R(0.5), R(0.7), R(0.9), 'entry', entry.dist, entry.blocked.toFixed(1), 'y', pct(ys, 0.03).toFixed(2), ground.toFixed(2))
  }
fs.writeFileSync(path.join(dataDir, 'splat-info.json'), JSON.stringify(out))
