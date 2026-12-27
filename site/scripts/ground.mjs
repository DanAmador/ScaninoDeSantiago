// Measures the ground a drone scan stands on, so that the land can grow into it. Used by bake-splat-info.mjs for what is
// published, and by pipeline/progress.py for versions that are not:
//   node scripts/ground.mjs <scan.spz> <place.json> <folder>   writes info.json and patch.bin
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

export const turn = ([x, y, z, w], [a, b, c]) => {
  const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]
  return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]]
}
export const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]

/** The ground of a metric scene (one with a transform). Everything below is in metres east, up and south of the place.
 *  b: the unpacked .spz. Gives its entry in splat-info.json, and its patch as a file for the site. */
export function survey(place, b) {
  const n = b.readUInt32LE(8)
  const frac = 1 / (1 << b[13])
  const t = place.transform
  const q = t.rotation ?? [0, 0, 0, 1]
  const scale = t.scale ?? 1
  const offset = t.offset ?? [0, 0, 0]
  const alpha = 16 + n * 9
  const col = alpha + n
  const scl = col + n * 3
  const N = 128 // HOLE in src/world/shared.ts relies on this
  const CELL = 4
  const half = (N * CELL) / 2
  const cells = Array.from({ length: N * N }, () => [])
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = b[alpha + i] / 255
    if (a < 0.35) continue
    const [, wide, size] = [0, 1, 2].map((k) => Math.exp(b[scl + i * 3 + k] / 16 - 10) * scale).sort((m, k) => m - k)
    if (size > 4) continue
    const o = 16 + i * 9
    const raw = [0, 1, 2].map((k) => (((b[o + k * 3] | (b[o + k * 3 + 1] << 8) | (b[o + k * 3 + 2] << 16)) << 8) >> 8) * frac)
    const p = turn(q, raw).map((v, k) => v * scale + offset[k])
    const cx = Math.floor((p[0] + half) / CELL)
    const cz = Math.floor((p[2] + half) / CELL)
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue
    const c = [0, 1, 2].map((k) => Math.min(1, Math.max(0, 0.5 + 0.282095 * ((b[col + i * 3 + k] / 255 - 0.5) / 0.15))))
    cells[cz * N + cx].push([p[1], ...c, a, wide * size * a, size])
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
  /** The one connected piece around the middle, with its small holes closed. */
  const whole = (counted) => {
    const solid = counted.map((_, i) => (near(counted, i, 1, mean) > 0.5 ? 1 : 0))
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
    if (!best.length) throw new Error('too few points to find any ground')
    return best
  }
  const thick = counts.map((c) => (c > typical / 6 ? 1 : 0))
  let best = whole(thick)
  // Ground: low points of each cell, opened so walls and tree crowns do not count, then smoothed.
  let h = cells.map((c) => (c.length > 8 ? pct(c.map((p) => p[0]).sort((a, z) => a - z), 0.12) : NaN))
  let inside = new Set(best)
  h = h.map((v, i) => (inside.has(i) ? v : NaN))
  const finite = (v) => v.filter((a) => !Number.isNaN(a))
  const rank = (g, p) => g.map((v, i) => (Number.isNaN(v) ? v : near(g, i, 2, (a) => pct(finite(a).sort((m, k) => m - k), p))))
  // First down to what is low in 20 m around, then up again as far as the cells themselves are: without the way back every slope, dune and bank
  // came out as low as its foot, a metre and more under what is seen, and the scan stood on a step above the land. Not further up than the
  // slope around explains, or the land would climb onto roofs and crowns that stand close together.
  const foot = rank(h, 0.15)
  const deep = foot.map((v, i) => (Number.isNaN(v) ? v : near(foot, i, 2, (a) => mean(finite(a)))))
  const even = deep.map((v, i) => (Number.isNaN(v) ? v : near(deep, i, 1, (a) => mean(finite(a)))))
  const lean = (i, d) => { const [a, b] = [even[i - d], even[i + d]].map((v) => (Number.isFinite(v) ? v : even[i])); return (b - a) / (2 * CELL) }
  const low = rank(foot, 0.85).map((v, i) => Math.min(v, h[i]))
  let ground = low.map((v, i) => (Number.isNaN(v) ? v : Math.min(near(low, i, 1, (a) => mean(finite(a))), h[i] + 0.1, deep[i] + 0.4 + 4 * Math.hypot(lean(i, 1), lean(i, N)))))
  // Where a drone looked out over the sea, large blue pieces of sea and sky hang low over the beach and the dunes. A cell that is mostly painted by
  // them shows no ground: the land of the site is better there. Pools lie on the ground, and blue walls are made of small points.
  const hangs = cells.map((c, i) => {
    if (!inside.has(i)) return false
    let [all, blue, large] = [0, 0, 0]
    for (const [y, r, g, b_, , area, size] of c) {
      const up = y - ground[i]
      if (up < -1 || up > 14) continue
      all += area
      if (up < 1.2 || b_ - r < 0.22 || b_ - g < 0.06) continue
      blue += area
      if (size > 0.5) large += area
    }
    return blue > 3 && blue > 0.5 * all && large > 0.9 * blue
  })
  if (hangs.includes(true)) {
    best = whole(thick.map((v, i) => (hangs[i] ? 0 : v)))
    inside = new Set(best)
    ground = ground.map((v, i) => (inside.has(i) ? v : NaN))
  }
  let mask = new Float32Array(N * N)
  for (const i of best) mask[i] = 1
  mask = mask.map((_, i) => near(mask, i, 2, mean))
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
  const at = best.map((i) => Math.hypot(((i % N) + 0.5) * CELL - half, (Math.floor(i / N) + 0.5) * CELL - half)).sort((a, z) => a - z)
  const round = (v) => Math.round(v * 1000) / 1000
  const mid = near(ground, (N / 2) * N + N / 2, 2, mean)
  const info = {
    metric: true, points: n, center: [0, 0, 0], ground: round(mid), top: round(pct(pts.map((p) => p[1]).sort((a, z) => a - z), 0.98)),
    radius: round(pct(at, 0.8)), groundColor: rgb.map((g) => round(mean(best.map((i) => g[i])))), patch: { n: N, cell: CELL },
  }
  return { info, file: zlib.deflateRawSync(file, { level: 9 }), covers: best.length * CELL * CELL }
  }

  if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    const [scan, place, folder] = process.argv.slice(2)
    const { info, file } = survey(JSON.parse(fs.readFileSync(place, 'utf8')), zlib.gunzipSync(fs.readFileSync(scan)))
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'patch.bin'), file)
    fs.writeFileSync(path.join(folder, 'info.json'), JSON.stringify({ ...info, bytes: fs.statSync(scan).size }))
  }
