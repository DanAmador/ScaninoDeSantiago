// Draws a .spz on the processor, no graphics card. node draw.mjs job.json
// job: {spz, rotation, scale, offset, views:[{out,w,h, eye,at,up,fov | top:[x0,z0,x1,z1], ymin,ymax, box, round:[x,z,r], right, depth, big}]}  world = metres east, up, south of the place
// big: points larger than this are left out.
// round: only what lies within r of a spot, as the site cuts a scan. right: share of the width the picture is moved aside for the words.
import fs from 'node:fs'; import zlib from 'node:zlib'
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const b = zlib.gunzipSync(fs.readFileSync(job.spz)), ver = b.readUInt32LE(4), n = b.readUInt32LE(8), deg = b[12], frac = b[13]
let o = 16; const oP = o; o += 9 * n; const oA = o; o += n; const oC = o; o += 3 * n; const oS = o; o += 3 * n; const qb = ver >= 3 ? 4 : 3, oQ = o; o += qb * n; const oH = o, nc = [0, 3, 8, 15][deg]
const mat = ([x, y, z, w]) => { const l = Math.hypot(x, y, z, w); x /= l; y /= l; z /= l; w /= l; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)] }
const mul = (A, B) => { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return r }
const M = mat(job.rotation), S = job.scale, T = job.offset
const P = new Float32Array(3 * n), C = new Float32Array(3 * n), V = new Float32Array(6 * n), A = new Float32Array(n)
for (let i = 0; i < n; i++) {
  const p = [0, 1, 2].map((k) => { const q = oP + i * 9 + k * 3; return ((b[q] | b[q + 1] << 8 | b[q + 2] << 16) << 8 >> 8) / (1 << frac) })
  for (let r = 0; r < 3; r++) P[i * 3 + r] = S * (M[r * 3] * p[0] + M[r * 3 + 1] * p[1] + M[r * 3 + 2] * p[2]) + T[r]
  A[i] = b[oA + i] / 255
  for (let k = 0; k < 3; k++) C[i * 3 + k] = .5 + .28209479 * (b[oC + i * 3 + k] / 255 - .5) / .15
  let q
  if (qb === 3) { const x = b[oQ + i * 3] / 127.5 - 1, y = b[oQ + i * 3 + 1] / 127.5 - 1, z = b[oQ + i * 3 + 2] / 127.5 - 1; q = [x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))] }
  else { let c = b.readUInt32LE(oQ + i * 4); const big = c >>> 30; q = [0, 0, 0, 0]; let s = 0; for (let k = 3; k >= 0; k--) if (k !== big) { const m = c & 511, neg = c >>> 9 & 1; c >>>= 10; q[k] = Math.SQRT1_2 * m / 511 * (neg ? -1 : 1); s += q[k] * q[k] } q[big] = Math.sqrt(Math.max(0, 1 - s)) }
  const R = mul(M, mat(q)), s = [0, 1, 2].map((k) => (S * Math.exp(b[oS + i * 3 + k] / 16 - 10)) ** 2)
  let t = 0
  for (const [x, y] of [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]]) V[i * 6 + t++] = R[x * 3] * R[y * 3] * s[0] + R[x * 3 + 1] * R[y * 3 + 1] * s[1] + R[x * 3 + 2] * R[y * 3 + 2] * s[2]
}
function sh(i, dx, dy, dz, out) { // direction eye -> splat, in the splat's own axes
  const x = M[0] * dx + M[3] * dy + M[6] * dz, y = M[1] * dx + M[4] * dy + M[7] * dz, z = M[2] * dx + M[5] * dy + M[8] * dz
  const B = [-.4886025 * y, .4886025 * z, -.4886025 * x]
  if (nc > 3) B.push(1.0925484 * x * y, -1.0925484 * y * z, .3153915 * (3 * z * z - 1), -1.0925484 * x * z, .5462742 * (x * x - y * y))
  if (nc > 8) B.push(-.5900436 * y * (3 * x * x - y * y), 2.8906114 * x * y * z, -.4570458 * y * (5 * z * z - 1), .3731763 * z * (5 * z * z - 3), -.4570458 * x * (5 * z * z - 1), 1.4453057 * z * (x * x - y * y), -.5900436 * x * (x * x - 3 * y * y))
  for (let c = 0; c < 3; c++) { let s = C[i * 3 + c]; for (let k = 0; k < nc; k++) s += B[k] * (b[oH + i * nc * 3 + k * 3 + c] - 128) / 128; out[c] = s }
}
const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }
for (const v of job.views) {
  const { w, h } = v, top = v.top, img = new Float32Array(3 * w * h), left = new Float32Array(w * h).fill(1), dep = new Float32Array(w * h)
  let R, F
  if (top) R = [1, 0, 0, 0, 0, 1, 0, -1, 0]; else { const f = unit(sub(v.at, v.eye)), r = unit(cross(f, v.up ?? [0, 1, 0])), d = cross(f, r); R = [...r, ...d, ...f]; F = v.fy ?? h / 2 / Math.tan(v.fov * Math.PI / 360) }
  const id = [], z = new Float32Array(n), bg = v.bg ?? [.5, .5, .5]
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], s = P[i * 3 + 2]
    if (y < (v.ymin ?? -1e9) || y > (v.ymax ?? 1e9) || (v.box && (x < v.box[0] || s < v.box[1] || x > v.box[2] || s > v.box[3]))) continue
    if (v.big && Math.sqrt(Math.max(V[i * 6], V[i * 6 + 3], V[i * 6 + 5])) > v.big) continue
    if (v.round && Math.hypot(x - v.round[0], s - v.round[1]) > v.round[2]) continue
    if (v.rmin && Math.hypot(x - v.eye[0], y - v.eye[1], s - v.eye[2]) < v.rmin) continue
    z[i] = top ? -y : (x - v.eye[0]) * R[6] + (y - v.eye[1]) * R[7] + (s - v.eye[2]) * R[8]
    if (top || z[i] > (v.near ?? .05)) id.push(i)
  }
  id.sort((a, c) => z[a] - z[c])
  const rgb = [0, 0, 0]
  for (const i of id) {
    const e = top ? [0, 0, 0] : v.eye, x = P[i * 3] - e[0], y = P[i * 3 + 1] - e[1], s = P[i * 3 + 2] - e[2]
    let px, py, J
    if (top) { const k = w / (top[2] - top[0]); px = (x - top[0]) * k; py = (s - top[1]) * k; J = [k, 0, 0, 0, 0, k] }
    else { const a = R[0] * x + R[1] * y + R[2] * s, c = R[3] * x + R[4] * y + R[5] * s, d = z[i], k = F / d; px = w / 2 + (v.right ?? 0) * w + a * k; py = h / 2 + c * k; J = [0, 1, 2].map((q) => k * (R[q] - a / d * R[6 + q])).concat([0, 1, 2].map((q) => k * (R[3 + q] - c / d * R[6 + q]))) }
    if (px < -w || px > 2 * w || py < -h || py > 2 * h) continue
    const [a, c, d, f, g, k] = V.subarray(i * 6, i * 6 + 6)
    const q = (u, t) => J[u] * (a * J[t] + c * J[t + 1] + d * J[t + 2]) + J[u + 1] * (c * J[t] + f * J[t + 1] + g * J[t + 2]) + J[u + 2] * (d * J[t] + g * J[t + 1] + k * J[t + 2])
    const xx = q(0, 0) + .25, xy = q(0, 3), yy = q(3, 3) + .25, det = xx * yy - xy * xy, rx = Math.min(700, 2.8 * Math.sqrt(xx)), ry = Math.min(700, 2.8 * Math.sqrt(yy))
    const x0 = Math.max(0, Math.ceil(px - rx)), x1 = Math.min(w - 1, Math.floor(px + rx)), y0 = Math.max(0, Math.ceil(py - ry)), y1 = Math.min(h - 1, Math.floor(py + ry))
    if (x0 > x1 || y0 > y1 || !(det > 0)) continue
    if (nc && !v.flat) { const l = Math.hypot(x, y, s); top ? sh(i, 0, -1, 0, rgb) : sh(i, x / l, y / l, s / l, rgb) } else for (let m = 0; m < 3; m++) rgb[m] = C[i * 3 + m]
    for (let m = 0; m < 3; m++) rgb[m] = Math.max(0, rgb[m])
    const ia = yy / det, ib = -xy / det, ic = xx / det, al = A[i]
    for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
      const t = Y * w + X, l = left[t]; if (l < .004) continue
      const u = X - px, r = Y - py, m = ia * u * u + 2 * ib * u * r + ic * r * r; if (m > 7.8) continue
      const o = al * Math.exp(-.5 * m), g = l * o; img[t * 3] += g * rgb[0]; img[t * 3 + 1] += g * rgb[1]; img[t * 3 + 2] += g * rgb[2]
      left[t] = l * (1 - o); if (l > .5 && left[t] <= .5) dep[t] = top ? P[i * 3 + 1] : z[i]
    }
  }
  const out = Buffer.alloc(3 * w * h)
  for (let t = 0; t < w * h; t++) for (let c = 0; c < 3; c++) out[t * 3 + c] = Math.max(0, Math.min(255, Math.round(255 * (img[t * 3 + c] + left[t] * bg[c]))))
  fs.writeFileSync(v.out + '.rgb', out); if (v.depth) { for (let t = 0; t < w * h; t++) if (left[t] > .5) dep[t] = NaN; fs.writeFileSync(v.out + '.dep', Buffer.from(dep.buffer)) }
}
