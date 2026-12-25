import * as THREE from 'three'
import type { Vec3 } from '../journey'
import type { Lens, Shot } from './api'

// The mathematics of the photos, without any drawing. All in the splat's own axes unless it says otherwise.

const DEG = 180 / Math.PI

/** Direction in which the camera saw a spot of the photo (0 to 1, v downwards), with z = -1. Undoes the bend of the lens. */
export function straight(l: Lens, u: number, v: number): Vec3 {
  const X = (u * l.w - l.cx) / l.fx
  const Y = (v * l.h - l.cy) / l.fy
  let x = X
  let y = Y
  for (let k = 0; k < 12; k++) {
    const s = x * x + y * y
    const d = 1 + l.k1 * s + l.k2 * s * s
    ;[x, y] = [(X - 2 * l.p1 * x * y - l.p2 * (s + 2 * x * x)) / d, (Y - l.p1 * (s + 2 * y * y) - 2 * l.p2 * x * y) / d]
  }
  return [x, -y, -1]
}

/** The other way: where on the photo a direction ends up. */
export function bent(l: Lens, [x, up, z]: Vec3): [number, number] {
  const X = x / -z
  const Y = up / z
  const s = X * X + Y * Y
  const d = 1 + l.k1 * s + l.k2 * s * s
  return [
    ((X * d + 2 * l.p1 * X * Y + l.p2 * (s + 2 * X * X)) * l.fx + l.cx) / l.w,
    ((Y * d + l.p1 * (s + 2 * Y * Y) + 2 * l.p2 * X * Y) * l.fy + l.cy) / l.h,
  ]
}

/** A surface for a photo, bent the way the lens bent it, so that it lies exactly over the splat. */
export function sheet(l: Lens, depth: number, n: number) {
  const g = new THREE.PlaneGeometry(1, 1, n, n)
  const at = g.attributes.position
  const uv = g.attributes.uv
  for (let i = 0; i < at.count; i++) {
    const [x, y] = straight(l, uv.getX(i), 1 - uv.getY(i))
    at.setXYZ(i, x * depth, y * depth, -depth)
  }
  at.needsUpdate = true
  g.computeBoundingSphere()
  return g
}

/** How tall the photo is, in degrees. */
export const tall = (l: Lens) => 2 * Math.atan(l.h / 2 / l.fy) * DEG
/** The lens that shows all of a photo on a screen of this shape, with a little room around it. */
export const fit = (l: Lens, aspect: number) => 2 * Math.atan(Math.max(l.h / 2 / l.fy, l.w / 2 / l.fx / aspect) * 1.06) * DEG
/** The distance at which another lens shows the subject just as large. */
export const refit = (distance: number, from: number, to: number) => (distance * Math.tan(from / 2 / DEG)) / Math.tan(to / 2 / DEG)

export const pose = (s: Shot) => new THREE.Matrix4().compose(new THREE.Vector3(...s.at), new THREE.Quaternion(...s.turn), new THREE.Vector3(1, 1, 1))

/** The camera of a photo as lines: from the lens to the four corners, and around the picture. Pairs of points, one after another. */
export function frame(s: Shot, l: Lens, depth: number): number[] {
  const m = pose(s)
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m).toArray()
  const [left, right] = [(-l.cx / l.fx) * depth, ((l.w - l.cx) / l.fx) * depth]
  const [top, low] = [(l.cy / l.fy) * depth, (-(l.h - l.cy) / l.fy) * depth]
  const c = at(0, 0, 0)
  const e = [at(left, top, -depth), at(right, top, -depth), at(right, low, -depth), at(left, low, -depth)]
  return e.flatMap((p, i) => [...c, ...p, ...p, ...e[(i + 1) % 4]])
}

/** A few cameras spread evenly over the flight, and the gap between them. */
export function spread(shots: Shot[], most = 70): { gap: number; picked: number[] } {
  const at = shots.map((s) => new THREE.Vector3(...s.at))
  const mid = at.reduce((m, p) => m.addScaledVector(p, 1 / at.length), new THREE.Vector3())
  const gap = Math.max(0.6, at.reduce((m, p) => Math.max(m, p.distanceTo(mid)), 0) / 9)
  const picked: number[] = []
  at.forEach((p, i) => picked.length < most && !picked.some((j) => at[j].distanceTo(p) < gap) && picked.push(i))
  return { gap, picked }
}
/** How far in front of its lens a frame is drawn, so that frames do not cover each other. */
export const deep = (l: Lens, gap: number) => Math.min(7, gap * 0.5) * Math.min(l.fx / l.w, l.fy / l.h)

/** The photo most like a view: it looks the same way, from close by. `carrier` takes the splat's axes to those of the view. */
export function nearest(shots: Shot[], carrier: THREE.Matrix4, eye: THREE.Vector3, look: THREE.Vector3) {
  const way = look.clone().sub(eye)
  const reach = way.length() || 1
  way.divideScalar(reach)
  let best = -1
  let low = Infinity
  shots.forEach((s, i) => {
    const m = carrier.clone().multiply(pose(s))
    const v = new THREE.Vector3(0, 0, -1).transformDirection(m).angleTo(way) + (new THREE.Vector3().setFromMatrixPosition(m).distanceTo(eye) / reach) * 0.7
    if (v < low) {
      low = v
      best = i
    }
  })
  return best
}

/** Nearest real surface along a ray: two more points lie close behind it. Loose specks in the air have none. */
export function surface(distances: number[], from: number, loose = false) {
  const far = distances.filter((d) => d > from).sort((a, b) => a - b)
  return far.find((d, i) => far[i + 2] - d < d * 0.02) ?? (loose ? far[0] : undefined)
}

export type Turn = { rotation?: [number, number, number, number]; scale?: number; offset?: Vec3 }
/** The splat's own axes, in metres east, up and south of the place. */
export const seat = (t: Turn) =>
  new THREE.Matrix4().compose(new THREE.Vector3(...(t.offset ?? [0, 0, 0])), new THREE.Quaternion(...(t.rotation ?? [0, 0, 0, 1])).normalize(), new THREE.Vector3().setScalar(t.scale ?? 1))
/** Views of comments are written down as the first review page measured them: `old` is Row.transform, `here` the seat used now. */
export const fromOld = (p: Vec3, old: Turn, here: THREE.Matrix4) => new THREE.Vector3(...p).applyMatrix4(seat(old).invert()).applyMatrix4(here)
export const toOld = (p: THREE.Vector3, old: Turn, here: THREE.Matrix4): Vec3 => p.clone().applyMatrix4(here.clone().invert()).applyMatrix4(seat(old)).toArray()
