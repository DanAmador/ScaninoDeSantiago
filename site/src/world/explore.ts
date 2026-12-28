import type { Pose } from './way'
import { clamp, lerp, turn } from './way'

/** Exploring a scan freely, as numbers: where a hand moves the camera to, how far it may go, and how it glides there. Nothing here
 *  draws or knows about fingers (Scene.tsx) and places (rig.ts). */

/** The camera of an explorer: like a pose, but with a true height for the point looked at. */
export interface Aim {
  x: number
  y: number
  z: number
  /** The logarithm of the distance, so that nearer and further feel the same. */
  far: number
  az: number
  pitch: number
}
const KEYS = ['x', 'y', 'z', 'far', 'az', 'pitch'] as const
type Point = { x: number; y: number; z: number }

/** Where somebody may go: the point looked at stays in the sphere, the eye not nearer and not further than this. */
export interface Room {
  c: Point
  r: number
  near: number
  far: number
  /** Middle and half. */
  yaw?: [number, number]
  pitch: [number, number]
  /** Metres that the eye can go back from what it looks at before it comes to a wall. */
  back?: (a: Aim) => number
}
export const aimOf = (p: Pose, land: number): Aim => ({ x: p.x, y: land + p.lift, z: p.z, far: Math.log(p.dist), az: p.az, pitch: p.pitch })
export const poseOf = (a: Aim, land: number): Pose => ({ x: a.x, z: a.z, dist: Math.exp(a.far), az: a.az, pitch: a.pitch, lift: a.y - land })

/** The nearest place inside of the limits. */
export function within(a: Aim, q: Room): Aim {
  const [dx, dy, dz] = [a.x - q.c.x, a.y - q.c.y, a.z - q.c.z]
  const k = Math.min(1, q.r / (Math.hypot(dx, dy, dz) || 1))
  const b = {
    x: q.c.x + dx * k, y: q.c.y + dy * k, z: q.c.z + dz * k,
    far: clamp(a.far, Math.log(q.near), Math.log(q.far)),
    az: q.yaw && q.yaw[1] < Math.PI ? a.az + turn(a.az, q.yaw[0] + clamp(turn(q.yaw[0], a.az), -q.yaw[1], q.yaw[1])) : a.az,
    pitch: clamp(a.pitch, q.pitch[0], q.pitch[1]),
  }
  // The walls of a room come before all other limits.
  if (q.back) b.far = Math.min(b.far, Math.log(Math.max(0.2, q.back(b))))
  return b
}
/** How far outside, where 1 is as far as anybody gets. */
function outside(a: Aim, q: Room) {
  const b = within(a, q)
  return Math.max(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / (0.4 * q.r), Math.abs(a.far - b.far) / 0.35, Math.abs(a.az - b.az) / 0.35, Math.abs(a.pitch - b.pitch) / 0.3)
}

const right = (a: Aim): Point => ({ x: Math.cos(a.az), y: 0, z: -Math.sin(a.az) })
const up = (a: Aim): Point => ({ x: -Math.sin(a.pitch) * Math.sin(a.az), y: Math.cos(a.pitch), z: -Math.sin(a.pitch) * Math.cos(a.az) })

/** Seconds of its own pace that a movement goes on after the hand let go, and how old that pace may be. */
const FLING = 0.24
const FRESH = 0.07

export class Explorer {
  goal: Aim
  now: Aim
  private speed: Aim = { x: 0, y: 0, z: 0, far: 0, az: 0, pitch: 0 }
  /** What the hand did lately, for each second. */
  private hand: Aim = { x: 0, y: 0, z: 0, far: 0, az: 0, pitch: 0 }
  private moved = -1e9
  private clock = 0
  /** How quickly the picture follows: at once under a finger, softly on the way to a spot. */
  private pull = 16
  held = false

  constructor(at: Aim, public room: Room, private still = false) {
    this.goal = { ...at }
    this.now = { ...at }
  }

