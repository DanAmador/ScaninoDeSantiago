import * as THREE from 'three'
import { timeZoneAt } from '../config'
import type { Place, PlaceNode, Route, Vec3, VisitNode } from '../journey'
import { type Setup } from './setup'

/** A scan moved against the map by hand (scene.shift). The visitors' page and the studio both do it here, so nothing has to be
 *  measured again. */
const UP = new THREE.Vector3(0, 1, 0)
export function turned(t: Place['transform'], s?: Setup['shift']): Place['transform'] {
  if (!t || !(s?.turn || s?.size)) return t
  const q = new THREE.Quaternion().setFromAxisAngle(UP, s.turn ?? 0)
  const k = s.size ?? 1
  return {
    ...(t.rotation && { rotation: q.clone().multiply(new THREE.Quaternion(...t.rotation)).toArray() as [number, number, number, number] }),
    ...(t.scale && { scale: t.scale * k }),
    ...(t.offset && { offset: new THREE.Vector3(...t.offset).applyQuaternion(q).multiplyScalar(k).toArray() }),
  }
}

/** A point measured in the scan, metres east, up and south, after the scan was turned and made larger. */
export function spun([x, y, z]: readonly number[], turn = 0, size = 1): Vec3 {
  const [c, s] = [Math.cos(turn) * size, Math.sin(turn) * size]
  return [x * c + z * s, y * size, z * c - x * s]
}
/** The same backwards: from where it lies now to where it was measured. */
export const unspun = (v: readonly number[], s?: Setup['shift']): Vec3 => (s?.turn || s?.size ? spun(spun(v, 0, 1 / (s.size ?? 1)), -(s.turn ?? 0)) : [v[0], v[1], v[2]])
/** A view that was measured in the scan turns and grows with it. One that somebody chose stays as it was chosen. */
export function carried<T extends { azimuth?: number; distance?: number; focus?: Vec3; fixed?: boolean }>(v: T | undefined, s?: Setup['shift']): T | undefined {
  if (!v || v.fixed || !(s?.turn || s?.size)) return v
  const { turn = 0, size = 1 } = s
  return { ...v, ...(v.azimuth !== undefined && { azimuth: v.azimuth + turn }), ...(v.distance && { distance: v.distance * size }), ...(v.focus && { focus: spun(v.focus, turn, size) }) }
}

/** Puts a place where it belongs on the map, on the walk and in the day. x, z: where it was measured. */
export function moor(p: PlaceNode, x: number, z: number, route: Route, stage: number) {
  const { shift, come, look } = p.scene ?? {}
  p.x = x + (shift?.east ?? 0)
  p.z = z + (shift?.south ?? 0)
  const i = route.nearest(p.x, p.z, stage)
  // The rooms of one building come one after the other, wherever each of them lies.
  const at = p.of?.spot ?? { s: route.s[i], x: route.x[i], z: route.z[i] }
  p.nearest = [at.x, at.z]
  p.s = p.pass = Math.min(route.length, Math.max(0, at.s + (p.of?.spot ? 0.5 * p.nth! : 0) + (come?.stop ?? 0)))
  if (p.visit) p.s = berthOf(p, p.visit, route)
  p.lit = look?.hour === undefined ? undefined : p.when + (look.hour - hourOf(p)) * 36e5
}
/** Where on the walk a scan of a visit comes: metre by metre behind the end of the stage before it, and always before the next stage begins. Behind the
 *  last stage that is beyond the end of the path. */
function berthOf(p: PlaceNode, { stage, places, at, of }: VisitNode, route: Route) {
  const end = route.stageEnd(stage)
  const room = stage + 1 < route.first.length ? route.stageStart(stage + 1) - end : Infinity
  return end + Math.min(1, room / (of + 1)) * (at + places.indexOf(p) + 1)
}
/** What the clocks there said when it was filmed, 0 to 24. */
export function hourOf(p: PlaceNode) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: timeZoneAt(p.position[1]), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const [h, m] = f.format(p.when).split(':').map(Number)
  return h + m / 60
}

/** The ground of a scan (a square of n cells, see bake-splat-info.mjs), turned with it. */
export function turnPatch(data: Uint8Array, n: number, turn: number) {
  const out = new Uint8Array(data.length)
  const from = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const to = new DataView(out.buffer)
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const half = n / 2 - 0.5
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [x, z] = [i - half, j - half]
      // Backwards: which cell came to lie here.
      const u = Math.min(n - 1.001, Math.max(0, x * c - z * s + half))
      const v = Math.min(n - 1.001, Math.max(0, x * s + z * c + half))
      const outside = Math.abs(x * c - z * s) > half || Math.abs(x * s + z * c) > half
      const [a, b] = [Math.floor(u), Math.floor(v)]
      const [f, g] = [u - a, v - b]
      const mix = (read: (k: number) => number) => (read(b * n + a) * (1 - f) + read(b * n + a + 1) * f) * (1 - g) + (read((b + 1) * n + a) * (1 - f) + read((b + 1) * n + a + 1) * f) * g
      const k = j * n + i
      for (let q = 0; q < 4; q++) out[k * 4 + q] = q === 3 && outside ? 0 : Math.round(mix((m) => data[m * 4 + q]))
      to.setInt16((n * n * 2 + k) * 2, Math.round(mix((m) => from.getInt16((n * n * 2 + m) * 2, true))), true)
    }
  return out
}
