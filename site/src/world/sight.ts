import type { SplatMesh } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { outside } from './ball'

// What a scan holds along a line of sight and around a spot, read from the points as Spark keeps them. Everything here runs
// through all points that are drawn, some milliseconds, so it is for single presses and not for every frame.

/** How sizes and opacity are written down in Spark's 16 bytes for each point. */
export interface Encoding {
  lnScaleMin: number
  lnScaleMax: number
  lodOpacity?: boolean
}
export interface Points {
  list: Uint32Array
  /** Which of them are drawn. Missing: all. */
  drawn?: Uint32Array
  n: number
  enc: Encoding
}
/** The points of a splat as Spark keeps them: all of them, or for a streamed one those that are drawn at present. */
export function points(m: SplatMesh): Points | undefined {
  const enc = (e?: Partial<Encoding>): Encoding => ({ lnScaleMin: e?.lnScaleMin ?? -12, lnScaleMax: e?.lnScaleMax ?? 9, lodOpacity: e?.lodOpacity })
  const { paged, packedSplats: whole } = m
  if (paged) {
    const list = paged.pager?.packedTexture.value.image.data as Uint32Array | undefined
    const drawn = paged.dynoIndices.value.image.data as Uint32Array
    return list && !paged.pager!.extSplats && paged.numSplats ? { list, drawn, n: paged.numSplats, enc: enc(paged.splatEncoding as Partial<Encoding>) } : undefined
  }
  if (whole?.packedArray && whole.numSplats) return { list: whole.packedArray, n: whole.numSplats, enc: enc(whole.splatEncoding) }
  const levels = whole?.lodSplats
  const { lodIndices, numSplats } = (m as unknown as { context: { lodIndices: { value: { image: { data: Uint32Array } } }; numSplats: { value: number } } }).context
  return levels?.packedArray && numSplats.value ? { list: levels.packedArray, drawn: lodIndices.value.image.data, n: numSplats.value, enc: enc(levels.splatEncoding) } : undefined
}

/** All 65536 half numbers, worked out once somebody presses. */
let halves: Float32Array | undefined
export const floats = () => (halves ??= Float32Array.from({ length: 65536 }, (_, i) => THREE.DataUtils.fromHalfFloat(i)))
/** Spark draws a point out to here, squared and in units of its size. */
const EDGE = 6.5
const sizes = (e: Encoding) => Float32Array.from({ length: 256 }, (_, i) => (i ? Math.exp(e.lnScaleMin + ((i - 1) * (e.lnScaleMax - e.lnScaleMin)) / 254) : 0))

/** The way a point is turned, as Spark packs it: an axis on an octahedron and an angle. */
function turnOf(code: number, out: THREE.Quaternion) {
  const [x, y] = [((code & 255) / 255) * 2 - 1, (((code >>> 8) & 255) / 255) * 2 - 1]
  const z = 1 - Math.abs(x) - Math.abs(y)
  const t = Math.max(-z, 0)
  const [ax, ay] = [x + (x >= 0 ? -t : t), y + (y >= 0 ? -t : t)]
  const l = Math.hypot(ax, ay, z) || 1
  const half = (((code >>> 16) / 255) * Math.PI) / 2
  const s = Math.sin(half) / l
  return out.set(ax * s, ay * s, z * s, Math.cos(half))
}

/** How much light comes through from `eye` to each of the spots, 0 to 1. All in the splat's own axes. What lies within `room` of a
 *  spot is not in its way: that is the thing itself, and what it stands on. `most`: points larger than this are not drawn,
 *  nor those outside of `ball`. */
