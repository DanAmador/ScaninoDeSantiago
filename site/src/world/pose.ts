import * as THREE from 'three'
import type { Vec3, View } from '../journey'
import type { Key } from './setup'

/** Where the camera stands and what it looks at, as the numbers of a view. Metres east, up and south of the place. */
export function toView(eye: THREE.Vector3, look: THREE.Vector3): { azimuth: number; pitch: number; distance: number; focus: Vec3 } {
  const d = eye.clone().sub(look)
  const distance = d.length()
  return { azimuth: Math.atan2(d.x, d.z), pitch: Math.asin(d.y / (distance || 1)), distance, focus: look.toArray() }
}

export function eyeOf(v: Required<Pick<View, 'azimuth' | 'pitch' | 'distance' | 'focus'>>) {
  const c = Math.cos(v.pitch)
  return new THREE.Vector3(...v.focus).add(new THREE.Vector3(Math.sin(v.azimuth) * c, Math.sin(v.pitch), Math.cos(v.azimuth) * c).multiplyScalar(v.distance))
}

/** Smooth curve through the views, passing each at its t. Before the first and after the last it stands still. */
export function follow(keys: Key[], t: number): { eye: THREE.Vector3; look: THREE.Vector3 } {
  const last = keys.length - 1
  let i = 0
  while (i < last - 1 && t > keys[i + 1].t) i++
  const [a, b] = [keys[i], keys[Math.min(i + 1, last)]]
  const span = b.t - a.t || 1
  const u = Math.min(1, Math.max(0, (t - a.t) / span))
  const curve = (of: 'eye' | 'look') =>
    new THREE.Vector3(
      ...([0, 1, 2].map((k) => {
        const slope = (j: number) => (keys[j + 1][of][k] - keys[j][of][k]) / (keys[j + 1].t - keys[j].t || 1)
        // Speed at a view: that of the stretches on both sides, the shorter one counting more.
        const speed = (j: number) => {
          if (j === 0) return slope(0)
          if (j === last) return slope(last - 1)
          const [before, after] = [keys[j].t - keys[j - 1].t, keys[j + 1].t - keys[j].t]
          return (slope(j - 1) * after + slope(j) * before) / (before + after || 1)
        }
        const [p, q] = [a[of][k], b[of][k]]
        if (!last) return p
        const [u2, u3] = [u * u, u * u * u]
        return p * (2 * u3 - 3 * u2 + 1) + speed(i) * span * (u3 - 2 * u2 + u) + q * (3 * u2 - 2 * u3) + speed(i + 1) * span * (u3 - u2)
      }) as Vec3),
    )
  return { eye: curve('eye'), look: curve('look') }
}

/** Azimuth of every step along a path, counted on instead of starting again after a full turn. */
const turns = new WeakMap<Key[], number[]>()
const STEPS = 32
/** The view at `t` of a path. Its azimuth never jumps, so a path may lead right round something. Give changed views as a new list. */
export function along(keys: Key[], t: number) {
  let az = turns.get(keys)
  if (!az) {
    az = []
    const n = (keys.length - 1) * STEPS
    for (let i = 0; i <= n; i++) {
      const { eye, look } = follow(keys, i / n)
      const a = Math.atan2(eye.x - look.x, eye.z - look.z)
      az.push(i ? az[i - 1] + Math.atan2(Math.sin(a - az[i - 1]), Math.cos(a - az[i - 1])) : a)
    }
    turns.set(keys, az)
  }
  const { eye, look } = follow(keys, t)
  const v = toView(eye, look)
  const near = az[Math.round(Math.min(1, Math.max(0, t)) * (az.length - 1))]
  v.azimuth += Math.round((near - v.azimuth) / (2 * Math.PI)) * 2 * Math.PI
  return v
}
