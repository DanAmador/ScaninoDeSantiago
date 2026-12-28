// As shown-phone.mjs, for an indoor scan that has a room (places[].room, see src/world/room.ts): all that lies between its walls stays, as far as
// the page draws it. The ball of sky, the blurs and what the phone saw through the windows go. Two files, so that pipeline/compress.py can thin
// the second one alone, if there are too many points:
//   <name>.near.spz  the subject with what stands around it, up to 1.2 times stand.edge
//   <name>.far.spz   the rest of the room
//   node scripts/shown-room.mjs <scan.spz> <job.json> <name> [the whole scan, if the first is a cleaned copy]
// job: { place: { transform, stand: { focus, edge } }, room }
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { without } from '../src/studio/clean/cut.js'
import { ROOM, load } from './rule.mjs'

const [scan, job, name, whole = scan] = process.argv.slice(2)
if (!name || /\.spz$/.test(name)) throw new Error('usage: shown-room.mjs <scan.spz> <job.json> <name>')
const { place: p, room } = JSON.parse(fs.readFileSync(job, 'utf8'))
const { along, holds } = await load(ROOM, path.dirname(name))
const { scale = 1, rotation, offset = [0, 0, 0] } = p.transform
const { focus, edge } = p.stand
let [x, y, z, w] = rotation
const l = Math.hypot(x, y, z, w)
;[x, y, z, w] = [x / l, y / l, z / l, w / l]
const M = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]

const b = zlib.gunzipSync(fs.readFileSync(scan))
const count = b.readUInt32LE(8), frac = 1 / (1 << b[13]), scl = 16 + count * 13
const raw = (f, i, k) => { const o = 16 + i * 9 + k * 3; return ((f[o] | (f[o + 1] << 8) | (f[o + 2] << 16)) << 8) >> 8 }
/** Luma ends its files with a ball of sky, as in shown-phone.mjs. */
const sky = (() => {
  const f = whole === scan ? b : zlib.gunzipSync(fs.readFileSync(whole))
  const all = f.readUInt32LE(8), first = all - 50000, k = 1 / (1 << f[13])
  if (first < 1000) return () => false
  const far = (g, i, s) => Math.hypot(raw(g, i, 0), raw(g, i, 1), raw(g, i, 2)) * s
  let [lo, hi] = [Infinity, 0]
  for (let i = first; i < all; i++) { const d = far(f, i, k); lo = Math.min(lo, d); hi = Math.max(hi, d) }
  return hi - lo < 0.01 * hi ? (i) => { const d = far(b, i, frac); return d > lo * 0.999 && d < hi * 1.001 } : () => false
})()

const gone = { near: new Uint8Array(count).fill(1), far: new Uint8Array(count).fill(1) }, n = { near: 0, far: 0 }
for (let i = 0; i < count; i++) {
  if (sky(i)) continue
  const c = [0, 1, 2].map((k) => raw(b, i, k) * frac * scale)
  const at = [0, 1, 2].map((r) => M[r * 3] * c[0] + M[r * 3 + 1] * c[1] + M[r * 3 + 2] * c[2] + offset[r])
  if (!holds(room, along(room, at), Math.exp(Math.max(b[scl + i * 3], b[scl + i * 3 + 1], b[scl + i * 3 + 2]) / 16 - 10) * scale)) continue
  const kind = Math.hypot(at[0] - focus[0], at[2] - focus[2]) < 1.2 * edge ? 'near' : 'far'
  gone[kind][i] = 0
  n[kind]++
}
if (n.near + n.far < 1000) throw new Error(`only ${n.near + n.far} of ${count} points lie in the room: does the scan stand where it should?`)
for (const k of ['near', 'far']) if (n[k]) fs.writeFileSync(`${name}.${k}.spz`, zlib.gzipSync(without(b, gone[k]), { level: 1 }))
// The middle of the subject and its radius in the measure of the file, for the order in which its points arrive.
const mid = [0, 1, 2].map((c) => [0, 1, 2].reduce((s, r) => s + M[r * 3 + c] * (focus[r] - offset[r]), 0) / scale)
console.log(JSON.stringify({ points: count, ...n, middle: [...mid, edge / scale] }))
