// As shown.mjs, for a phone scan: sorts its points into copies, so that pipeline/compress.py can leave its subject alone.
//   <name>.near.spz  the subject with a piece of ground, up to 1.19 times stand.edge, as far as the shader of splats.ts draws it. Hardly ever thinned.
//   <name>.far.spz   what is shown around it (stand.wide), and is well seen on the walk. Thinned a little.
//   <name>.nearer.spz, <name>.farther.spz   the same two without what the walk sees of them (or sees well): thinned first.
// A file without points is not written. All else goes: the ball of sky, the far background, blurs, and what stands around the subject and
// is seen neither from the walk, nor from any view that is offered, nor from where the phone was.
//   node scripts/shown-phone.mjs <scan.spz> <job.json> <name> [the whole scan, if the first is a cleaned copy]
// job: { place: its entry in journey.json, around: that of splat-info.json, patch: the file of its ground, made by bubble.mjs,
//   eyes: where the phone was and which way it looked, six numbers each in the axes of the scan (phone_eyes.py; may be empty),
//   ways: where the camera of the walk goes (ways.mjs) }
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { without } from '../src/studio/clean/cut.js'
import { PHONE, load } from './rule.mjs'

const [scan, job, name, whole = scan] = process.argv.slice(2)
if (!name || /\.spz$/.test(name)) throw new Error('usage: shown-phone.mjs <scan.spz> <job.json> <name>')
const { place: p, around, patch, eyes = [], ways = [] } = JSON.parse(fs.readFileSync(job, 'utf8'))
const { shownOf } = await load(PHONE, path.dirname(name))

/** How far out the last single dabs of the subject lie, see `q` in splats.ts, and how far the ragged rim of the rest, see rimmed() in wide.ts. */
const [SUBJECT, RIM] = [1.19, 1.2]
/** Share of a pixel from which on a point counts as seen, and as well seen. */
const [SEEN, WELL] = [0.01, 0.1]

const { focus, tall = 1, top, distance = 6, azimuth = 0, pitch = 0.24 } = p.stand
const edge = Math.min(p.stand.edge, p.scene?.clean?.reach ?? Infinity)
const shown = around && patch ? shownOf(p, { around }) : undefined
const ground = shown && zlib.inflateRawSync(fs.readFileSync(patch))
const over = shown ? Math.max(shown.low, shown.top, shown.over) : top ?? Infinity

const { scale = 1, rotation, offset = [0, 0, 0] } = p.transform
const mat = ([x, y, z, w]) => {
  const l = Math.hypot(x, y, z, w)
  ;[x, y, z, w] = [x / l, y / l, z / l, w / l]
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]
}
const M = mat(rotation)
const b = zlib.gunzipSync(fs.readFileSync(scan))
const [version, count, frac] = [b.readUInt32LE(4), b.readUInt32LE(8), 1 / (1 << b[13])]
const [alpha, scl, quat] = [16 + count * 9, 16 + count * 13, 16 + count * 16]
// Metres east, up and south of the place, and the largest side.
const at = new Float32Array(count * 3), big = new Float32Array(count)
const raw = (f, i, k) => { const o = 16 + i * 9 + k * 3; return ((f[o] | (f[o + 1] << 8) | (f[o + 2] << 16)) << 8) >> 8 }
for (let i = 0; i < count; i++) {
  const c = [0, 1, 2].map((k) => raw(b, i, k) * frac * scale)
  for (let r = 0; r < 3; r++) at[i * 3 + r] = M[r * 3] * c[0] + M[r * 3 + 1] * c[1] + M[r * 3 + 2] * c[2] + offset[r]
  big[i] = Math.exp(Math.max(b[scl + i * 3], b[scl + i * 3 + 1], b[scl + i * 3 + 2]) / 16 - 10) * scale
}

/** Luma ends its files with a ball of sky: 50,000 points at exactly the same distance from the middle. A cleaned copy has fewer of them. */
const sky = (() => {
  const f = whole === scan ? b : zlib.gunzipSync(fs.readFileSync(whole))
  const all = f.readUInt32LE(8), first = all - 50000, k = 1 / (1 << f[13])
  if (first < 1000) return () => false
  const far = (g, i, s) => Math.hypot(raw(g, i, 0), raw(g, i, 1), raw(g, i, 2)) * s
  let [lo, hi] = [Infinity, 0]
  for (let i = first; i < all; i++) { const d = far(f, i, k); lo = Math.min(lo, d); hi = Math.max(hi, d) }
  return hi - lo < 0.01 * hi ? (i) => { const d = far(b, i, frac); return d > lo * 0.999 && d < hi * 1.001 } : () => false
})()

