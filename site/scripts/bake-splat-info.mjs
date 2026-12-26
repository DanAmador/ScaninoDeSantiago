// Reads every splat named in journey.json once and stores a tiny summary (centre, size, ground,
// average ground colour) so the site can stand it on the terrain before the 15 MB file has arrived.
// Captures with a transform in journey.json (drone scenes, in metres) also get a patch file: ground
// height, ground colour and coverage every 4 m, which the terrain uses to grow into the capture.
// Usage: node scripts/bake-splat-info.mjs [luma-vakner ...]     no ids: all. With ids the entries of all others stay as they are:
// after a scan was replaced by a newly trained one, whose file has another name.
// Looks in ../public/splats and in the folders named by SPLAT_DIRS, here or in site/.env.local. CAMINO_DATA: another folder of journey.json.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { bubble, wideable } from './bubble.mjs'
import { pct, survey, turn } from './ground.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const env = path.join(here, '../.env.local')
const extra = fs.existsSync(env) ? /^SPLAT_DIRS=(.*)$/m.exec(fs.readFileSync(env, 'utf8'))?.[1] ?? '' : ''
const folders = [path.join(here, '../../public/splats'), ...(process.env.SPLAT_DIRS ?? extra).trim().split(';').filter(Boolean)]
const dataDir = process.env.CAMINO_DATA || path.join(here, '../public/data')
const only = process.argv.slice(2)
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
const out = only.length ? JSON.parse(fs.readFileSync(path.join(dataDir, 'splat-info.json'), 'utf8')) : {}
for (const id of only) if (!journey.places.some((p) => p.id === id)) throw new Error(`journey.json has no place ${id}`)

for (const place of journey.places)
  for (const asset of only.length && !only.includes(place.id) ? [] : place.assets) {
    if (asset.type !== 'splat') continue
    const file = folders.map((f) => path.join(f, path.basename(asset.url))).find((f) => fs.existsSync(f))
    if (!file) {
      console.warn('missing', asset.url)
      continue
    }
    const b = zlib.gunzipSync(fs.readFileSync(file))
    if (place.transform && place.transformCertain !== false) {
      const { info, file: patch, covers } = survey(place, b)
      fs.mkdirSync(path.join(dataDir, 'patches'), { recursive: true })
      fs.writeFileSync(path.join(dataDir, 'patches', place.id + '.bin'), patch)
      console.log(asset.url, 'metric, covers', covers, 'm2, radius', info.radius, 'ground', info.ground, 'colour', info.groundColor.join())
      out[asset.url] = { ...info, bytes: fs.statSync(file).size }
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
    // The ground around the subject, for scans that are shown wider than that (src/world/wide.ts).
    if (wideable(place)) {
      const { around, file: patch } = bubble(place, b)
      fs.mkdirSync(path.join(dataDir, 'patches'), { recursive: true })
      fs.writeFileSync(path.join(dataDir, 'patches', place.id + '.bin'), patch)
      out[asset.url].around = around
    }
    const R = (p) => pct(r, p).toFixed(2)
    console.log(asset.url.padEnd(48), 'v' + version, 'sh' + b[12], n, 'c', c.map((v) => v.toFixed(2)).join(','), 'r25/50/70/90', R(0.25), R(0.5), R(0.7), R(0.9), 'entry', entry.dist, entry.blocked.toFixed(1), 'y', pct(ys, 0.03).toFixed(2), ground.toFixed(2))
  }
fs.writeFileSync(path.join(dataDir, 'splat-info.json'), JSON.stringify(out))
