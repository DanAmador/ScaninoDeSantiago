// Which points of a scan are taken away: by shapes, and by the rules that find floaters. Plain script on purpose: the page
// (cut.worker.ts), the build step for visitors (scripts/clean.mjs) and the tests all run this one file, on any Node. live.ts has
// the same decision for the graphics card.
//
// A shape is { kind: 'ball' | 'box' | 'cylinder' | 'plane', at, size, turn?, keep?, off? }, in metres east, up and south of the
// place, as the scan was measured: moving or turning the whole scan by hand (scene.shift) takes its shapes along.
//   size   half of what it measures along its own three axes. A ball has three times the same.
//   turn   radians: round the upright, then leaning south, then leaning west. (Euler, order YXZ)
//   keep   only what is inside stays. A plane has "inside" below it.
// A point goes if any shape takes it, or if there are shapes that keep and it is in none of them. So their order does not matter.

export const KINDS = ['ball', 'box', 'cylinder', 'plane']
/** A hair more than the edge itself, so that a point exactly on it is inside for everybody who counts. */
export const EDGE = 2e-4
export const MOST = 40

const rot = ([x, y, z, w]) => {
  const l = Math.hypot(x, y, z, w) || 1
  ;[x, y, z, w] = [x / l, y / l, z / l, w / l]
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]
}
/** The three axes of a shape as rows: the way back from metres to the shape. */
export function axes([a = 0, b = 0, c = 0] = []) {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)]
  return [[ca * cc + sa * sb * sc, cb * sc, ca * sb * sc - sa * cc], [sa * sb * cc - ca * sc, cb * cc, ca * sb * cc + sa * sc], [sa * cb, -sb, ca * cb]]
}
/** For each shape that is on, 16 numbers: three rows that turn a spot of the scan's file into the shape's own measure, where its
 *  edge lies at 1, then kind, keep, and its place in the list. transform: that of the place, without scene.shift. */
export function table(shapes, transform) {
  const { scale = 1, rotation = [0, 0, 0, 1], offset = [0, 0, 0] } = transform ?? {}
  const R = rot(rotation)
  const out = []
  shapes.forEach((s, i) => {
    if (s.off) return
    const size = s.kind === 'plane' ? [1, 1, 1] : s.size
    axes(s.turn).forEach((a, k) => {
      const d = Math.max(size[k], 1e-3)
      for (let c = 0; c < 3; c++) out.push(((a[0] * R[c] + a[1] * R[3 + c] + a[2] * R[6 + c]) * scale) / d)
      out.push((a[0] * (offset[0] - s.at[0]) + a[1] * (offset[1] - s.at[1]) + a[2] * (offset[2] - s.at[2])) / d)
    })
    out.push(KINDS.indexOf(s.kind), s.keep ? 1 : 0, i, 0)
  })
  return Float32Array.from(out)
}
/** Is a spot inside shape b of the table? */
export function inside(t, b, x, y, z) {
  const o = b * 16
  const u = t[o] * x + t[o + 1] * y + t[o + 2] * z + t[o + 3]
  const v = t[o + 4] * x + t[o + 5] * y + t[o + 6] * z + t[o + 7]
  const w = t[o + 8] * x + t[o + 9] * y + t[o + 10] * z + t[o + 11]
  const kind = t[o + 12]
  if (kind === 3) return v <= EDGE
  if (kind === 0) return u * u + v * v + w * w <= 1 + 2 * EDGE
  if (kind === 1) return Math.max(Math.abs(u), Math.abs(v), Math.abs(w)) <= 1 + EDGE
  return u * u + w * w <= 1 + 2 * EDGE && Math.abs(v) <= 1 + EDGE
}
/** From which score on a point counts as a floater. Above 255: none does. */
export const limit = (loose) => (loose > 0 ? 256 - Math.round(Math.min(1, loose) * 254) : 999)

/** The decision for every point. gone: 1 where it goes. each: points a shape of the list takes, whatever the others do. */
export function sift(points, shapes, transform, loose = 0, score) {
  const { n, pos } = points
  const t = table(shapes, transform)
  const m = t.length / 16
  const from = limit(loose)
  const gone = new Uint8Array(n)
  const each = new Array(shapes.length).fill(0)
  const own = new Uint32Array(m)
  let keepers = false
  for (let b = 0; b < m; b++) if (t[b * 16 + 13] && t[b * 16 + 12] !== 3) keepers = true
  let [all, byRules] = [0, 0]
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]
    let away = false
    let kept = false
    for (let b = 0; b < m; b++) {
      const within = inside(t, b, x, y, z)
      const keep = t[b * 16 + 13] === 1
      if (within !== keep) own[b]++
      if (keep && t[b * 16 + 12] !== 3) kept ||= within
      else away ||= within !== keep
    }
    if (keepers && !kept) away = true
    if (score && score[i] >= from) {
      byRules++
      away = true
    }
    if (away) {
      gone[i] = 1
      all++
    }
  }
  for (let b = 0; b < m; b++) each[t[b * 16 + 14]] = own[b]
  return { gone, all, each, loose: byRules }
}

