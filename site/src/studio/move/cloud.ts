// The points of a splat, sorted so that a ray finds what it meets at once, and a coarse picture of where walls and ground
// are. No page and no drawing in here: it runs in a worker (cloud.worker.ts) and in the tests. All in the splat's own axes.

import type { Encoding } from '../../world/sight'

export type V3 = [number, number, number]
export interface Cloud {
  n: number
  packed: Uint32Array
  /** Middle and radius of every 64 points, and of every 32 of those. */
  balls: Float32Array
  heaps: Float32Array
  enc: Encoding
  /** Where most of the scan is, and how far out from there. */
  mid: V3
  radius: number
  up: V3
  /** Two directions across, and up: the boxes and the ground are counted along these. */
  axes: [V3, V3, V3]
  /** Little boxes with the number of points in each, and from how many on it counts as solid. */
  box: { from: V3; size: number; n: V3; count: Uint16Array; solid: number }
  /** Height of the ground. NaN where none was seen. */
  floor: { from: [number, number]; size: number; n: number; h: Float32Array }
}

const PACK = 64
const HEAP = 32
/** Spark draws a point out to here, squared and in units of its size. */
const EDGE = 6.5
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

let halves: Float32Array | undefined
function half() {
  if (halves) return halves
  halves = new Float32Array(65536)
  for (let i = 0; i < 65536; i++) {
    const e = (i >> 10) & 31
    const m = i & 1023
    halves[i] = (i >> 15 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : e === 31 ? NaN : (1 + m / 1024) * 2 ** (e - 15))
  }
  return halves
}
const sizes = (e: Encoding) => Float32Array.from({ length: 256 }, (_, i) => (i ? Math.exp(e.lnScaleMin + ((i - 1) * (e.lnScaleMax - e.lnScaleMin)) / 254) : 0))
const largest = (w3: number, size: Float32Array) => size[Math.max(w3 & 255, (w3 >>> 8) & 255, (w3 >>> 16) & 255)]
const middle = (l: Float32Array | number[], q = 0.5) => Float32Array.from(l).sort()[Math.min(l.length - 1, Math.floor(l.length * q))] ?? 0

/** Three numbers of ten bits woven into one, so that points close together come close together in the list. */
const weave = (v: number) => {
  v = (v | (v << 16)) & 0x030000ff
  v = (v | (v << 8)) & 0x0300f00f
  v = (v | (v << 4)) & 0x030c30c3
  return (v | (v << 2)) & 0x09249249
}