const NONE = 0, NEAR = 1, FAR = 2
const kind = new Uint8Array(count), low_ = new Uint8Array(count)
for (let i = 0; i < count; i++) {
  if (sky(i)) continue
  const [x, h, z] = [at[i * 3] - focus[0], at[i * 3 + 1], at[i * 3 + 2] - focus[2]]
  const d = Math.hypot(x, z)
  if (Math.max(d, h * 0.45) < edge * SUBJECT && h > -0.2 * edge && h < over * 1.06 + 0.5) { kind[i] = NEAR; continue }
  if (!shown || d > Math.max(shown.close(Math.atan2(x, z)) * RIM, edge * SUBJECT)) continue
  const { n, cell } = around
  const [u, v] = [Math.floor(x / cell + n / 2), Math.floor(z / cell + n / 2)]
  if (u < 1 || v < 1 || u > n - 2 || v > n - 2) continue
  let near = 0, low = 1e9
  for (const k of [-n - 1, -n, 1 - n, -1, 0, 1, n - 1, n, n + 1].map((q) => v * n + u + q)) {
    near = Math.max(near, ground[k * 4 + 3])
    low = Math.min(low, ground.readInt16LE((n * n * 2 + k) * 2) / 100)
  }
  // Below a cover of 0.14 not even single dabs are left at the rim.
  if (near >= 0.13 * 255 && h - low <= over * 1.06 + 1 && h - low >= -2 && big[i] <= shown.blur[1] * 1.05) { kind[i] = FAR; low_[i] = +(h - low < 0.3) }
}
const tally = (k) => kind.reduce((s, v) => s + (v === k), 0)
const could = tally(FAR)
/** The most that a point adds to a pixel anywhere on the walk. */
const walked = new Float32Array(count)

