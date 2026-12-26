// Draws points on the processor for join_phone.py, to compare two scans from the same spots.
//   node join_draw.mjs <points.bin> <views.json> <out.bin>
// points: float32, 14 a point: place (3), spread (xx xy xz yy yz zz), colour (3), opacity, which scan (0 or 1)
// views:  [{ eye, way, w, h, fov }], metres east, up, south.   out: float32, 6 a pixel: colour (3), cover, depth, share of scan 1, each times cover
import fs from 'node:fs'
const [, , from, views, to] = process.argv
const raw = fs.readFileSync(from), P = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4), n = P.length / 14
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }
const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]]
const file = fs.openSync(to, 'w')
for (const { eye: e, way, w, h, fov, near = 0.15 } of JSON.parse(fs.readFileSync(views, 'utf8'))) {
  const f = unit(way), r = unit(cross(f, [0, 1, 0])), d = cross(f, r), F = h / 2 / Math.tan(fov / 2), deep = new Float32Array(n), some = []
  for (let i = 0; i < n; i++) { const o = i * 14; deep[i] = (P[o] - e[0]) * f[0] + (P[o + 1] - e[1]) * f[1] + (P[o + 2] - e[2]) * f[2]; if (deep[i] > near) some.push(i) }
  const left = new Float32Array(w * h).fill(1), O = new Float32Array(w * h * 6)
  for (const i of Uint32Array.from(some).sort((x, y) => deep[x] - deep[y])) {
    const o = i * 14, z = deep[i], k = F / z, x = P[o] - e[0], y = P[o + 1] - e[1], s = P[o + 2] - e[2]
    const a = r[0] * x + r[1] * y + r[2] * s, c = d[0] * x + d[1] * y + d[2] * s, px = w / 2 + a * k, py = h / 2 + c * k
    if (px < -w / 2 || px > 1.5 * w || py < -h / 2 || py > 1.5 * h) continue
    const V = o + 3, j = [0, 1, 2].map((q) => k * (r[q] - (a / z) * f[q])), l = [0, 1, 2].map((q) => k * (d[q] - (c / z) * f[q]))
    const by = (u) => [P[V] * u[0] + P[V + 1] * u[1] + P[V + 2] * u[2], P[V + 1] * u[0] + P[V + 3] * u[1] + P[V + 4] * u[2], P[V + 2] * u[0] + P[V + 4] * u[1] + P[V + 5] * u[2]]
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], g = by(j), xx = dot(j, g) + 0.15, xy = dot(l, g), yy = dot(l, by(l)) + 0.15, det = xx * yy - xy * xy
    if (!(det > 0)) continue
    const rx = 2.8 * Math.sqrt(xx), ry = 2.8 * Math.sqrt(yy), x1 = Math.min(w - 1, Math.floor(px + rx)), y1 = Math.min(h - 1, Math.floor(py + ry))
    for (let Y = Math.max(0, Math.ceil(py - ry)); Y <= y1; Y++) for (let X = Math.max(0, Math.ceil(px - rx)); X <= x1; X++) {
      const t = Y * w + X
      if (left[t] < 0.004) continue
      const u = X - px, q = Y - py, m = (yy * u * u - 2 * xy * u * q + xx * q * q) / det
      if (m > 7.8) continue
      const part = P[o + 12] * Math.exp(-0.5 * m), add = left[t] * part, b = t * 6
      O[b] += add * P[o + 9]; O[b + 1] += add * P[o + 10]; O[b + 2] += add * P[o + 11]; O[b + 3] += add; O[b + 4] += add * z; O[b + 5] += add * P[o + 13]
      left[t] *= 1 - part
    }
  }
  fs.writeSync(file, Buffer.from(O.buffer))
}
fs.closeSync(file)
