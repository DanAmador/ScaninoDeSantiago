import type { PlaceNode, Route } from '../journey'
import type { Seat } from './seats'

/** The walk as numbers: how high the camera travels, where it comes down to a scan, how it looks at it, and where Dan
 *  is meanwhile. Everything follows from one number, u, the distance scrolled. The same u is always the same picture,
 *  whichever way it was reached. Nothing here draws, loads or remembers (tests/way.mjs runs it without a browser). */

/** The camera always looks at a point from a distance; zooming is only a change of distance. */
export interface Pose {
  x: number
  z: number
  dist: number
  az: number
  pitch: number
  /** Metres the point looked at sits above the ground. */
  lift: number
}
/** What is known of a scan before the walk is laid out, in metres. */
export interface Shape {
  /** Width of what matters in it, and its height. */
  across: number
  tall: number
  /** How far out it reaches on the ground. The camera of the walk stays beyond that. */
  edge: number
  /** Its middle, relative to the place: east, up, south. */
  focus: [number, number, number]
  /** Its best side, as the direction from it to the camera. Without one the walk decides. */
  az?: number
  pitch: number
  /** Viewing distance, if one was chosen. */
  dist?: number
  /** Somebody chose this very view for the walk (scene.walk): it is kept as it is, only never within what is shown. */
  exact?: boolean
  /** Radians the view turns to either side during a stay, and the directions from which it may be seen (limits.yaw). */
  drift?: number
  yaw?: [number, number]
  /** Where Dan stands, if that was chosen: metres to the right of its middle, and towards the eye. */
  dan?: [number, number]
  /** Dan stands to the right (1) or left (-1) of it. Without this, to the right. */
  side?: number
  /** The drawn Dan would stand in it or before it: they stay away until the walk goes on. */
  alone?: boolean
}
export interface Stop {
  p: PlaceNode
  shape: Shape
  seat?: Seat
  s: number
  /** From its first step to its last on the walk. */
  u0: number
  u1: number
  /** The camera when it has come down, and how far it turns to either side meanwhile. */
  pose: Pose
  drift: number
  /** Where Dan stands or sits meanwhile. */
  spot: { x: number; z: number; yaw: number }
  /** The path beside it, and how far off it he goes. */
  on: [number, number]
  off: number
}
export interface Walker {
  x: number
  z: number
  yaw: number
  /** 0 as he walks, 1 as he stands or sits at the scan. */
  turned: number
  seated: number
  /** 0 in his hands, 1 high up. */
  drone: number
  /** 1: not to be seen, because this scan has no room for them. */
  away?: number
}
export interface Moment {
  pose: Pose
  s: number
  /** The scan the walk stands at, and how much of the stay has passed. */
  stop?: Stop
  t: number
  /** The scan that is near, and how near: 1 when the camera has come down to it. */
  by?: Stop
  near: number
  walker: Walker
}

/** Viewing distance far from any scan. */
const HIGH = 4200
/** Metres the camera rises for every metre walked away from a scan. */
const SLOPE = 1.1
/** Scroll distance spent at a scan while Dan stands there: eight turns of a wheel, or 620 pixels under a thumb. */
export const STAY = 5600
/** Share of the height of the picture that a scan fills. */
const FILL = 0.42
/** Radians the view turns round a scan during a stay, to either side. */
export const DRIFT = 0.15
/** Metres of path between two known directions. */
const TURN = 250

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
/** From one direction to another the short way round. */
export const lean = (a: number, b: number, k: number) => a + turn(a, b) * k

/** Moves between two poses so that things on screen, not metres, change at an even pace. */
export function mix(a: Pose, b: Pose, e: number, hop = 0): Pose {
  const dist = Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), e) + hop)
  const along = Math.abs(Math.log(a.dist / b.dist)) > 0.5 && hop === 0 ? clamp((a.dist - dist) / (a.dist - b.dist), 0, 1) : hop > 0 ? smooth(0.12, 0.88, e) : e
  return { x: lerp(a.x, b.x, along), z: lerp(a.z, b.z, along), dist, az: lean(a.az, b.az, e), pitch: lerp(a.pitch, b.pitch, e), lift: lerp(a.lift, b.lift, along) }
}

