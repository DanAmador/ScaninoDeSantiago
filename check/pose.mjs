// Reference for src/world/pose.ts and src/studio/geo.ts. Needs cameras.json beside it (the answer of /cameras?id=drone-0084) and the path of its result.json as argument. Numbers only, no drawing.
import { createRequire } from 'node:module'
import fs from 'node:fs'
const THREE = createRequire('C:/Users/me/Videos/Camino/_work/polish/all/site/package.json')('three')
const V = (a) => new THREE.Vector3(...a)
export function toView(eye, look) {
  const d = eye.clone().sub(look), distance = d.length()
  return { azimuth: Math.atan2(d.x, d.z), pitch: Math.asin(d.y / distance), distance, focus: look.toArray() }
}
export function eyeOf(v) { const c = Math.cos(v.pitch); return V(v.focus).add(new THREE.Vector3(Math.sin(v.azimuth) * c, Math.sin(v.pitch), Math.cos(v.azimuth) * c).multiplyScalar(v.distance)) }
/** Same picture height at the subject with the site's lens as with the photo's. */
export const refit = (dist, photoFov, siteFov) => (dist * Math.tan((photoFov * Math.PI) / 360)) / Math.tan((siteFov * Math.PI) / 360)
export function straight(l, u, v) { // photo position 0..1 (v downwards) -> direction with z = -1
  const X = (u * l.w - l.cx) / l.fx, Y = (v * l.h - l.cy) / l.fy; let x = X, y = Y
  for (let k = 0; k < 12; k++) { const s = x * x + y * y, d = 1 + l.k1 * s + l.k2 * s * s; x = (X - 2 * l.p1 * x * y - l.p2 * (s + 2 * x * x)) / d; y = (Y - l.p1 * (s + 2 * y * y) - 2 * l.p2 * x * y) / d }
  return [x, -y, -1]
}
export function bent(l, x, y) { const Y = -y, s = x * x + Y * Y, d = 1 + l.k1 * s + l.k2 * s * s; return [((x * d + 2 * l.p1 * x * Y + l.p2 * (s + 2 * x * x)) * l.fx + l.cx) / l.w, ((Y * d + l.p1 * (s + 2 * Y * Y) + 2 * l.p2 * x * Y) * l.fy + l.cy) / l.h] }
const { lenses, shots } = JSON.parse(fs.readFileSync('cameras.json')), t = JSON.parse(fs.readFileSync(process.argv[2])).transform
const carrier = new THREE.Matrix4().compose(V(t.offset), new THREE.Quaternion(...t.rotation), new THREE.Vector3().setScalar(t.scale))
let worst = 0, lensWorst = 0, roll = 0, low = 1e9, high = -1e9
for (const s of shots) {
  const m = carrier.clone().multiply(new THREE.Matrix4().compose(V(s.at), new THREE.Quaternion(...s.turn), new THREE.Vector3(1, 1, 1)))
  const eye = new THREE.Vector3().setFromMatrixPosition(m), fwd = new THREE.Vector3(0, 0, -1).transformDirection(m), side = new THREE.Vector3(1, 0, 0).transformDirection(m)
  low = Math.min(low, eye.y); high = Math.max(high, eye.y); roll = Math.max(roll, Math.abs(Math.asin(side.y)) * 57.3)
  worst = Math.max(worst, eyeOf(toView(eye, eye.clone().addScaledVector(fwd, 80))).distanceTo(eye))
}
for (const l of Object.values(lenses)) for (const u of [0, .25, .5, 1]) for (const v of [0, .5, .9, 1]) { const [x, y] = straight(l, u, v), [a, b] = bent(l, x, y); lensWorst = Math.max(lensWorst, Math.abs(a - u) * l.w, Math.abs(b - v) * l.h) }
const l = Object.values(lenses)[0], fov = 2 * Math.atan(l.h / 2 / l.fy) * 57.2958
console.log({ photos: shots.length, lens: l, fov, cameraHeights: [low, high], rollDegrees: roll, poseRoundTripMetres: worst, lensRoundTripPixels: lensWorst, eightyMetresBecomes: refit(80, fov, 42) })
