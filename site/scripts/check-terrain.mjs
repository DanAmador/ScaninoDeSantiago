// Compares the baked 16 m terrain with the altitudes Komoot recorded along the route.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const data = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data')
const j = JSON.parse(fs.readFileSync(path.join(data, 'journey.json'), 'utf8'))
const t = JSON.parse(fs.readFileSync(path.join(data, 'terrain.json'), 'utf8'))
const L = t.fine
const A = L.n + 3
const cache = new Map()
function block(x, z) {
  const k = `f_${x}_${z}`
  if (!cache.has(k)) {
    const raw = zlib.inflateRawSync(fs.readFileSync(path.join(data, 'terrain', k + '.bin')))
    const h = new Int16Array(A * A)
    for (let i = 0; i < h.length; i++) {
      const zig = raw[i] | (raw[h.length + i] << 8)
      const x = i % A
      h[i] = (x ? h[i - 1] : 0) + (i >= A ? h[i - A] : 0) - (x && i >= A ? h[i - A - 1] : 0) + ((zig >>> 1) ^ -(zig & 1))
    }
    cache.set(k, h)
  }
  return cache.get(k)
}
const d = []
for (const s of j.stages)
  for (const [lon, lat, alt] of s.coordinates) {
    const x = (lon - t.origin[0]) * t.mPerLon
    const z = -(lat - t.origin[1]) * t.mPerLat
    const bx = Math.floor(x / L.size)
    const bz = Math.floor(z / L.size)
    const h = block(bx, bz)
    const u = (x - bx * L.size) / L.step + 1
    const v = (z - bz * L.size) / L.step + 1
    const i = Math.floor(u)
    const k = Math.floor(v)
    const f = u - i
    const g = v - k
    const at = (a, b) => h[b * A + a] * t.heightUnit
    d.push((at(i, k) * (1 - f) + at(i + 1, k) * f) * (1 - g) + (at(i, k + 1) * (1 - f) + at(i + 1, k + 1) * f) * g - alt)
  }
const q = (a, p) => [...a].sort((m, n) => m - n)[Math.floor(p * a.length)].toFixed(1)
const abs = d.map(Math.abs)
console.log(`${d.length} points. Baked minus Komoot: median ${q(d, 0.5)} m. Absolute: median ${q(abs, 0.5)} m, 95th percentile ${q(abs, 0.95)} m, max ${q(abs, 0.99999)} m`)