/** Upright angle of the lens in degrees. Upright screens show a narrow strip, so close by it is a little wider there. */
export const lens = (tall: boolean, near: number) => (tall ? lerp(42, 50, near) : 42)

/** From how far a scan of this size fills its share of the picture, with land around it on every side. */
export function distance(q: Shape, aspect: number) {
  const out = (q.edge + Math.min(1.5, 0.5 * q.edge)) / Math.cos(q.pitch)
  const view = 2 * Math.tan((lens(aspect < 0.8, 1) * Math.PI) / 360)
  const high = q.tall * Math.cos(q.pitch) + q.across * Math.sin(q.pitch)
  const wide = (q.across * (aspect < 0.8 ? 0.85 : 1.2)) / (view * aspect)
  if (q.exact && q.dist) return Math.max(0.9, q.dist, out)
  return Math.max(0.9, q.dist ?? 0, high / (FILL * view), wide, out)
}

/** The recorded line without the wiggles of the GPS, and as it is drawn (path.ts), so that he walks on it and not beside it. */
export const STEP = 20
export function calm(route: Route, c: number, step: number, a: number, b: number): [number, number] {
  let [x, z, w] = [0, 0, 0]
  for (let j = -4; j <= 4; j++) {
    const q = c + (j / 4) * step
    if (q < a || q > b) continue
    const p = route.at(q)
    const k = 5 - Math.abs(j)
    x += p.x * k
    z += p.z * k
    w += k
  }
  return [x / w, z / w]
}
export function trail(route: Route, s: number): [number, number] {
  const at = clamp(s, 0, route.length)
  const stage = route.stageOf[route.index(at)]
  const [a, b] = [route.stageStart(stage), stage + 1 < route.first.length ? route.stageStart(stage + 1) : route.length]
  const n = Math.max(2, Math.round((b - a) / STEP) + 1)
  const step = (b - a) / (n - 1)
  const i = Math.min(n - 2, Math.floor((at - a) / step))
  const f = (at - a) / step - i
  const [p, q] = [calm(route, a + i * step, STEP, a, b), calm(route, a + (i + 1) * step, STEP, a, b)]
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]
}

/** The way between two scans, or from the start, or to the end. */
interface Leg {
  a?: Stop
  b?: Stop
  s0: number
  s1: number
  u0: number
  u1: number
  /** Two scans so close together that the camera goes from one to the other without climbing out. */
  short: boolean
  /** Matching metres of path and of scrolling. */
  ss: number[]
  us: number[]
}
/** Metres of path for one of scrolling: from high up a turn of the wheel leads far. Lower down it brings the camera nearer
 *  by the same share each time, so that the way down to a scan is one even move. */
const speed = (dist: number) => Math.min(2.1 * (dist / HIGH) ** 0.62, 0.0014 * dist)
/** How fast the walk may follow a wild turn of the wheel, in scrolling per second: everything on the way stays to be seen. */
export const haste = (m: Moment) => (m.stop ? 3000 : clamp((1.9 * m.pose.dist) / speed(m.pose.dist), 1300, 9000))

const search = (a: number[], v: number) => {
  let [lo, hi] = [0, a.length - 1]
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (a[m] <= v) lo = m
    else hi = m
  }
  return lo
}
const table = (from: number[], to: number[], v: number) => {
  const i = search(from, v)
  return lerp(to[i], to[i + 1], clamp((v - from[i]) / (from[i + 1] - from[i] || 1), 0, 1))
}

/** A spot of the walk that means the same on every shape of screen: at a scan or on the way to it (none: after the last), and the
 *  share of that stay or way that has passed. Scroll distances differ from screen to screen, see recover.ts. */
export interface Mark {
  id?: string
  stay: boolean
  e: number
}