export function digest(packed: Uint32Array, n: number, enc: Encoding, up: V3, core?: { at: V3; radius: number }): Cloud {
  const f = half()
  const size = sizes(enc)
  const dense = (i: number) => (packed[i * 4] >>> 24) * (enc.lodOpacity ? 2 : 1) > 76
  const at = (i: number): V3 => [f[packed[i * 4 + 1] & 65535], f[packed[i * 4 + 1] >>> 16], f[packed[i * 4 + 2] & 65535]]

  // ---- where the place is, unless that is known: most points lie nearer to the middle than the radius says
  const some: V3[] = []
  for (let i = 0, step = Math.max(1, Math.floor(n / 30000)); i < n; i += step) if (dense(i)) some.push(at(i))
  if (!some.length) some.push([0, 0, 0])
  const mid = core?.at ?? [0, 1, 2].map((k) => middle(some.map((p) => p[k]))) as V3
  const radius = core?.radius ?? (middle(some.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2])), 0.6) || 1)

  // ---- sorted
  const key = new Uint32Array(n)
  const wide = radius * 6
  const cell = (v: number) => Math.max(0, Math.min(1023, Math.floor((v / wide + 1) * 512)))
  for (let i = 0; i < n; i++) {
    const [x, y, z] = at(i)
    const k = (weave(cell(x - mid[0])) | (weave(cell(y - mid[1])) << 1) | (weave(cell(z - mid[2])) << 2)) >>> 0
    // Very large ones keep to themselves, or they would blow up the balls of their neighbours.
    key[i] = largest(packed[i * 4 + 3], size) > radius / 12 ? (k | 0x40000000) >>> 0 : k
  }
  let order = new Uint32Array(n)
  let other = new Uint32Array(n)
  for (let i = 0; i < n; i++) order[i] = i
  for (const shift of [0, 11, 22]) {
    const start = new Uint32Array(2049)
    for (let i = 0; i < n; i++) start[((key[i] >>> shift) & 2047) + 1]++
    for (let i = 0; i < 2048; i++) start[i + 1] += start[i]
    for (let i = 0; i < n; i++) other[start[(key[order[i]] >>> shift) & 2047]++] = order[i]
    ;[order, other] = [other, order]
  }
  const sorted = new Uint32Array(n * 4)
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) sorted[i * 4 + k] = packed[order[i] * 4 + k]
  packed = sorted

  // ---- balls
  const balls = around(Math.ceil(n / PACK), (b, add) => {
    for (let i = b * PACK; i < Math.min(n, (b + 1) * PACK); i++) add(...at(i), largest(packed[i * 4 + 3], size) * Math.sqrt(EDGE))
  })
  const heaps = around(Math.ceil(balls.length / 4 / HEAP), (b, add) => {
    for (let i = b * HEAP; i < Math.min(balls.length / 4, (b + 1) * HEAP); i++) add(balls[i * 4], balls[i * 4 + 1], balls[i * 4 + 2], balls[i * 4 + 3])
  })

  // ---- little boxes, and the ground, from all that is solid enough
  const across = (Math.abs(up[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]).map((v, k, l) => v - up[k] * dot(l, up))
  const long = Math.hypot(...across)
  const A = across.map((v) => v / long) as V3
  const B: V3 = [up[1] * A[2] - up[2] * A[1], up[2] * A[0] - up[0] * A[2], up[0] * A[1] - up[1] * A[0]]
  const axes: [V3, V3, V3] = [A, B, up]
  const span = radius * 1.4
  const N: V3 = [144, 144, 64]
  const edge = (span * 2) / N[0]
  const zero = axes.map((q) => dot(mid, q))
  const from: V3 = [zero[0] - span, zero[1] - span, zero[2] - (edge * N[2]) / 2]
  const count = new Uint16Array(N[0] * N[1] * N[2])
  const M = 96
  const wideCell = (span * 2) / M
  const cellOf = new Int32Array(n).fill(-1)
  const many = new Uint32Array(M * M + 1)
  for (let i = 0; i < n; i++) {
    if (!dense(i) || largest(packed[i * 4 + 3], size) > edge * 2) continue
    const p = at(i)
    const [u, v, w] = [dot(p, A) - from[0], dot(p, B) - from[1], dot(p, up) - from[2]]
    if (!(u >= 0 && v >= 0 && u < span * 2 && v < span * 2)) continue
    const g = Math.floor(v / wideCell) * M + Math.floor(u / wideCell)
    cellOf[i] = g
    many[g + 1]++
    const z = Math.floor(w / edge)
    const k = (z * N[1] + Math.floor(v / edge)) * N[0] + Math.floor(u / edge)
    if (z >= 0 && z < N[2] && count[k] < 65535) count[k]++
  }
  const filled: number[] = []
  for (let k = 0; k < count.length; k += 3) if (count[k]) filled.push(count[k])
  const solid = Math.max(3, middle(filled, 0.6))
  for (let i = 0; i < M * M; i++) many[i + 1] += many[i]
  const heights = new Float32Array(many[M * M])
  const next = many.slice()
  for (let i = 0; i < n; i++) if (cellOf[i] >= 0) heights[next[cellOf[i]]++] = dot(at(i), up)
  const h = new Float32Array(M * M).fill(NaN)
  for (let i = 0; i < M * M; i++) {
    const own = heights.subarray(many[i], many[i + 1])
    // The very lowest are specks under the ground.
    if (own.length >= 5) h[i] = own.sort()[Math.max(2, Math.floor(own.length * 0.08))]
  }
  return { n, packed, balls, heaps, enc, mid, radius, up, axes, box: { from, size: edge, n: N, count, solid }, floor: { from: [from[0], from[1]], size: wideCell, n: M, h } }
}

