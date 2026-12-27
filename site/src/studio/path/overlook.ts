import * as THREE from 'three'

// Where to stand so that these spots are all in a part of the picture, as near as possible. Only numbers, no page and no scan in here.

/** A part of the picture, -1 to 1, y up. */
export interface Room { left: number; right: number; low: number; top: number }
/** Half the angle of the lens as a tangent, upright, and the shape of the picture. */
export interface Glass { half: number; aspect: number }

const axes = (az: number, pitch: number) => {
  const back = new THREE.Vector3(Math.sin(az) * Math.cos(pitch), Math.sin(pitch), Math.cos(az) * Math.cos(pitch))
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az))
  return { back, right, up: new THREE.Vector3().crossVectors(back, right) }
}
/** The eye that looks this way and has all of them in this room. */
export function fit(pts: THREE.Vector3[], az: number, pitch: number, room: Room, { half, aspect }: Glass): THREE.Vector3 {
  const { back, right, up } = axes(az, pitch)
  const q = pts.map((p) => [p.dot(right), p.dot(up), p.dot(back)] as const)
  const front = Math.max(...q.map((p) => p[2]))
  /** For an eye this far back: the span within which it may stand along one axis. Empty when it is too near. */
  const span = (d: number, k: 0 | 1, lo: number, hi: number, t: number) => {
    let [a, b] = [-Infinity, Infinity]
    for (const p of q) {
      const far = d - p[2]
      a = Math.max(a, p[k] - hi * t * far)
      b = Math.min(b, p[k] - lo * t * far)
    }
    return [a, b]
  }
  const both = (d: number) => [span(d, 0, room.left, room.right, half * aspect), span(d, 1, room.low, room.top, half)]
  let near = front + 0.05
  let far = near + 1
  for (let i = 0; i < 40 && both(far).some(([a, b]) => a > b); i++) far = front + (far - front) * 2
  for (let i = 0; i < 26; i++) {
    const d = (near + far) / 2
    if (both(d).some(([a, b]) => a > b)) near = d
    else far = d
  }
  const [[a, b], [c, d]] = both(far)
  return back.clone().multiplyScalar(far).addScaledVector(right, (a + b) / 2).addScaledVector(up, (c + d) / 2)
}
/** Where a spot is on the picture from there, -1 to 1. Behind the eye: nothing. */
export function onPicture(p: THREE.Vector3, eye: THREE.Vector3, az: number, pitch: number, { half, aspect }: Glass): THREE.Vector2 | undefined {
  const { back, right, up } = axes(az, pitch)
  const v = p.clone().sub(eye)
  const far = -v.dot(back)
  return far > 1e-3 ? new THREE.Vector2(v.dot(right) / (far * half * aspect), v.dot(up) / (far * half)) : undefined
}
/** What is left of the picture beside a window that stands in it: the parts to its sides, above and below. All in pixels. */
export function beside(all: DOMRectLike, hole?: DOMRectLike): DOMRectLike[] {
  if (!hole || hole.right <= all.left || hole.left >= all.right || hole.bottom <= all.top || hole.top >= all.bottom) return [all]
  return [
    { ...all, left: hole.right }, { ...all, right: hole.left }, { ...all, top: hole.bottom }, { ...all, bottom: hole.top },
  ].filter((r) => r.right - r.left > 90 && r.bottom - r.top > 90)
}
export interface DOMRectLike { left: number; right: number; top: number; bottom: number }