export function through(p: Points, eye: THREE.Vector3, spots: THREE.Vector3[], room: number, most = Infinity, ball?: THREE.Vector4): number[] {
  const size = sizes(p.enc)
  const { list, drawn, n } = p
  const rays = spots.map((s) => {
    const d = s.clone().sub(eye)
    const long = d.length()
    return { d: d.divideScalar(long), end: long - room, left: 1 }
  })
  const [o, dir, q] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion()]
  const float = floats()
  // The spots lie close together, so nearly every point is ruled out by one look at the line to the middle one.
  const mid = rays[rays.length >> 1]
  const { x: mx, y: my, z: mz } = mid.d
  const { x: ex, y: ey, z: ez } = eye
  const spread = Math.max(...spots.map((s) => s.distanceTo(spots[rays.length >> 1])))
  const far = Math.max(...rays.map((r) => r.end))
  for (let i = 0; i < n; i++) {
    const k = (drawn ? drawn[i] : i) * 4
    const w3 = list[k + 3]
    const big = size[Math.max(w3 & 255, (w3 >>> 8) & 255, (w3 >>> 16) & 255)]
    if (big > most) continue
    const w1 = list[k + 1]
    const w2 = list[k + 2]
    const x = float[w1 & 65535] - ex
    const y = float[w1 >>> 16] - ey
    const z = float[w2 & 65535] - ez
    if (ball && outside(ball, x + ex, y + ey, z + ez)) continue
    const along = x * mx + y * my + z * mz
    if (along < -spread || along > far + spread) continue
    const wide = 2.55 * big + spread
    if (x * x + y * y + z * z - along * along > wide * wide) continue
    const reach = EDGE * big * big
    for (const r of rays) {
      const t = x * r.d.x + y * r.d.y + z * r.d.z
      if (t < 0 || t > r.end || r.left < 0.01) continue
      if ((x - r.d.x * t) ** 2 + (y - r.d.y * t) ** 2 + (z - r.d.z * t) ** 2 > reach) continue
      // In the point's own axes, each measured in its own size, it is a round ball.
      turnOf((w2 >>> 16) | ((w3 >>> 8) & 0xff0000), q).conjugate()
      o.set(-x, -y, -z).applyQuaternion(q)
      dir.copy(r.d).applyQuaternion(q)
      const [a, b, c] = [Math.max(size[w3 & 255], 1e-4), Math.max(size[(w3 >>> 8) & 255], 1e-4), Math.max(size[(w3 >>> 16) & 255], 1e-4)]
      o.set(o.x / a, o.y / b, o.z / c)
      dir.set(dir.x / a, dir.y / b, dir.z / c)
      const m = o.lengthSq() - o.dot(dir) ** 2 / dir.lengthSq()
      if (m < EDGE) r.left *= 1 - Math.min(1, (list[k] >>> 24) / (p.enc.lodOpacity ? 127.5 : 255)) * Math.exp(-m / 2)
    }
  }
  return rays.map((r) => r.left)
}

/** How far from `eye` in the direction `d` (length 1) the scan stands in the way: where half of the light is gone. All in the
 *  splat's own axes. ball: outside of it nothing is drawn, see ball.ts. */
export function hit(p: Points, eye: THREE.Vector3, d: THREE.Vector3, most = Infinity, ball?: THREE.Vector4): number | undefined {
  const size = sizes(p.enc)
  const { list, drawn, n } = p
  const float = floats()
  const met: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const k = (drawn ? drawn[i] : i) * 4
    const w3 = list[k + 3]
    const [a, b, c] = [size[w3 & 255], size[(w3 >>> 8) & 255], size[(w3 >>> 16) & 255]]
    const big = Math.max(a, b, c)
    if (big > most) continue
    const x = float[list[k + 1] & 65535] - eye.x
    const y = float[list[k + 1] >>> 16] - eye.y
    const z = float[list[k + 2] & 65535] - eye.z
    if (ball && outside(ball, x + eye.x, y + eye.y, z + eye.z)) continue
    const t = x * d.x + y * d.y + z * d.z
    if (t <= 0) continue
    // Taken as a ball between its smallest and its largest size: close enough to know where a finger points.
    const r = Math.sqrt(big * (a + b + c) / 3)
    const off = (x * x + y * y + z * z - t * t) / (r * r || 1e-9)
    if (off < EDGE) met.push([t, Math.min(1, (list[k] >>> 24) / (p.enc.lodOpacity ? 127.5 : 255)) * Math.exp(-off / 2)])
  }
  met.sort((a, b) => a[0] - b[0])
  let left = 1
  for (const [t, a] of met) if ((left *= 1 - a) < 0.5) return t
}

export interface Dab {
  at: THREE.Vector3
  colour: [number, number, number]
  size: number
}
/** The points round an upright line from `foot` to `head`, at most `wide` from it. All in the splat's own axes. */
export function around(p: Points, foot: THREE.Vector3, head: THREE.Vector3, wide: number): Dab[] {
  const size = sizes(p.enc)
  const up = head.clone().sub(foot)
  const tall = up.lengthSq()
  const out: Dab[] = []
  const float = floats()
  const { x: fx, y: fy, z: fz } = foot
  const { x: ux, y: uy, z: uz } = up
  for (let i = 0; i < p.n; i++) {
    const k = (p.drawn ? p.drawn[i] : i) * 4
    const w1 = p.list[k + 1]
    const x = float[w1 & 65535]
    const y = float[w1 >>> 16]
    const z = float[p.list[k + 2] & 65535]
    const dx = x - fx
    const dy = y - fy
    const dz = z - fz
    const t = (dx * ux + dy * uy + dz * uz) / tall
    if (t < 0.02 || t > 1.05) continue
    if ((dx - ux * t) ** 2 + (dy - uy * t) ** 2 + (dz - uz * t) ** 2 > wide * wide) continue
    const w0 = p.list[k]
    if (w0 >>> 24 < 40) continue
    const w3 = p.list[k + 3]
    out.push({ at: new THREE.Vector3(x, y, z), colour: [(w0 & 255) / 255, ((w0 >>> 8) & 255) / 255, ((w0 >>> 16) & 255) / 255], size: size[Math.max(w3 & 255, (w3 >>> 8) & 255, (w3 >>> 16) & 255)] })
  }
  return out
}
