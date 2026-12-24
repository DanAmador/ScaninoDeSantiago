// Bakes elevation around the route from AWS Terrain Tiles into public/data/terrain/.
//   coarse.bin  every 16 km block within reach of the route, 256 m spacing
//   f_<x>_<z>.bin  4 km blocks along the route, 16 m spacing
// Each file is raw-deflated: int16 heights (0.25 m steps, row/column delta, split into byte
// planes) followed by one uint8 per sample holding the distance to the route.
// Usage: node scripts/bake-terrain.mjs   (tiles are cached in site/.cache)
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const data = path.join(here, '../public/data')
const outDir = path.join(data, 'terrain')
const cache = path.join(here, '../.cache/terrarium')
fs.mkdirSync(cache, { recursive: true })
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })
const journey = JSON.parse(fs.readFileSync(path.join(data, 'journey.json'), 'utf8'))

// ---- projection, must match src/geo.ts (which reads these numbers from terrain.json)
const all = journey.stages.flatMap((s) => s.coordinates)
const lons = all.map((c) => c[0])
const lats = all.map((c) => c[1])
const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2
const origin = [+mid(lons).toFixed(4), +mid(lats).toFixed(4)]
const mPerLat = 111132
const mPerLon = 111320 * Math.cos((origin[1] * Math.PI) / 180)
const toXZ = ([lon, lat]) => [(lon - origin[0]) * mPerLon, -(lat - origin[1]) * mPerLat]
const toLL = (x, z) => [origin[0] + x / mPerLon, origin[1] - z / mPerLat]

// ---- tiles
const tiles = new Map()
async function loadTile(z, x, y) {
  const key = `${z}_${x}_${y}`
  if (tiles.has(key)) return
  const file = path.join(cache, key + '.png')
  if (!fs.existsSync(file)) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url)
        if (!res.ok) throw new Error(res.status + ' ' + url)
        fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
        break
      } catch (e) {
        if (attempt > 3) throw e
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
      }
    }
  }
  const { data: d } = PNG.sync.read(fs.readFileSync(file))
  const h = new Float32Array(65536)
  for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768
  tiles.set(key, h)
}
const px = (z, lon, lat) => {
  const n = 256 * 2 ** z
  const s = Math.sin((lat * Math.PI) / 180)
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]
}
const texel = (z, x, y) => tiles.get(`${z}_${x >> 8}_${y >> 8}`)[((y & 255) << 8) | (x & 255)]
function sample(z, x, zz) {
  const [a, b] = px(z, ...toLL(x, zz))
  const u = a - 0.5
  const v = b - 0.5
  const i = Math.floor(u)
  const j = Math.floor(v)
  const f = u - i
  const g = v - j
  return (texel(z, i, j) * (1 - f) + texel(z, i + 1, j) * f) * (1 - g) + (texel(z, i, j + 1) * (1 - f) + texel(z, i + 1, j + 1) * f) * g
}
async function cover(z, blocks, size) {
  const need = new Set()
  for (const [bx, bz] of blocks) {
    const [x0, y0] = px(z, ...toLL(bx * size - 400, bz * size - 400))
    const [x1, y1] = px(z, ...toLL((bx + 1) * size + 400, (bz + 1) * size + 400))
    for (let x = x0 >> 8; x <= x1 >> 8; x++) for (let y = y0 >> 8; y <= y1 >> 8; y++) need.add(x + ',' + y)
  }
  const list = [...need].map((s) => s.split(',').map(Number))
  console.log(`zoom ${z}: ${list.length} tiles`)
  for (let i = 0; i < list.length; i += 12) await Promise.all(list.slice(i, i + 12).map(([x, y]) => loadTile(z, x, y)))
}

// ---- distance to route
const segs = []
for (const s of journey.stages) {
  const p = s.coordinates.map(toXZ)
  for (let i = 1; i < p.length; i++) segs.push([...p[i - 1], ...p[i]])
}
const cell = 2000
const grid = new Map()
for (const s of segs)
  for (let x = Math.floor(Math.min(s[0], s[2]) / cell); x <= Math.floor(Math.max(s[0], s[2]) / cell); x++)
    for (let z = Math.floor(Math.min(s[1], s[3]) / cell); z <= Math.floor(Math.max(s[1], s[3]) / cell); z++) {
      const k = x + ',' + z
      grid.has(k) ? grid.get(k).push(s) : grid.set(k, [s])
    }