/** Balls around groups of things that have a middle and a radius themselves. */
function around(n: number, each: (b: number, add: (x: number, y: number, z: number, r: number) => void) => void) {
  const out = new Float32Array(n * 4)
  for (let b = 0; b < n; b++) {
    let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    each(b, (x, y, z) => {
      x0 = Math.min(x0, x), y0 = Math.min(y0, y), z0 = Math.min(z0, z)
      x1 = Math.max(x1, x), y1 = Math.max(y1, y), z1 = Math.max(z1, z)
    })
    const [cx, cy, cz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
    let most = 0
    each(b, (x, y, z, r) => (most = Math.max(most, Math.hypot(x - cx, y - cy, z - cz) + r)))
    out.set([cx, cy, cz, most], b * 4)
  }
  return out
}

/** Points in the little box around p and its neighbours; -1 outside of all boxes. */
export function crowd({ axes, box: { from, size, n, count } }: Cloud, p: V3, reach = 1, up = reach) {
  const c = axes.map((q, k) => Math.floor((dot(p, q) - from[k]) / size))
  if (c.some((v, k) => v < 0 || v >= n[k])) return -1
  let sum = 0
  for (let z = Math.max(0, c[2] - up); z <= Math.min(n[2] - 1, c[2] + up); z++)
    for (let y = Math.max(0, c[1] - reach); y <= Math.min(n[1] - 1, c[1] + reach); y++)
      for (let x = Math.max(0, c[0] - reach); x <= Math.min(n[0] - 1, c[0] + reach); x++) sum += count[(z * n[1] + y) * n[0] + x]
  return sum
}
/** Is there a wall here? */
export const wall = (c: Cloud, p: V3) => crowd(c, p, 0) >= c.box.solid

/** Height of the ground along `up`, or undefined where the scan has none. */
export function under({ axes, floor: f }: Cloud, p: V3): number | undefined {
  const u = (dot(p, axes[0]) - f.from[0]) / f.size - 0.5
  const v = (dot(p, axes[1]) - f.from[1]) / f.size - 0.5
  let sum = 0
  let weight = 0
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const [x, y] = [Math.floor(u) + i, Math.floor(v) + j]
    const h = x < 0 || y < 0 || x >= f.n || y >= f.n ? NaN : f.h[y * f.n + x]
    if (Number.isNaN(h)) continue
    const w = (1 - Math.abs(u - x)) * (1 - Math.abs(v - y))
    sum += h * w
    weight += w
  }
  return weight > 0.05 ? sum / weight : undefined
}