  /** A step of the hand. Beyond the limits it gets heavier and heavier. */
  private go(to: Aim, pull = 16) {
    const { goal, room, clock } = this
    const [was, is] = [outside(goal, room), outside(to, room)]
    const k = is > was ? (1 - Math.min(1, is)) ** 2 : 1
    const dt = Math.max(1 / 120, clock - this.moved)
    for (const q of KEYS) {
      const d = (to[q] - goal[q]) * k
      // A mean over the last few steps.
      const w = dt > 0.2 ? 1 : 1 - Math.exp(-dt / 0.045)
      this.hand[q] = lerp(this.hand[q], d / Math.min(dt, 0.05), w)
      goal[q] += d
    }
    this.moved = clock
    this.pull = pull
  }
  turn(daz: number, dpitch: number, pull = 16) {
    this.go({ ...this.goal, az: this.goal.az + daz, pitch: this.goal.pitch + dpitch }, pull)
  }
  /** Metres to the right and up, as seen. */
  shift(dx: number, dy: number, pull = 16) {
    const g = this.goal
    const [r, u] = [right(g), up(g)]
    this.go({ ...g, x: g.x + r.x * dx + u.x * dy, y: g.y + u.y * dy, z: g.z + r.z * dx + u.z * dy }, pull)
  }
  /** Below 1 nearer. The spot stays where it is in the picture. */
  zoom(factor: number, to?: Point, pull = 12) {
    const g = this.goal
    const { near, far } = this.room
    // No further than the limits, or the picture would slide sideways there.
    const d = Math.exp(g.far)
    // Nor further ahead of the picture than one can follow with the eyes.
    factor = clamp(factor, Math.exp(Math.min(0, this.now.far - 0.9 - g.far)), Math.exp(Math.max(0, this.now.far + 0.9 - g.far)))
    const f = factor < 1 ? Math.max(factor, Math.min(1, (near * 0.85) / d)) : Math.min(factor, Math.max(1, (far * 1.15) / d))
    const k = 1 - f
    this.go({ ...g, far: g.far + Math.log(f), ...(to && { x: g.x + (to.x - g.x) * k, y: g.y + (to.y - g.y) * k, z: g.z + (to.z - g.z) * k }) }, pull)
  }
  /** Nearer to a spot, which comes to the middle of the picture. */
  nearer(to: Point) {
    const g = this.goal
    this.goal = within({ ...g, ...to, far: g.far + Math.log(0.45) }, this.room)
    this.rest()
    this.pull = 5
  }
  /** The eye stays where it is and turns to a spot, by itself and without haste. */
  face(to: Point) {
    const g = this.goal
    const c = Math.cos(g.pitch) * Math.exp(g.far)
    const [x, y, z] = [g.x + Math.sin(g.az) * c - to.x, g.y + Math.sin(g.pitch) * Math.exp(g.far) - to.y, g.z + Math.cos(g.az) * c - to.z]
    const d = Math.hypot(x, y, z)
    if (d < 0.2) return
    this.goal = within({ ...to, far: Math.log(d), az: g.az + turn(g.az, Math.atan2(x, z)), pitch: Math.asin(y / d) }, this.room)
    this.rest()
    this.pull = 7
  }
  private rest() {
    for (const q of KEYS) this.hand[q] = 0
  }
  grip(down: boolean) {
    this.held = down
    if (down) return this.rest()
    // What was thrown goes on a little, and comes to rest.
    if (!this.still && this.clock - this.moved < FRESH && this.pull === 16) {
      const to = { ...this.goal }
      for (const q of KEYS) to[q] += this.hand[q] * FLING
      this.goal = within(to, this.room)
      this.pull = 6
    }
    this.rest()
  }
  /** The scan stands higher than before, because its ground came late: everything moves along. */
  lift(d: number) {
    this.goal.y += d
    this.now.y += d
    this.room.c.y += d
  }
  get moving() {
    return KEYS.some((q) => Math.abs(this.goal[q] - this.now[q]) > 1e-3 || Math.abs(this.speed[q]) > 1e-3)
  }
  update(dt: number) {
    this.clock += dt
    const { goal, now, speed, pull } = this
    if (!this.held) {
      const home = within(goal, this.room)
      const k = this.still ? 1 : 1 - Math.exp(-7 * dt)
      for (const q of KEYS) goal[q] += (home[q] - goal[q]) * k
    }
    if (this.still) return void Object.assign(now, goal)
    for (const q of KEYS) [now[q], speed[q]] = glide(now[q], speed[q], goal[q], pull, dt)
  }
}

/** One step towards a goal without a jolt at either end and without going past it. Exact for any length of step. */
export function glide(x: number, v: number, to: number, pull: number, dt: number): [number, number] {
  const d = x - to
  const e = Math.exp(-pull * dt)
  const w = (v + pull * d) * dt
  return [to + (d + w) * e, (v - pull * w) * e]
}
