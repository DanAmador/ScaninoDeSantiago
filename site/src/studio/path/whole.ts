import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import { change } from '../handles/history'
import type { Part } from '../handles/history'
import { type Ctx, round } from '../handles/look'
import { pathOf, sphere, targetOf, targets, track } from '../handles/parts'
import { looks, points, ride } from '../handles/simple'
import { is, put } from '../handles/store'
import { wall } from '../move/scan'

// Whole paths in one press. They are made of the same few dots as a path drawn by hand, so each can be dragged afterwards.

export interface Shape {
  /** Degrees round what is looked at. 0: straight past it. */
  round: number
  /** Seen from above, with the clock or against it. */
  clock: boolean
  /** Metres above the ground, and from what is looked at. */
  high: number
  far: number
  /** Where it begins, in degrees as on a compass: from the north of it, from the east... */
  start: number
}
const D = Math.PI / 180
const turn = (d: number) => ((d % 360) + 360) % 360
/** What a whole path goes round: what it looks at now. Of several targets the one of the chosen dot; where each dot has a spot of its own, as
 *  along a wall, the middle between them. */
export function subject(c: Ctx): THREE.Vector3 {
  const l = looks(track(c), sphere(c).c)
  const all = targets(c)
  if (all.length > 1 && all.length < l.length) return new THREE.Vector3(...targetOf(c, Math.min(is().dot, l.length - 1), all).at)
  return l.reduce((a, p) => a.add(new THREE.Vector3(...p)), new THREE.Vector3()).divideScalar(l.length)
}
/** On a compass, from what is looked at. x is east, z south. */
const compass = (p: readonly number[], m: THREE.Vector3) => turn(Math.atan2(p[0] - m.x, -(p[2] - m.z)) / D)
/** The path as it is now, in these words: so the first press changes as little as possible. */
export function shapeOf(c: Ctx): Shape {
  const m = subject(c)
  const t = track(c)
  const pts = points(t)
  const n = 48
  let [sum, far, high] = [0, 0, 0]
  let last = compass(pts[0], m)
  for (let i = 0; i <= n; i++) {
    const e = ride(t, i / n, sphere(c).c).eye
    const a = compass(e.toArray(), m)
    sum += ((a - last + 540) % 360) - 180
    last = a
    far += Math.hypot(e.x - m.x, e.z - m.z) / (n + 1)
    high += Math.max(0.3, e.y - c.high(e.x, e.z)) / (n + 1)
  }
  return { round: Math.min(360, Math.max(90, Math.round(Math.abs(sum) / 10) * 10)), clock: sum >= 0, high: round(high, 1), far: round(Math.min(most(c), Math.max(least(c), far)), 1), start: Math.round(compass(pts[0], m)) % 360 }
}
export const least = (c: Ctx) => round(Math.max(0.6, c.size * 0.12), 1)
export const most = (c: Ctx) => round(indoor(c) ? Math.max(3, sphere(c).r * 1.5) : Math.max(6, c.size * 3), 1)
export const highest = (c: Ctx) => round(Math.max(4, c.size * 1.5), 1)

const indoor = (c: Ctx) => c.e.scene?.setting === 'indoor'
/** Can one get from here to there without leaving the room? */
type Free = (a: Vec3, b: Vec3) => boolean
const inside = (c: Ctx): Free | undefined => {
  if (!indoor(c)) return
  const { c: mid, r } = sphere(c)
  return (a, b) => Math.hypot(b[0] - mid[0], b[2] - mid[2]) < 0.9 * r && !wall(new THREE.Vector3(...a), new THREE.Vector3(...b))
}

/** The dots of such a path. free: only in a room, where the walls are near. */
export function dots(c: Pick<Ctx, 'high'>, m: THREE.Vector3, s: Shape, free?: Free): Vec3[] {
  const at = (deg: number, far: number): Vec3 => {
    const [x, z] = [m.x + Math.sin(deg * D) * far, m.z - Math.cos(deg * D) * far]
    return [round(x), round(c.high(x, z) + s.high), round(z)]
  }
  const way = s.clock ? 1 : -1
  /** From near what is looked at outwards, up to the wall behind the camera. */
  const upTo = (deg: number, far: number) => {
    const from = at(deg, 0.3 * far)
    const least = 0.35 * far
    while (free && far > least && !free(from, at(deg, far))) far *= 0.92
    return far
  }
  if (!s.round) {
    // Straight past, nearest in the middle: from some way before to as far after. In a room much shorter, and never through a wall.
    let half = free ? 20 : 55
    const middle = s.start + way * half
    const far = upTo(middle, s.far)
    const past = (half: number) => [-1, 0, 1].map((k) => at(middle + way * k * half, far / Math.cos(k * half * D)))
    while (free && half > 4 && !past(half).every((p, _, l) => free(l[1], p))) half -= 2
    return past(half)
  }
  // From half a circle on three between are enough: with fewer the curve comes too near, and more are only more to drag.
  const n = Math.min(4, Math.max(2, Math.ceil(s.round / 60)))
  const step = s.round / n
  return Array.from({ length: n + 1 }, (_, i) => {
    const deg = s.start + way * step * i
    return at(deg, upTo(deg, s.far * wider(n, step)))
  })
}
/** Between its dots the curve lies inside of the circle. So the dots stand a little outside of it, and the whole of it is as far away as was asked. */
const known = new Map<string, number>()
function wider(n: number, step: number): number {
  const key = `${n}|${step.toFixed(1)}`
  if (!known.has(key)) {
    const p = Array.from({ length: n + 1 }, (_, i): Vec3 => [Math.cos(i * step * D) * 10, 0, Math.sin(i * step * D) * 10])
    let sum = 0
    for (let i = 0; i <= 60; i++) sum += ride({ in: p[0], via: p.slice(1, -1), out: p[n], look: [0, 0, 0] }, i / 60, [0, 0, 0]).eye.length()
    known.set(key, 10 / (sum / 61))
  }
  return known.get(key)!
}
/** All dots look at what the path looked at before. */
export const shaped = (c: Ctx, s: Shape): Part => pathOf(c, dots(c, subject(c), s, inside(c)), subject(c).toArray() as Vec3)
export function lay(c: Ctx, s: Shape, tag = '') {
  change(c.id, shaped(c, s), tag)
  if (!tag) put({ dot: 0, aim: false })
}