export interface Rules {
  near: number
  far: number
  /** Points larger than this are not drawn. */
  most?: number
  /** False for points that are not drawn, because they lie beyond what is shown. */
  keep?: (x: number, y: number, z: number) => boolean
  /** Points whose middle is nearer than this to the eye, in any direction, are not drawn. */
  free?: number
  /** Specks count too. */
  loose?: boolean
}
let hits = new Float64Array(8192)
let near_ = new Uint32Array(8192)
/** All points that a ray meets, or one beside it: `aside` for each metre of way. Their numbers stand in `near_`, this is how many. */
function gather(c: Cloud, o: V3, d: V3, { near, far, most = Infinity }: Rules, aside: number) {
  const f = half()
  const size = sizesOf(c.enc)
  const { packed, balls, heaps, n } = c
  const D = dot(d, d)
  const per = Math.sqrt(D)
  const least = 0.05 / (c.enc.lodOpacity ? 2 : 1) * 255
  const [ox, oy, oz] = o
  const [dx, dy, dz] = d
  const meets = (l: Float32Array, b: number) => {
    const x = l[b * 4] - ox, y = l[b * 4 + 1] - oy, z = l[b * 4 + 2] - oz, r = l[b * 4 + 3]
    const t = (x * dx + y * dy + z * dz) / D
    const wide = r + aside * (Math.max(0, t * per) + r)
    return t * per >= -r && (t - far) * per <= r && x * x + y * y + z * z - t * t * D <= wide * wide
  }
  let m = 0
  for (let b = 0; b * 4 < balls.length; b++) {
    if (b % HEAP === 0 && !meets(heaps, b / HEAP)) {
      b += HEAP - 1
      continue
    }
    if (!meets(balls, b)) continue
    const end = Math.min(n, (b + 1) * PACK)
    for (let i = b * PACK; i < end; i++) {
      // Haze that is hardly there.
      if (packed[i * 4] >>> 24 < least) continue
      const w1 = packed[i * 4 + 1]
      const big = largest(packed[i * 4 + 3], size)
      const px = f[w1 & 65535] - ox
      const py = f[w1 >>> 16] - oy
      const pz = f[packed[i * 4 + 2] & 65535] - oz
      const s = (px * dx + py * dy + pz * dz) / D
      if (s < near * 0.99 || s > far * 1.01 || big > most) continue
      const wide = Math.max(big, THIN * s * per) * REACH + aside * s * per
      if (px * px + py * py + pz * pz - s * s * D > wide * wide) continue
      if (m === near_.length) {
        const more = new Uint32Array(m * 2)
        more.set(near_)
        near_ = more
      }
      near_[m++] = i
    }
  }
  return m
}
/** A point is never thinner than a dot on the screen, so that what is seen edge-on is still met. */
const THIN = 0.0012
const REACH = Math.sqrt(EDGE)
/** How far along the ray the splat becomes something one sees: the points are laid over each other as in the picture, until
 *  half of what is behind is covered. `d` may have any length; the answer counts in it. undefined: sky.
 *  found: how many of `near_` to look at, if they have been gathered already. */