// ---- reading and writing .spz
const halves = new Float32Array(65536)
for (let i = 0; i < 65536; i++) {
  const e = (i >> 10) & 31
  halves[i] = (i >> 15 ? -1 : 1) * (e === 0 ? (i & 1023) * 2 ** -24 : e === 31 ? Infinity : (1 + (i & 1023) / 1024) * 2 ** (e - 15))
}
const f32 = new Float32Array(1)
const u32 = new Uint32Array(f32.buffer)
/** The nearest number of 16 bits, which is how the page keeps the positions. The build step decides on the same ones. */
function short(v) {
  f32[0] = v
  const x = u32[0]
  const s = (x >>> 16) & 0x8000
  const e = ((x >>> 23) & 255) - 112
  if (e >= 31) return halves[s | 0x7bff]
  if (e <= 0) return (s ? -1 : 1) * Math.round(Math.abs(v) * 2 ** 24) * 2 ** -24
  const m = x & 0x7fffff
  let h = (e << 10) | (m >>> 13)
  const rest = m & 0x1fff
  if (rest > 0x1000 || (rest === 0x1000 && h & 1)) h++
  return halves[s | h]
}
/** Where the blocks of an unpacked .spz lie: [start, bytes for each point]. */
function blocks(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const version = view.getUint32(4, true)
  if (view.getUint32(0, true) !== 0x5053474e || (version !== 2 && version !== 3)) throw new Error('not a scan that can be cleaned (.spz, version 2 or 3)')
  const n = view.getUint32(8, true)
  const sh = [0, 9, 24, 45][b[12]] ?? 0
  let at = 16
  const list = [9, 1, 3, 3, version === 3 ? 4 : 3, sh].map((w) => { const from = at; at += w * n; return [from, w] })
  if (at > b.length) throw new Error('the scan is cut short')
  return { n, frac: 2 ** -b[13], list, end: at }
}
/** pos: positions as the page has them. size: the longest side of each point. solid: 0 to 255. All in the file's own units. */
export function read(b) {
  const { n, frac, list: [[P], [A], , [S]] } = blocks(b)
  const pos = new Float32Array(n * 3)
  const size = new Float32Array(n)
  const long = Float32Array.from({ length: 256 }, (_, i) => Math.exp(i / 16 - 10))
  for (let i = 0; i < n * 3; i++) {
    const o = P + i * 3
    pos[i] = short((((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) << 8) >> 8) * frac)
  }
  for (let i = 0, o = S; i < n; i++, o += 3) size[i] = long[Math.max(b[o], b[o + 1], b[o + 2])]
  return { n, pos, size, solid: b.slice(A, A + n) }
}
/** The same file without the points that go. What stays is copied as it is. */
export function without(b, gone) {
  const { n, list, end } = blocks(b)
  let left = 0
  for (let i = 0; i < n; i++) left += 1 - gone[i]
  const out = new Uint8Array(16 + list.reduce((sum, [, w]) => sum + w, 0) * left + b.length - end)
  out.set(b.subarray(0, 16))
  new DataView(out.buffer).setUint32(8, left, true)
  let to = 16
  for (const [from, w] of list) for (let i = 0; i < n; i++) if (!gone[i]) {
    for (let k = 0; k < w; k++) out[to + k] = b[from + i * w + k]
    to += w
  }
  out.set(b.subarray(end), to)
  return out
}

// ---- finding floaters
const mix = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const middle = (l, q = 0.5) => l.sort()[Math.min(l.length - 1, Math.floor(l.length * q))] ?? 0
export const REASONS = ['lonely', 'large', 'far']
/** Gives every point a score from 0 to 255, by three measured rules. The strongest counts.
 *    lonely  it belongs to a small group with nothing around it, or stands alone
 *    large   a big, see-through puff where little else is
 *    far     it lies far outside of the scan. Where a good share of the points does, that is no dirt but the sky and the
 *            houses behind, which phone scans have: such a background is left alone.
 *  Everything is measured against the size of the scan itself, so the rules fit a statue as well as a valley. */