const segDist = (x, z, [ax, az, bx, bz]) => {
  const dx = bx - ax
  const dz = bz - az
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - ax - t * dx, z - az - t * dz)
}
const nearDist = (x, z) => {
  let best = 1e9
  const cx = Math.floor(x / cell)
  const cz = Math.floor(z / cell)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(cx + i + ',' + (cz + j)) ?? []) best = Math.min(best, segDist(x, z, s))
  return best
}
const thin = segs.filter((_, i) => i % 12 === 0)
const farDist = (x, z) => {
  const n = nearDist(x, z)
  if (n < cell) return n
  let best = 1e9
  for (const s of thin) best = Math.min(best, Math.hypot(x - s[0], z - s[1]))
  return best
}

// ---- encode
function encode(h, d, w) {
  const n = h.length
  const out = Buffer.alloc(n * 3)
  for (let i = 0; i < n; i++) {
    const x = i % w
    const left = x ? h[i - 1] : 0
    const up = i >= w ? h[i - w] : 0
    const ul = x && i >= w ? h[i - w - 1] : 0
    const v = (h[i] - (left + up - ul)) & 0xffff
    const zig = ((v << 1) ^ (v & 0x8000 ? 0xffff : 0)) & 0xffff
    out[i] = zig & 255
    out[n + i] = zig >> 8
    out[2 * n + i] = d[i]
  }
  return zlib.deflateRawSync(out, { level: 9 })
}
// Below sea level only the shore slope matters, so the sea bed is cut at -12 m.
const q = (m) => Math.round(Math.max(-12, m) * 4)

// ---- blocks
const COARSE = { size: 16384, n: 64, step: 256, zoom: 9, distUnit: 200 }
const FINE = { size: 4096, n: 256, step: 16, zoom: 13, distUnit: 8 }
const REACH = 46000
const range = (a) => [Math.min(...a), Math.max(...a)]
const pts = all.map(toXZ)
const [x0, x1] = range(pts.map((p) => p[0]))
const [z0, z1] = range(pts.map((p) => p[1]))
const coarse = []
for (let bx = Math.floor((x0 - REACH) / COARSE.size); bx * COARSE.size < x1 + REACH; bx++)
  for (let bz = Math.floor((z0 - REACH) / COARSE.size); bz * COARSE.size < z1 + REACH; bz++)
    if (farDist((bx + 0.5) * COARSE.size, (bz + 0.5) * COARSE.size) < REACH) coarse.push([bx, bz])
const fineSet = new Set()
for (const p of [...pts, ...journey.places.map((p) => toXZ(p.position))])
  for (const dx of [-1800, 0, 1800]) for (const dz of [-1800, 0, 1800]) fineSet.add(Math.floor((p[0] + dx) / FINE.size) + ',' + Math.floor((p[1] + dz) / FINE.size))
const fine = [...fineSet].map((s) => s.split(',').map(Number))
await cover(COARSE.zoom, coarse, COARSE.size)
await cover(FINE.zoom, fine, FINE.size)

const bake = (L, [bx, bz], dist, zoom) => {
  const w = L.n + 3 // one extra sample on each side, so slopes match across blocks
  const h = new Int16Array(w * w)
  const d = new Uint8Array(w * w)
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const x = bx * L.size + (i - 1) * L.step
      const z = bz * L.size + (j - 1) * L.step
      h[j * w + i] = q(sample(zoom, x, z))
      d[j * w + i] = Math.min(255, Math.round(dist(x, z) / L.distUnit))
    }
  return encode(h, d, w)
}
const parts = []
const index = []
let offset = 0
for (const b of coarse) {
  const e = bake(COARSE, b, farDist, COARSE.zoom)
  parts.push(e)
  index.push([b[0], b[1], offset, e.length])
  offset += e.length
}
fs.writeFileSync(path.join(outDir, 'coarse.bin'), Buffer.concat(parts))
let fineBytes = 0
for (const b of fine) {
  const e = bake(FINE, b, nearDist, FINE.zoom)
  fineBytes += e.length
  fs.writeFileSync(path.join(outDir, `f_${b[0]}_${b[1]}.bin`), e)
}
const strip = ({ size, n, step, distUnit }) => ({ size, n, step, distUnit })
fs.writeFileSync(
  path.join(data, 'terrain.json'),
  JSON.stringify({
    origin, mPerLon, mPerLat, heightUnit: 0.25,
    attribution: 'Terrain: Tilezen/Mapzen terrain tiles on AWS. Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration.',
    coarse: { ...strip(COARSE), blocks: index },
    fine: { ...strip(FINE), blocks: fine },
  }),
)
console.log({ coarse: coarse.length, coarseKB: offset >> 10, fine: fine.length, fineKB: fineBytes >> 10 })
