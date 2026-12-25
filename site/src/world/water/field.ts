import * as THREE from 'three'
import { smooth } from '../way'
import type { Water } from './settings'

/** Everything about the waters of one scan that depends only on where you are, in one small picture over all of them:
 *  r: metres from the shore, positive in the water. g: how much of the water shows (it fades where the map goes on).
 *  b: level. a: 1 sea, 0 the rest. The surface and the rule that hides old points read the same picture, so they agree. */
export interface Field { texture: THREE.DataTexture; x: number; z: number; w: number; h: number; at: (x: number, z: number) => [number, number, number, number] }

const inside = (r: [number, number][], x: number, z: number) => {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
  return c
}
type Side = readonly [ax: number, az: number, dx: number, dz: number, k: number, free: number]
const ringsOf = (q: Water) => [q.outline, ...(q.holes ?? [])]
const sidesOf = (q: Water) => ringsOf(q).flatMap((r, k) => r.map((a, i): Side => {
  const b = r[(i + 1) % r.length]
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
  return [a[0], a[1], dx, dz, 1 / (dx * dx + dz * dz || 1), +(k === 0 && !!q.open?.includes(i))]
}))
/** Metres to the nearest real side and to the nearest open one. */
function reach(sides: Side[], px: number, pz: number): [number, number] {
  let [shore, open] = [1e6, 1e6]
  for (const [ax, az, dx, dz, k, free] of sides) {
    const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) * k))
    const d = (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2
    if (free) open = Math.min(open, d)
    else shore = Math.min(shore, d)
  }
  return [Math.sqrt(shore), Math.sqrt(open)]
}
const within = (rings: [number, number][][], x: number, z: number) => inside(rings[0], x, z) && !rings.slice(1).some((r) => inside(r, x, z))

/** A square of the shoreline of the map, as terrain.ts keeps it, with the shores that the scans know better drawn into it. So there is
 *  one sea, not two. Two bytes a cell: metres to the shore as before; below 128 sand, above it surf. x, z: where the scan stands. */
export function shape(raw: Uint8Array, c: { x: number; z: number; size: number; n: number }, seas: { x: number; z: number; w: Water }[]) {
  const out = new Uint8Array(raw.length * 2)
  for (let k = 0; k < raw.length; k++) {
    out[k * 2] = raw[k]
    out[k * 2 + 1] = 128
  }
  const cell = c.size / c.n
  const span = (v: number[], pad: number, from: number) => [Math.max(0, Math.floor((Math.min(...v) - pad - from) / cell)), Math.min(c.n - 1, Math.ceil((Math.max(...v) + pad - from) / cell))]
  for (const { x, z, w } of seas) {
    const over = (r: [number, number][], pad: number, each: (k: number, px: number, pz: number) => void) => {
      const [i0, i1] = span(r.map((p) => p[0]), pad, c.x - x)
      const [j0, j1] = span(r.map((p) => p[1]), pad, c.z - z)
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) each((j * c.n + i) * 2, c.x + (i + 0.5) * cell - x, c.z + (j + 0.5) * cell - z)
    }
    const [rings, sides] = [ringsOf(w), sidesOf(w)]
    over(w.outline, 85, (k, px, pz) => {
      const [shore, open] = reach(sides, px, pz)
      const wet = within(rings, px, pz)
      if (!wet && open < shore) return
      const v = (out[k] - 128) / 127
      const map = Math.sign(v) * v * v * 400
      const sure = smooth(0, 60, open) * (wet ? 1 : 1 - smooth(25, 80, shore))
      const d = map + ((wet ? shore : -shore) - map) * sure
      out[k] = Math.min(255, Math.max(0, Math.round(Math.sign(d) * Math.sqrt(Math.abs(d) / 400) * 127 + 128)))
    })
    for (const { is, at, much } of w.zones ?? []) {
      const edge = sidesOf({ outline: at } as Water)
      over(at, 30, (k, px, pz) => {
        const d = reach(edge, px, pz)[0] * (inside(at, px, pz) ? 1 : -1)
        const v = 127 * Math.min(1, Math.max(0, much)) * (is === 'sand' && much < 1 ? smooth(-28, 34, d) : smooth(-10, 14, d))
        if (is === 'sand') out[k + 1] = Math.min(out[k + 1], Math.round(128 - v))
        else if (out[k + 1] >= 128) out[k + 1] = Math.max(out[k + 1], Math.round(128 + v))
      })
    }
  }
  return out
}
export function fieldOf(list: Water[], FIELD = 256): Field {
  const all = list.flatMap((w) => w.outline)
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))]
  const [z0, z1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))]
  const pad = Math.max(x1 - x0, z1 - z0) * 0.06
  const [x, z, w, h] = [x0 - pad, z0 - pad, x1 - x0 + 2 * pad, z1 - z0 + 2 * pad]
  const waters = list.map((q) => ({ q, rings: ringsOf(q), sides: sidesOf(q) }))
  const at = (px: number, pz: number): [number, number, number, number] => {
    let best: [number, number, number, number] = [-1e3, 0, list[0]?.level ?? 0, 0]
    for (const { q, rings, sides } of waters) {
      const [shore, o] = reach(sides, px, pz)
      const wet = within(rings, px, pz)
      const s = Math.min(1e3, shore)
      // Outside, but past an open side: still water, only that the map draws it.
      const r = wet || o < s ? s : -s
      if (r > best[0]) best = [r, wet ? smooth(0, 70, o) : r > 0 ? 0 : 1, q.level, +(q.kind === 'sea')]
    }
    return best
  }
  const data = new Uint16Array(FIELD * FIELD * 4)
  for (let j = 0; j < FIELD; j++) for (let i = 0; i < FIELD; i++) data.set(at(x + ((i + 0.5) / FIELD) * w, z + ((j + 0.5) / FIELD) * h).map(THREE.DataUtils.toHalfFloat), (j * FIELD + i) * 4)
  const texture = new THREE.DataTexture(data, FIELD, FIELD, THREE.RGBAFormat, THREE.HalfFloatType)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return { texture, x, z, w, h, at }
}
