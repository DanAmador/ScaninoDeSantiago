// Reads a trained splat (.spz) into the 16 bytes a point that Spark works with, for tests without a browser.
import fs from 'node:fs'
import zlib from 'node:zlib'
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer)
const toHalf = (v) => { f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | ((x >>> 13) & 1023) }
export function read(file) {
  const b = zlib.gunzipSync(fs.readFileSync(file)), version = b.readUInt32LE(4), n = b.readUInt32LE(8), frac = b[13]
  const quat = version >= 3 ? 4 : 3, out = new Uint32Array(n * 4)
  let a = 16; const P = a; a += n * 9; const O = a; a += n; const C = a; a += n * 3; const S = a; a += n * 3; const Q = a
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => toHalf(b.readIntLE(P + i * 9 + k * 3, 3) / 2 ** frac))
    const s = [0, 1, 2].map((k) => Math.max(1, Math.min(255, Math.round(((b[S + i * 3 + k] / 16 - 10 + 12) / 21) * 254) + 1)))
    let q
    if (quat === 3) { const v = [0, 1, 2].map((k) => b[Q + i * 3 + k] / 127.5 - 1); q = [...v, Math.sqrt(Math.max(0, 1 - v[0] ** 2 - v[1] ** 2 - v[2] ** 2))] }
    else { let w = b.readUInt32LE(Q + i * 4); const big = w >>> 30; q = [0, 0, 0, 0]; let sum = 0; for (let k = 3; k >= 0; k--) if (k !== big) { const mag = w & 511, neg = (w >>> 9) & 1; w >>>= 10; q[k] = Math.SQRT1_2 * (mag / 511) * (neg ? -1 : 1); sum += q[k] ** 2 } q[big] = Math.sqrt(Math.max(0, 1 - sum)) }
    if (q[3] < 0) q = q.map((v) => -v)
    const half = Math.acos(Math.min(1, q[3])), l = Math.hypot(q[0], q[1], q[2]) || 1
    let [x, y, z] = l > 1e-6 && half > 1e-6 ? [q[0] / l, q[1] / l, q[2] / l] : [1, 0, 0]
    const m = Math.abs(x) + Math.abs(y) + Math.abs(z); x /= m; y /= m
    if (z < 0) { const u = x; x = (1 - Math.abs(y)) * (u >= 0 ? 1 : -1); y = (1 - Math.abs(u)) * (y >= 0 ? 1 : -1) }
    const oct = (v) => Math.round((v * 0.5 + 0.5) * 255)
    out[i * 4] = ((b[O + i] << 24) | (b[C + i * 3 + 2] << 16) | (b[C + i * 3 + 1] << 8) | b[C + i * 3]) >>> 0
    out[i * 4 + 1] = (p[0] | (p[1] << 16)) >>> 0
    out[i * 4 + 2] = (p[2] | (oct(x) << 16) | (oct(y) << 24)) >>> 0
    out[i * 4 + 3] = (s[0] | (s[1] << 8) | (s[2] << 16) | (Math.round((half / (Math.PI / 2)) * 255) << 24)) >>> 0
  }
  return { packed: out, n, enc: { lnScaleMin: -12, lnScaleMax: 9 } }
}