export class Way {
  readonly stops: Stop[]
  private legs: Leg[] = []
  readonly end: number
  private turns: number[]
  /** Metres from the ground under the point looked at up to the middle of a scan. Known once the land is there. */
  rise: (stop: Stop) => number = (v) => v.shape.focus[1]
  /** Reduced motion: the view holds still at a scan. */
  still = false
  private upright: boolean
  readonly aspect: number

  constructor(readonly route: Route, own: { p: PlaceNode; shape: Shape; seat?: Seat }[], aspect: number) {
    this.upright = aspect < 0.8
    this.aspect = aspect
    this.turns = this.bearings(route)
    const sorted = [...own].sort((a, b) => a.p.s - b.p.s)
    this.stops = sorted.map((q) => this.place(q, aspect))
    let u = 0
    for (let i = 0; i <= this.stops.length; i++) {
      const [a, b] = [this.stops[i - 1], this.stops[i]]
      const leg: Leg = { a, b, s0: a?.s ?? 0, s1: b?.s ?? route.length, u0: u, u1: u, short: false, ss: [], us: [] }
      const gap = leg.s1 - leg.s0
      const apart = a && b ? Math.hypot(a.pose.x - b.pose.x, a.pose.z - b.pose.z) : 0
      leg.short = !!a && !!b && (gap < 3 * (a.pose.dist + b.pose.dist) || apart > 1.6 * gap)
      if (a && b && leg.short) {
        leg.u1 = u + 900 + 1300 * Math.log1p(apart / Math.min(a.pose.dist, b.pose.dist))
      } else {
        let s = leg.s0
        leg.ss.push(s)
        leg.us.push(u)
        while (s < leg.s1) {
          const step = clamp(this.height(leg, s) * 0.06, 0.4, 250)
          const to = leg.s1 - s < step * 1.5 ? leg.s1 : s + step
          u += (to - s) / speed(this.height(leg, (s + to) / 2))
          s = to
          leg.ss.push(s)
          leg.us.push(u)
        }
        leg.u1 = u
      }
      this.legs.push(leg)
      u = leg.u1
      if (b) {
        b.u0 = u
        u = b.u1 = u + STAY
      }
    }
    this.end = u
  }

  /** One stop, for a place as it is or as somebody is just trying it. */
  place({ p, shape, seat }: { p: PlaceNode; shape: Shape; seat?: Seat }, aspect = this.aspect): Stop {
    const { route } = this
    const on = trail(route, p.s)
    const dist = distance(shape, aspect)
    const az = shape.az ?? this.course(p.s)
    let drift = shape.drift ?? DRIFT
    if (shape.yaw && shape.yaw[1] < Math.PI) {
      const room = shape.yaw[1] - Math.abs(turn(shape.yaw[0], az))
      if (room > 0) drift = clamp(drift, -room, room)
    }
    const [x, z] = [p.x + shape.focus[0], p.z + shape.focus[2]]
    let spot
    if (seat) spot = { x: p.x + seat.feet[0], z: p.z + seat.feet[2], yaw: seat.yaw }
    else {
      // Beside what was scanned, to the right of it because the words stand on the left, and looking at it.
      const right = [Math.cos(az), -Math.sin(az)]
      const side = shape.side ?? 1
      const half = Math.tan((lens(aspect < 0.8, 1) * Math.PI) / 360) * aspect
      const beside = Math.min(dist * 0.25, 0.4 + shape.across * 0.12)
      // As far out as the picture reaches with all of him in it. Next to a toy there is no room: he stands behind it.
      const room = (dist - (shape.dan?.[1] ?? beside)) * half * 0.86 - 0.3
      const small = room < 0.5
      const fore = shape.dan?.[1] ?? (small ? -1.1 : beside)
      const out = shape.dan ? Math.sign(shape.dan[0]) * Math.min(Math.abs(shape.dan[0]), room) : side * (small ? 0.3 : Math.min(room, shape.across * 0.5 + 0.7))
      spot = { x: x + right[0] * out + Math.sin(az) * fore, z: z + right[1] * out + Math.cos(az) * fore, yaw: 0 }
      spot.yaw = Math.atan2(x - spot.x, z - spot.z)
    }
    return { p, shape, seat, drift, s: p.s, u0: 0, u1: 0, pose: { x, z, dist, az, pitch: shape.pitch, lift: shape.focus[1] }, spot, on, off: Math.hypot(spot.x - on[0], spot.z - on[1]) }
  }