// What is hidden behind other things from everywhere goes too. A small drawing program for the processor, front to back.
if (could || ways.length) {
  const V = new Float32Array(count * 6)
  const turned = (i) => {
    if (version < 3) { const q = [0, 1, 2].map((k) => b[quat + i * 3 + k] / 127.5 - 1); return [...q, Math.sqrt(Math.max(0, 1 - q[0] ** 2 - q[1] ** 2 - q[2] ** 2))] }
    let c = b.readUInt32LE(quat + i * 4), s = 0
    const most = c >>> 30, q = [0, 0, 0, 0]
    for (let k = 3; k >= 0; k--) if (k !== most) { q[k] = ((Math.SQRT1_2 * (c & 511)) / 511) * ((c >>> 9) & 1 ? -1 : 1); s += q[k] ** 2; c >>>= 10 }
    q[most] = Math.sqrt(Math.max(0, 1 - s))
    return q
  }
  const R = new Float64Array(9)
  for (let i = 0; i < count; i++) if (kind[i]) {
    const Q = mat(turned(i))
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[r * 3 + c] = (M[r * 3] * Q[c] + M[r * 3 + 1] * Q[3 + c] + M[r * 3 + 2] * Q[6 + c]) * scale * Math.exp(b[scl + i * 3 + c] / 16 - 10)
    for (let x = 0, t = 0; x < 3; x++) for (let y = x; y < 3; y++) V[i * 6 + t++] = R[x * 3] * R[y * 3] + R[x * 3 + 1] * R[y * 3 + 1] + R[x * 3 + 2] * R[y * 3 + 2]
  }
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l) }
  const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]]
  const deep = new Float32Array(count), some = new Uint32Array(count), other = new Uint32Array(count)
  const bits = new Uint32Array(deep.buffer), tally_ = new Uint32Array(2048)
  /** The first n of `some` by their distance, near ones first. Numbers above zero have the same order as their bits. */
  const sorted = (n) => {
    let [a, z] = [some, other]
    for (const shift of [0, 11, 22]) {
      tally_.fill(0)
      for (let k = 0; k < n; k++) tally_[(bits[a[k]] >>> shift) & 2047]++
      for (let k = 0, at = 0; k < 2048; k++) { const c = tally_[k]; tally_[k] = at; at += c }
      for (let k = 0; k < n; k++) z[tally_[(bits[a[k]] >>> shift) & 2047]++] = a[k]
      ;[a, z] = [z, a]
    }
    return a
  }
  const bell = Float64Array.from({ length: 2100 }, (_, k) => Math.exp((-0.5 * (k + 0.5)) / 256))
  /** Draws the points of `on`. each(point, pixel, share) for all it adds. Returns how much of each pixel is still open.
   *  long: how many pixels high the lens would draw (h, unless the picture is larger than the screen). aside(point): it may step out of the
   *  way. Then there are two pictures in one, the second without those. */
  const draw = ({ eye: e, way, w, h, fov, near, long = h, aside }, on, each) => {
    const f = unit(way), r = unit(cross(f, [0, 1, 0])), d = cross(f, r), F = long / 2 / Math.tan(fov / 2)
    let n = 0
    for (let i = 0; i < count; i++) {
      if (!on(i)) continue
      const x = at[i * 3] - e[0], y = at[i * 3 + 1] - e[1], s = at[i * 3 + 2] - e[2], z = x * f[0] + y * f[1] + s * f[2]
      if (!(z > near)) continue
      const k = F / z, px = (r[0] * x + r[1] * y + r[2] * s) * k, py = (d[0] * x + d[1] * y + d[2] * s) * k
      if (px < -1.5 * w || px > 1.5 * w || py < -1.5 * h || py > 1.5 * h) continue
      deep[i] = z
      some[n++] = i
    }
    const all = w * h, left = new Float32Array(aside ? 2 * all : all).fill(1), under = aside ? all : 0
    // Squares of 8 pixels: how many in them are still open. Most of what lies deeper falls into none.
    const wide = (w + 7) >> 3, squares = wide * ((h + 7) >> 3), open = new Uint8Array(aside ? 2 * squares : squares)
    for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) { open[(Y >> 3) * wide + (X >> 3)]++; if (aside) open[squares + (Y >> 3) * wide + (X >> 3)]++ }
    const row = sorted(n)
    for (let q = 0; q < n; q++) {
      const i = row[q], z = deep[i], k = F / z, x = at[i * 3] - e[0], y = at[i * 3 + 1] - e[1], s = at[i * 3 + 2] - e[2]
      const a = r[0] * x + r[1] * y + r[2] * s, c = d[0] * x + d[1] * y + d[2] * s, px = w / 2 + a * k, py = h / 2 + c * k
      const o = i * 6
      const j0 = k * (r[0] - (a / z) * f[0]), j1 = k * (r[1] - (a / z) * f[1]), j2 = k * (r[2] - (a / z) * f[2])
      const l0 = k * (d[0] - (c / z) * f[0]), l1 = k * (d[1] - (c / z) * f[1]), l2 = k * (d[2] - (c / z) * f[2])
      const g0 = V[o] * j0 + V[o + 1] * j1 + V[o + 2] * j2, g1 = V[o + 1] * j0 + V[o + 3] * j1 + V[o + 4] * j2, g2 = V[o + 2] * j0 + V[o + 4] * j1 + V[o + 5] * j2
      const xx = j0 * g0 + j1 * g1 + j2 * g2 + 0.15, xy = l0 * g0 + l1 * g1 + l2 * g2
      const yy = l0 * (V[o] * l0 + V[o + 1] * l1 + V[o + 2] * l2) + l1 * (V[o + 1] * l0 + V[o + 3] * l1 + V[o + 4] * l2) + l2 * (V[o + 2] * l0 + V[o + 4] * l1 + V[o + 5] * l2) + 0.15
      const det = xx * yy - xy * xy
      if (!(det > 0)) continue
      const rx = 2.8 * Math.sqrt(xx), ry = 2.8 * Math.sqrt(yy), solid = b[alpha + i] / 255, fine = 256 / det
      const first = aside?.(i), from = first ? 0 : under
      const y1 = Math.min(h - 1, Math.floor(py + ry)), over = first ? 0 : aside ? squares : 0
      for (let Y = Math.max(0, Math.ceil(py - ry)); Y <= y1; Y++) {
        // The stretch of this line within the ellipse.
        const v = Y - py, half = (xy * v) ** 2 - yy * (xx * v * v - 7.8 * det)
        if (half < 0) continue
        const mid = px + (xy * v) / yy, off = Math.sqrt(half) / yy, x1 = Math.min(w - 1, Math.floor(mid + off)), line = (Y >> 3) * wide
        for (let X = Math.max(0, Math.ceil(mid - off)); X <= x1; X++) {
          if (!open[over + line + (X >> 3)]) { X |= 7; continue }
          const t = Y * w + X, seen = left[from + t]
          if (seen < 0.004) continue
          const u = X - px, part = solid * bell[((yy * u * u - 2 * xy * u * v + xx * v * v) * fine) | 0]
          each?.(i, from + t, seen * part)
          if (left[t] >= 0.004 && (left[t] *= 1 - part) < 0.004) open[line + (X >> 3)]--
          if (under && !first && (left[under + t] *= 1 - part) < 0.004) open[squares + line + (X >> 3)]--
        }
      }
    }
    return left
  }
  const views = []
  // The views of the walk and of whoever looks closer, all the way round, whatever the limits are now: they can be changed in the studio.
  // Drawn once more without what stands in front, because that steps aside there.
  for (let k = 0; k < 8; k++) for (const [far, high, clear] of [[0.7, 0.12, 0], [1, 0.6, 0], [1, pitch, 1]]) {
    const a = azimuth + ((k + (high === 0.6 ? 0.5 : 0)) * Math.PI) / 4, d = Math.max(distance * far, 0.8)
    const way = [Math.sin(a) * Math.cos(high), Math.sin(high), Math.cos(a) * Math.cos(high)]
    views.push({ eye: focus.map((v, i) => v + way[i] * d), way: way.map((v) => -v), w: 480, h: 300, fov: 0.85, near: clear ? Math.max(0.15, d - 1.3 * edge) : 0.15 })
  }
  // Those of the phone: the ones that differ most in place and direction.
  const E = eyes.map((e) => [0, 3].map((o) => [0, 1, 2].map((r) => M[r * 3] * e[o] + M[r * 3 + 1] * e[o + 1] + M[r * 3 + 2] * e[o + 2])))
    .map(([q, way]) => ({ eye: q.map((v, k) => v * scale + offset[k]), way }))
  const apart = (x, y) => Math.hypot(...x.eye.map((v, k) => (v - y.eye[k]) / Math.max(1, edge * 0.5)), ...x.way.map((v, k) => v - y.way[k]))
  const from = E.map(() => Infinity)
  for (let k = 0, i = 0; k < Math.min(16, E.length); k++) {
    views.push({ ...E[i], w: 300, h: 400, fov: 1.35, near: 0.15 })
    E.forEach((e, j) => (from[j] = Math.min(from[j], apart(e, E[i]))))
    i = from.indexOf(Math.max(...from))
  }
  // Those of the walk (ways.mjs). It may look past the subject, and through a gap on the other side of it. Drawn without what steps aside for
  // it as well: whatever stands nearer than the thing looked at and does not belong to it, see `gone` in splats.ts.
  const rounds = views.length
  for (const [x, y, z, a, c, d, lens, tall] of ways) {
    const eye = [x, y, z], way = [a, c, d], far = Math.hypot(a, c, d), look = [x + a, z + d], R = Math.min(edge, 0.8 * far)
    const off = (i, [u, v], r) => (at[i * 3] - u) ** 2 + (at[i * 3 + 2] - v) ** 2 > r * r
    // The words push the picture aside: to the right on a wide screen, upwards on an upright one. The room for both sides is drawn.
    views.push({ eye, way, ...(tall ? { w: 160, h: 390, long: 300 } : { w: 430, h: 208 }), fov: (lens * Math.PI) / 180, near: 0.15,
      aside: (i) => kind[i] === FAR && !low_[i] && (at[i * 3] - x) ** 2 + (at[i * 3 + 1] - y) ** 2 + (at[i * 3 + 2] - z) ** 2 < (0.9 * far) ** 2 && off(i, look, 0.9 * R) && off(i, [focus[0], focus[2]], edge) })
  }
  const best = new Float32Array(count)
  const before = views.map((v, k) => {
    const most = k < rounds ? best : walked
    return draw(v, (i) => kind[i], (i, _, g) => { if (g > most[i]) most[i] = g })
  })
  for (let i = 0; i < count; i++) best[i] = Math.max(best[i], walked[i])
  // Many faint ones can add up. Where a hole would open they stay.
  const back = new Uint8Array(count), stays = (i) => kind[i] === NEAR || (kind[i] && best[i] >= SEEN)
  views.forEach((v, k) => {
    const after = draw(v, stays)
    let hole = false
    const open = before[k].map((l, t) => (after[t] - l > 0.12 ? ((hole = true), 1) : 0))
    if (hole) draw(v, (i) => kind[i], (i, t, g) => { if (open[t] && g > SEEN / 20) back[i] = 1 })
  })
  for (let i = 0; i < count; i++) if (kind[i] === FAR && !stays(i) && !back[i]) kind[i] = NONE
}

const [near, far] = [tally(NEAR), tally(FAR)]
if (near < 1000) throw new Error(`only ${near} of ${count} points belong to the subject: does the scan stand where it should?`)
const parts = { near: (i) => kind[i] === NEAR && walked[i] >= SEEN, nearer: (i) => kind[i] === NEAR && walked[i] < SEEN, far: (i) => kind[i] === FAR && walked[i] >= WELL, farther: (i) => kind[i] === FAR && walked[i] < WELL }
const sizes = Object.entries(parts).map(([part, has]) => {
  const gone = kind.map((_, i) => (has(i) ? 0 : 1)), n = gone.reduce((s, v) => s + 1 - v, 0)
  if (n) fs.writeFileSync(`${name}.${part}.spz`, zlib.gzipSync(without(b, gone), { level: 1 }))
  return [part, n]
})
// The middle of the subject and its radius in the measure of the file, for the order in which its points arrive.
const mid = [0, 1, 2].map((c) => [0, 1, 2].reduce((s, r) => s + M[r * 3 + c] * (focus[r] - offset[r]), 0) / scale)
console.log(JSON.stringify({ points: count, near, far, hidden: could - far, parts: Object.fromEntries(sizes), middle: [...mid, edge / scale] }))