export function cast(c: Cloud, o: V3, d: V3, rules: Rules, found = gather(c, o, d, rules, 0)): number | undefined {
  const m = meet(c, o, d, rules, found)
  if (!m) return
  const order = Uint32Array.from({ length: m }, (_, i) => i).sort((p, q) => hits[p * 2] - hits[q * 2])
  let clear = 1
  for (const i of order) {
    const t = hits[i * 2]
    clear *= 1 - hits[i * 2 + 1]
    if (clear > 0.5) continue
    const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]
    const many = rules.loose ? -1 : crowd(c, p)
    if (many < 0 || many >= c.box.solid * 2) return t
    // A speck in the air: what is behind it counts.
    clear = 1
  }
}
/** How much of what lies behind `far` is covered by what stands before it, 0 to 1. Mist counts as well as walls. */
export function veil(c: Cloud, o: V3, d: V3, rules: Rules): number {
  const m = meet(c, o, d, rules, gather(c, o, d, rules, 0))
  let clear = 1
  for (let i = 0; i < m; i++) clear *= 1 - hits[i * 2 + 1]
  return 1 - clear
}
/** Lays down in `hits` how far along the ray each point is met, and how much it covers there. This is how many. */
function meet(c: Cloud, o: V3, d: V3, { near, far, keep, free = 0 }: Rules, found: number): number {
  const f = half()
  const size = sizesOf(c.enc)
  const { packed } = c
  const D = dot(d, d)
  const per = Math.sqrt(D)
  const boost = c.enc.lodOpacity ? 2 : 1
  let m = 0
  for (let j = 0; j < found; j++) {
    const i = near_[j]
    const seen = ((packed[i * 4] >>> 24) / 255) * boost
    const w1 = packed[i * 4 + 1]
    const w2 = packed[i * 4 + 2]
    const w3 = packed[i * 4 + 3]
    const big = largest(w3, size)
    const px = f[w1 & 65535] - o[0]
    const py = f[w1 >>> 16] - o[1]
    const pz = f[w2 & 65535] - o[2]
    const s = (px * d[0] + py * d[1] + pz * d[2]) / D
    if (s < near || s > far || (free && px * px + py * py + pz * pz < free * free)) continue
    const thin = THIN * s * per
    const wide = Math.max(big, thin)
    if (px * px + py * py + pz * pz - s * s * D > wide * wide * EDGE) continue
    if (keep && !keep(px + o[0], py + o[1], pz + o[2])) continue
    // The point's own axes, as Spark packs them.
    let ax = ((w2 >>> 16) & 255) / 127.5 - 1
    let ay = (w2 >>> 24) / 127.5 - 1
    const az = 1 - Math.abs(ax) - Math.abs(ay)
    const e = Math.max(-az, 0)
    ax += ax >= 0 ? -e : e
    ay += ay >= 0 ? -e : e
    const half_ = ((w3 >>> 24) / 255) * Math.PI * 0.5
    const k = -Math.sin(half_) / Math.hypot(ax, ay, az)
    const qx = ax * k, qy = ay * k, qz = az * k, qw = Math.cos(half_)
    const sx = 1 / Math.max(size[w3 & 255], thin)
    const sy = 1 / Math.max(size[(w3 >>> 8) & 255], thin)
    const sz = 1 / Math.max(size[(w3 >>> 16) & 255], thin)
    let tx = 2 * (qy * d[2] - qz * d[1]), ty = 2 * (qz * d[0] - qx * d[2]), tz = 2 * (qx * d[1] - qy * d[0])
    const ux = (d[0] + qw * tx + qy * tz - qz * ty) * sx, uy = (d[1] + qw * ty + qz * tx - qx * tz) * sy, uz = (d[2] + qw * tz + qx * ty - qy * tx) * sz
    tx = 2 * (qy * pz - qz * py), ty = 2 * (qz * px - qx * pz), tz = 2 * (qx * py - qy * px)
    const vx = (px + qw * tx + qy * tz - qz * ty) * sx, vy = (py + qw * ty + qz * tx - qx * tz) * sy, vz = (pz + qw * tz + qx * ty - qy * tx) * sz
    const uu = ux * ux + uy * uy + uz * uz
    const uv = ux * vx + uy * vy + uz * vz
    const off = vx * vx + vy * vy + vz * vz - (uv * uv) / uu
    if (off > EDGE) continue
    const alpha = Math.min(1, seen) * Math.exp(-0.5 * off)
    if (alpha < 0.02) continue
    if (m * 2 + 2 > hits.length) {
      const more = new Float64Array(hits.length * 2)
      more.set(hits)
      hits = more
    }
    // Large flat points are met where the ray goes through them, but not far from their middle.
    hits[m * 2] = Math.min(Math.max(uv / uu, s - big / per), s + big / per)
    hits[m * 2 + 1] = alpha
    m++
  }
  return m
}
const known = new WeakMap<Encoding, Float32Array>()
function sizesOf(e: Encoding) {
  let s = known.get(e)
  if (!s) known.set(e, (s = sizes(e)))
  return s
}

/** What the pointer is on: five rays close together, so that a gap between two leaves does not lead far behind them. */
export function touch(c: Cloud, ray: (dx: number, dy: number) => { o: V3; d: V3 }, rules: Rules): number | undefined {
  const begun = performance.now()
  for (const r of [3, 12, 30]) {
    // In thick mist every ray meets thousands of points. Then the nearest answer has to do.
    if (r > 3 && performance.now() - begun > 5) return
    const five = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([x, y]) => ray(x, y))
    const [{ o, d }, ...others] = five
    // What one of them meets lies near them all, so it is looked for only once.
    const long = Math.hypot(...d)
    const aside = Math.max(...others.map((q) => Math.hypot(...q.d.map((v, k) => v / Math.hypot(...q.d) - d[k] / long)))) * 1.02
    const found = gather(c, o, d, rules, aside)
    const [at, ...round] = five.map((q) => cast(c, o, q.d, rules, found))
    const all = [at, ...round].filter((t): t is number => t !== undefined).sort((a, b) => a - b)
    // What lies right under the pointer, as long as one neighbour agrees with it.
    if (at !== undefined && round.some((t) => t !== undefined && Math.abs(t - at) < at * 0.05)) return at
    if (all.length >= (r === 3 ? 3 : 2)) return all[(all.length - 1) >> 1]
    if (at !== undefined && r > 3) return at
  }
}