  /** Viewing distance on a leg: it rises with every step away from a scan, until it is as high as the camera travels. */
  private height(l: Leg, s: number) {
    const p = 4
    let k = HIGH ** -p
    for (const [v, at] of [[l.a, l.s0], [l.b, l.s1]] as const) if (v) k += (v.pose.dist + SLOPE * Math.abs(s - at)) ** -p
    return k ** (-1 / p)
  }

  /** The direction of the walk as a whole, turned a little so that it leads through the picture. Where the path doubles
   *  back the camera turns over some kilometres, not at once. */
  course(s: number) {
    const x = clamp(s / TURN, 0, this.turns.length - 1.001)
    const i = Math.floor(x)
    return lerp(this.turns[i], this.turns[i + 1], x - i)
  }
  private bearings(route: Route) {
    const out: number[] = []
    for (let s = 0; s <= route.length + TURN; s += TURN) {
      const [a, b] = [route.glide(s - 2500), route.glide(s + 5500)]
      const az = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) + 0.38
      out.push(out.length ? out[out.length - 1] + turn(out[out.length - 1], az) : az)
    }
    const W = 8
    for (let pass = 0; pass < 2; pass++) {
      const old = [...out]
      out.forEach((_, i) => {
        let sum = 0
        for (let k = -W; k <= W; k++) sum += old[clamp(i + k, 0, old.length - 1)]
        out[i] = sum / (2 * W + 1)
      })
    }
    return out
  }

  /** The camera over the path, where no scan is near. */
  private over(s: number, dist: number): Pose {
    const high = smooth(Math.log(300), Math.log(2200), Math.log(dist))
    const here = trail(this.route, s)
    const g = this.route.glide(s)
    return {
      x: lerp(here[0], g[0], 0.6 * high), z: lerp(here[1], g[1], 0.6 * high), dist,
      az: this.course(s),
      pitch: lerp(0.4, 0.33, high), lift: 1.2 * (1 - high),
    }
  }

  /** Moves the picture just so far that a scan lies in it, with Dan where both fit. `own`: how much that scan matters here. */
  private frame(pose: Pose, v: Stop, own: number, dan: [number, number]) {
    const f = Math.log(pose.dist / v.pose.dist)
    const k = own * (1 - smooth(Math.log(20), Math.log(55), f))
    if (k <= 0) return
    // Far off, the camera turns until both lie behind each other: on narrow screens that is the only way to see them.
    const [bx, bz] = [dan[0] - v.pose.x, dan[1] - v.pose.z]
    const apart = Math.hypot(bx, bz) / pose.dist
    if (this.upright) pose.az += k * smooth(0.15, 0.5, apart) * smooth(Math.log(1.3), Math.log(3), f) * 0.5 * Math.sin(2 * turn(pose.az, Math.atan2(bx, bz)))
    const [sin, cos] = [Math.sin(pose.az), Math.cos(pose.az)]
    const [x, z] = [v.pose.x - pose.x, v.pose.z - pose.z]
    // Metres to the right of the middle, and nearer than the point looked at.
    const [right, near] = [x * cos - z * sin, x * sin + z * cos]
    const half = Math.tan((lens(this.upright, 0) * Math.PI) / 360) * this.aspect
    const over = (a: number, lo: number, hi: number) => (a < lo ? a - lo : a > hi ? a - hi : 0)
    const wide = 0.62 * half * Math.max(0.4 * pose.dist, pose.dist - near)
    const [r, n] = [k * over(right, -wide, wide), k * over(near, -1.6 * pose.dist, 0.26 * pose.dist)]
    pose.x += r * cos + n * sin
    pose.z += -r * sin + n * cos
  }

  /** Both ends of a leg as they are felt at s: how far aside the walk has gone to the scan, and how near the camera is. */
  private pull(l: Leg, s: number) {
    return ([[l.a, l.s0], [l.b, l.s1]] as const).flatMap(([v, at]) => {
      if (!v) return []
      const d = Math.abs(s - at)
      const f = Math.log(v.pose.dist + SLOPE * d)
      const own = l.a && l.b ? 1 - smooth(0.5, 0.9, d / (l.s1 - l.s0)) : 1
      const [lo, hi] = [Math.max(1.3 * v.off, 1.5 * v.pose.dist), Math.max(8 * v.off, 8 * v.pose.dist)]
      return [{ v, aside: own * (1 - smooth(Math.log(lo), Math.log(hi), f)), near: own * (1 - smooth(0, Math.log(14), f - Math.log(v.pose.dist))) }]
    })
  }

  /** Dan on a leg. e: share of a short one. */
  private step(l: Leg, s: number, e = 0): [number, number] {
    const [x, z] = trail(this.route, s)
    const ends = l.short ? [{ v: l.a!, aside: 1 - e }, { v: l.b!, aside: e }] : this.pull(l, s)
    return ends.reduce(([a, b], { v, aside }) => [a + aside * (v.spot.x - v.on[0]), b + aside * (v.spot.z - v.on[1])], [x, z])
  }

  /** The camera at a scan. t: how much of the stay has passed. */
  at(v: Stop, t: number): Pose {
    const k = this.still ? 0.5 : smooth(0, 1, t)
    return { ...v.pose, lift: this.rise(v), az: v.pose.az + v.drift * (2 * k - 1), dist: v.pose.dist * (1 + 0.1 * Math.cos(2 * Math.PI * k)) }
  }

  look(u_: number): Moment {
    const u = clamp(u_, 0, this.end)
    const i = this.stops.findIndex((v) => u <= v.u1)
    const v = this.stops[i]
    if (v && u >= v.u0) return this.stay(v, i, (u - v.u0) / (v.u1 - v.u0))
    const l = this.legs[i < 0 ? this.legs.length - 1 : i]
    if (l.short) {
      const e = smooth(l.u0, l.u1, u)
      const s = lerp(l.s0, l.s1, e)
      const [a, b] = [this.at(l.a!, 1), this.at(l.b!, 0)]
      const top = Math.max(a.dist, b.dist)
      const far = Math.hypot(a.x - b.x, a.z - b.z)
      const pose = mix(a, b, e, 4 * e * (1 - e) * Math.max(0.7, Math.log((0.9 * far) / top)))
      pose.pitch += 0.2 * Math.sin(Math.PI * e)
      const by = e < 0.5 ? l.a! : l.b!
      const dan = this.step(l, s, e)
      this.frame(pose, l.a!, 1 - smooth(0.3, 0.6, e), dan)
      this.frame(pose, l.b!, smooth(0.4, 0.7, e), dan)
      return { pose, s, t: 0, by, near: Math.abs(2 * e - 1), walker: { ...this.stride(l, s, e), turned: 0, seated: 0, drone: 0, away: by.shape.alone ? smooth(0.2, 0.6, Math.abs(2 * e - 1)) : 0 } }
    }
    const s = table(l.us, l.ss, u)
    let pose = this.over(s, this.height(l, s))
    let best: { v: Stop; near: number } | undefined
    for (const q of this.pull(l, s)) {
      const v0 = q.v
      const at = this.at(v0, v0 === l.a ? 1 : 0)
      // Always round the same side, also where the two directions are opposite.
      const ref = this.course(v0.s)
      pose.x += q.aside * (q.v.pose.x - q.v.on[0])
      pose.z += q.aside * (q.v.pose.z - q.v.on[1])
      pose = { ...pose, dist: Math.exp(lerp(Math.log(pose.dist), Math.log(at.dist + SLOPE * Math.abs(s - q.v.s)), q.near)), az: pose.az + (at.az - v0.pose.az + turn(ref, v0.pose.az) - turn(ref, pose.az)) * q.near, pitch: lerp(pose.pitch, at.pitch, q.near), lift: lerp(pose.lift, at.lift, q.near) }
      // Down over the roofs, not through them.
      pose.pitch += 0.12 * Math.sin(Math.PI * q.near) ** 2
      if (!best || q.near > best.near) best = q
    }
    const dan = this.step(l, s)
    for (const [v, at] of [[l.a, l.s0], [l.b, l.s1]] as const) if (v) this.frame(pose, v, l.a && l.b ? 1 - smooth(0.3, 0.72, Math.abs(s - at) / (l.s1 - l.s0)) : 1, dan)
    return { pose, s, t: 0, by: best?.near ? best.v : undefined, near: best?.near ?? 0, walker: { ...this.stride(l, s), turned: 0, seated: 0, drone: 0, away: best?.v.shape.alone ? smooth(0.2, 0.6, best.near) : 0 } }
  }

  /** Where he is and which way he goes. */
  private stride(l: Leg, s: number, e = 0) {
    const [x, z] = this.step(l, s, e)
    const h = l.short ? 0.02 : 1
    const at = (k: number) => (l.short ? this.step(l, lerp(l.s0, l.s1, clamp(e + k * h, 0, 1)), clamp(e + k * h, 0, 1)) : this.step(l, clamp(s + k * h, l.s0, l.s1)))
    const [a, b] = [at(-1), at(1)]
    return { x, z, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }
  }

  private stay(v: Stop, i: number, t: number): Moment {
    const later = t > 0.5
    const l = this.legs[later ? i + 1 : i]
    const way = this.stride(l, v.s, later ? 0 : 1).yaw
    const turned = later ? 1 - smooth(0.93, 1, t) : smooth(0, 0.07, t)
    return {
      pose: this.at(v, t), s: v.s, stop: v, t, by: v, near: 1,
      walker: {
        x: v.spot.x, z: v.spot.z, yaw: lean(way, v.spot.yaw, turned), turned,
        seated: v.seat?.sits ? smooth(0.07, 0.2, t) * (1 - smooth(0.82, 0.93, t)) : 0,
        away: v.shape.alone ? 1 : 0,
        drone: v.seat?.drone ? smooth(0.24, 0.5, t) * (1 - smooth(0.6, 0.8, t)) : 0,
      },
    }
  }

  /** Metres of path to scroll distance: just before any scan that stands there. */
  of(s: number) {
    const l = this.legs.find((q) => s <= q.s1) ?? this.legs[this.legs.length - 1]
    // The first scan may stand where the route begins: there is no way to it.
    if (l.s1 <= l.s0) return l.u0
    return l.short ? lerp(l.u0, l.u1, clamp((s - l.s0) / (l.s1 - l.s0 || 1), 0, 1)) : table(l.ss, l.us, s)
  }
  /** Where u is, for another screen, and back. */
  mark(u: number): Mark {
    const i = this.stops.findIndex((v) => u <= v.u1)
    const v = this.stops[i]
    if (v && u >= v.u0) return { id: v.p.id, stay: true, e: (u - v.u0) / (v.u1 - v.u0) }
    const l = this.legs[i < 0 ? this.legs.length - 1 : i]
    return { id: v?.p.id, stay: false, e: (u - l.u0) / (l.u1 - l.u0 || 1) }
  }
  spot({ id, stay, e }: Mark) {
    const i = this.stops.findIndex((v) => v.p.id === id)
    // A scan that is no longer on the walk.
    if (id && i < 0) return 0
    const q = stay ? this.stops[i] : this.legs[i < 0 ? this.legs.length - 1 : i]
    return lerp(q.u0, q.u1, clamp(e, 0, 1))
  }
}
