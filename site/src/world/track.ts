import type { Vec3 } from '../journey'

/** The way of the camera along a scan: a smooth curve for the eye and one for what it looks at, metres east, up and south of the
 *  place. t runs from 0 to 1 at an even pace. Before and after that it goes straight on, so that the way to a scan and the way from
 *  it can run into the curve without a bend or a halt. Nothing here draws (tests/scroll.mjs). */
export interface Track {
  at: (t: number) => { eye: Vec3; look: Vec3 }
  /** How much passes in the picture: 1 is as far as the thing looked at is away, or a turn of one radian. */
  long: number
  /** From how far it looks, at the most and at the least. */
  far: number
  near: number
}

const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** The least distance between the eye and what it looks at. Closer than that a direction means nothing. */
const LEAST = 0.3

/** Can this be a path? Every point looks at something. */
export const sound = (eyes: Vec3[], looks: Vec3[]) => eyes.length > 1 && eyes.every((e, i) => apart(e, looks[i]) > LEAST)

export function track(eyes: Vec3[], looks: Vec3[]): Track {
  const n = eyes.length - 1
  // Even in the picture, not in metres: near something the eye goes slower.
  const steps = Array.from({ length: n }, (_, i) => {
    const d = (apart(eyes[i], looks[i]) + apart(eyes[i + 1], looks[i + 1])) / 2
    return Math.max(1e-3, Math.max(apart(eyes[i], eyes[i + 1]), apart(looks[i], looks[i + 1])) / Math.max(d, LEAST))
  })
  const long = steps.reduce((a, b) => a + b, 0)
  const ts = [0]
  for (const s of steps) ts.push(ts[ts.length - 1] + s / long)
  ts[n] = 1
  const curve = (pts: Vec3[]) => {
    const slope = (j: number, k: number) => (pts[j + 1][k] - pts[j][k]) / (ts[j + 1] - ts[j])
    // Speed at each point: that of the stretches on both sides, the shorter one counting more.
    const speed = pts.map((_, j) => [0, 1, 2].map((k) => {
      if (n === 1) return slope(0, k)
      // At the ends as on a bend that goes on.
      const mid = (i: number) => (slope(i - 1, k) * (ts[i + 1] - ts[i]) + slope(i, k) * (ts[i] - ts[i - 1])) / (ts[i + 1] - ts[i - 1])
      return j === 0 ? 1.5 * slope(0, k) - 0.5 * mid(1) : j === n ? 1.5 * slope(n - 1, k) - 0.5 * mid(n - 1) : mid(j)
    }) as Vec3)
    return (t: number): Vec3 => {
      if (t <= 0) return pts[0].map((v, k) => v + speed[0][k] * t) as Vec3
      if (t >= 1) return pts[n].map((v, k) => v + speed[n][k] * (t - 1)) as Vec3
      let i = 0
      while (i < n - 1 && t > ts[i + 1]) i++
      const h = ts[i + 1] - ts[i]
      const u = (t - ts[i]) / h
      const [u2, u3] = [u * u, u * u * u]
      return [0, 1, 2].map((k) => pts[i][k] * (2 * u3 - 3 * u2 + 1) + speed[i][k] * h * (u3 - 2 * u2 + u) + pts[i + 1][k] * (3 * u2 - 2 * u3) + speed[i + 1][k] * h * (u3 - u2)) as Vec3
    }
  }
  const [eye, look] = [curve(eyes), curve(looks)]
  let [far, near] = [0, Infinity]
  for (let i = 0; i <= 32; i++) {
    const d = apart(eye(i / 32), look(i / 32))
    far = Math.max(far, d)
    near = Math.min(near, d)
  }
  return { at: (t) => ({ eye: eye(t), look: look(t) }), long, far, near }
}

/** Where a camera stands that looks at a point from a distance: the numbers of a view, see pose.ts. */
export const from = (look: Vec3, az: number, pitch: number, dist: number): Vec3 => {
  const c = Math.cos(pitch) * dist
  return [look[0] + Math.sin(az) * c, look[1] + Math.sin(pitch) * dist, look[2] + Math.cos(az) * c]
}

/** The one movement through the points of a path (docs/scene-settings.md): the walk goes along it, and the studio draws and plays it.
 *  back: 1, or further away by this share, for upright screens. Nothing, if it leads nowhere. */
export function laid(eyes: Vec3[], looks: Vec3[], back = 1): Track | undefined {
  const far = back === 1 ? eyes : eyes.map((e, i) => e.map((v, k) => looks[i][k] + (v - looks[i][k]) * back) as Vec3)
  if (!sound(far, looks)) return
  const way = track(far, looks)
  const ends = Math.min(...far.map((e, i) => apart(e, looks[i])))
  if (far.length > 2 || way.near >= 0.4 * ends) return way.near > 0.15 ? way : undefined
  // Straight from one side to the other it would lead through what it looks at: round it instead.
  const [a, b] = far.map((e, i) => {
    const [x, y, z] = e.map((v, k) => v - looks[i][k])
    const dist = Math.hypot(x, y, z)
    return { az: Math.atan2(x, z), pitch: Math.asin(y / dist), dist }
  })
  const look = looks[0].map((v, k) => (v + looks[1][k]) / 2) as Vec3
  const round = Math.atan2(Math.sin(b.az - a.az), Math.cos(b.az - a.az)) / 2
  return track([far[0], from(look, a.az + round, (a.pitch + b.pitch) / 2, (a.dist + b.dist) / 2), far[1]], [looks[0], look, looks[1]])
}
/** An upright screen shows a narrow strip: this much further away. In a room there is a wall behind. */
export const stepBack = (upright: boolean, setting?: string) => (upright && setting !== 'indoor' ? 1.12 : 1)