export function judge({ n, pos, size, solid }) {
  // Where the scan is, and how large: half of the points that can be seen lie nearer to the middle than R.
  const step = Math.max(1, Math.floor(n / 60000))
  const some = []
  for (let i = 0; i < n; i += step) if (solid[i] > 76) some.push(i)
  if (!some.length) some.push(0)
  const mid = [0, 1, 2].map((k) => middle(Float32Array.from(some, (i) => pos[i * 3 + k])))
  const away = (i) => Math.hypot(pos[i * 3] - mid[0], pos[i * 3 + 1] - mid[1], pos[i * 3 + 2] - mid[2])
  const R = middle(Float32Array.from(some, away), 0.5) || 1
  // Little boxes of R / 40, those that hold something kept in a table of open addresses.
  const cell = R / 40
  const W = 1024
  const spot = (i, k) => Math.floor((pos[i * 3 + k] - mid[k]) / cell) + W / 2
  const room = 1 << Math.ceil(Math.log2(n * 1.5 + 1024))
  const key = new Int32Array(room).fill(-1)
  const num = new Int32Array(room)
  const find = (x, y, z, make) => {
    const id = (z * W + y) * W + x
    let h = (Math.imul(id, 0x9e3779b1) >>> 0) & (room - 1)
    while (key[h] !== id) {
      if (key[h] === -1) {
        if (make < 0) return -1
        key[h] = id
        num[h] = make
        return make
      }
      h = (h + 1) & (room - 1)
    }
    return num[h]
  }
  const box = new Int32Array(n).fill(-1)
  const at = []
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [spot(i, 0), spot(i, 1), spot(i, 2)]
    if (x < 1 || y < 1 || z < 1 || x >= W - 1 || y >= W - 1 || z >= W - 1) continue
    const b = find(x, y, z, at.length / 3)
    if (b * 3 === at.length) at.push(x, y, z)
    box[i] = b
  }
  const m = at.length / 3
  /** Small solid points in each box: they make up things. */
  const firm = new Uint32Array(m)
  for (let i = 0; i < n; i++) if (box[i] >= 0 && solid[i] > 64 && size[i] < cell * 1.5) firm[box[i]]++
  // Boxes that touch belong together. One single point is no bridge.
  const up = Int32Array.from({ length: m }, (_, i) => i)
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i }
  const around = new Float32Array(m)
  for (let b = 0; b < m; b++) {
    const [x, y, z] = [at[b * 3], at[b * 3 + 1], at[b * 3 + 2]]
    let sum = 0
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const o = find(x + dx, y + dy, z + dz, -1)
      if (o < 0) continue
      sum += firm[o]
      if (o < b && firm[b] > 1 && firm[o] > 1) up[top(o)] = top(b)
    }
    around[b] = sum
  }
  const many = new Uint32Array(m)
  for (let b = 0; b < m; b++) many[top(b)] += firm[b]
  const body = Math.max(50, n * 0.01)
  const usual = middle(Float32Array.from(around).filter((v) => v > 0)) || 1
  let beyond = 0
  for (const i of some) if (away(i) > 4 * R) beyond++
  const backdrop = beyond > some.length * 0.025
  const score = new Uint8Array(n)
  const why = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const b = box[i]
    const near = b < 0 ? 0 : around[b]
    const group = b < 0 ? 0 : firm[b] > 1 ? many[top(b)] : Math.min(near, body)
    // Alone, or in a small group. A single speck close to a large thing is a part of it.
    const lonely = b >= 0 && firm[b] <= 1 ? 0.95 * (1 - mix(0, usual * 0.2, near)) : 0.98 * (1 - Math.min(1, Math.log(1 + group) / Math.log(1 + body)))
    const thin = 1 - solid[i] / 255
    // A large one counts most where there is next to nothing around it: single puffs of sky and mist.
    const wide = size[i] / cell
    const large = Math.max(mix(1.5, 7, wide) * (0.35 + 0.65 * thin) * (1 - 0.55 * mix(usual * 0.3, usual * 2, near)), 0.95 * mix(0.8, 2, wide) * (1 - mix(usual * 0.03, usual * 0.25, near)))
    const out = away(i) / R
    const far = backdrop ? 0 : mix(3, 9, out)
    const w = far > lonely && far > large ? 2 : large > lonely ? 1 : 0
    score[i] = Math.round((w === 2 ? far : w ? large : lonely) * (backdrop ? 1 - mix(2.5, 4, out) : 1) * 255)
    why[i] = w
  }
  /** The loose group at a spot of the file: its middle and half its size. Nothing: it belongs to the scan itself. */
  const group = (p) => {
    const c = [0, 1, 2].map((k) => Math.floor((p[k] - mid[k]) / cell) + W / 2)
    let best = -1
    let far = Infinity
    for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const o = find(c[0] + dx, c[1] + dy, c[2] + dz, -1)
      const d = dx * dx + dy * dy + dz * dz
      if (o >= 0 && firm[o] && d < far) [best, far] = [o, d]
    }
    if (best < 0 || many[top(best)] > body) return
    const root = top(best)
    const list = []
    for (let i = 0; i < n; i++) if (box[i] >= 0 && top(box[i]) === root) list.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], size[i]])
    return { points: list, cell }
  }
  return { score, why, group, backdrop, cell, R, mid }
}
