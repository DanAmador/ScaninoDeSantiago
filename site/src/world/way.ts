import type { PlaceNode, Route, Vec3 } from '../journey'
import type { Seat } from './seats'
import { roundOf, wayOf } from './setup'
import { type Track, from, laid, stepBack, track } from './track'

/** The walk as numbers: how high the camera travels, where it comes down to a scan, and how it goes along it. Everything follows
 *  from one number, u, the distance scrolled. The same u is always the same picture, whichever way it was reached, and nowhere does
 *  position, direction or speed jump. Nothing here draws, loads or remembers (tests/scroll.mjs runs it without a browser). */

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
/** One end of the way along a scan, as the walk between the scans sees it. */
interface Edge {
  /** Its lift is the height in the scan, without the land. */
  pose: Pose
  /** The walk at that spot, and metres from there to what is looked at. */
  on: [number, number]
  off: number
}
export interface Stop {
  p: PlaceNode
  shape: Shape
  seat?: Seat
  s: number
  /** From its first step to its last on the walk. */
  u0: number
  u1: number
  /** Scrolling from one to the other. */
  long: number
  /** The way of the camera along the scan: chosen (scene.path), or made from the view the walk comes down to. */
  track: Track
  chosen: boolean
  /** That view. */
  pose: Pose
  /** The largest distance on the way along it: from here on it is looked at. */
  full: number
  in: Edge
  out: Edge
  /** Where the drawn Dan would stand or sit meanwhile, the path beside it, and how far off it he goes. */
  spot: { x: number; z: number; yaw: number }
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
  /** The scan the walk goes along, and how much of that has passed. */
  stop?: Stop
  t: number
  /** The scan that is near, and how near: 1 when the camera has come down to it. */
  by?: Stop
  near: number
  /** How large a scan is in the picture, 0 to 1: the lens and the room for the words follow it. */
  close: number
  /** The lift of the pose is a true height, to which this share of the height of the land has to be added (rig.ts knows it). */
  land: number
}

/** Viewing distance far from any scan. */
const HIGH = 4200
/** Metres the camera rises for every metre walked away from a scan. */
const SLOPE = 1.1
/** Scrolling along a scan: the least, the most, and for everything that passes in the picture (Track.long). About seven turns of a
 *  wheel, or 500 pixels under a thumb, for a way that is no more than a look around. */
const STAY = { least: 4000, most: 14000, base: 2800, long: 2800 }
/** Scrolling in a second while the walk goes along a scan by itself. */
export const PACE = 520
/** Share of the height of the picture that a scan fills. */
const FILL = 0.42
/** Radians the view turns round a scan during a stay, to either side, where nobody chose a path. */
export const DRIFT = 0.15
/** Metres of path between two known directions. */
const TURN = 250
/** Scrolling over which the walk comes to rest on the path while the way along the scan takes over. */
const EASE = 900
/** Share of the way along a scan that it goes on beyond its ends. */
const BEYOND = 0.1

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
/** From one direction to another the short way round. */
export const lean = (a: number, b: number, k: number) => a + turn(a, b) * k

/** The larger of two, without a corner where they cross. */
export const most = (a: number, b: number, soft: number) => {
  const d = Math.abs(a - b)
  return Math.max(a, b) + (d < soft ? (soft - d) ** 2 / (4 * soft) : 0)
}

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

/** A smooth curve through a row of evenly spaced numbers. It has no corners, not even in its speed. */
export function spline(c: ArrayLike<number>, x: number) {
  const n = c.length - 1
  const i = clamp(Math.floor(x), 0, Math.max(0, n - 1))
  const t = clamp(x - i, 0, 1)
  const at = (k: number) => c[clamp(k, 0, n)]
  const [t2, t3] = [t * t, t * t * t]
  return (at(i - 1) * (1 - t) ** 3 + at(i) * (3 * t3 - 6 * t2 + 4) + at(i + 1) * (-3 * t3 + 3 * t2 + 3 * t + 1) + at(i + 2) * t3) / 6
}
/** What the camera needs of the line on the map, worked out once: the line itself, the same with all bends taken out, and the
 *  direction it leads in. */
interface Line {
  x: Float64Array
  z: Float64Array
  gx: number[]
  gz: number[]
  turns: number[]
}
const GLIDE = 200
const known = new WeakMap<Route, Line>()
function lineOf(route: Route): Line {
  const had = known.get(route)
  if (had) return had
  const n = Math.ceil(route.length / STEP) + 1
  const [x, z] = [new Float64Array(n), new Float64Array(n)]
  for (let i = 0; i < n; i++) [x[i], z[i]] = calm(route, Math.min(route.length, i * STEP), STEP, 0, route.length)
  const glide = Array.from({ length: Math.ceil(route.length / GLIDE) + 1 }, (_, i) => route.glide(i * GLIDE))
  const line = { x, z, gx: glide.map((g) => g[0]), gz: glide.map((g) => g[1]), turns: bearings(route) }
  known.set(route, line)
  return line
}
function bearings(route: Route) {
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

/** The way between two scans, or from the start, or to the end. */
interface Leg {
  a?: Stop
  b?: Stop
  s0: number
  s1: number
  u0: number
  u1: number
  /** Two scans so close together, or one over the other, that the camera goes from one to the other without climbing out. */
  short: boolean
  /** Matching metres of path and of scrolling, and how much of the one goes with the other. */
  ss: number[]
  us: number[]
  vs: number[]
  /** Scrolling over which it sets off, and comes to rest. */
  r0: number
  r1: number
}
/** Metres of path for one of scrolling: from high up a turn of the wheel leads far. Lower down it brings the camera nearer
 *  by the same share each time, so that the way down to a scan is one even move. */
const speed = (dist: number) => Math.min(2.1 * (dist / HIGH) ** 0.62, 0.0014 * dist)
/** The most that the eye, or what it looks at, moves for one of scrolling, as a share of the distance between them. */
const QUICK = 0.0019
/** And at most, wherever it is. */
const HOP = 0.002
const eyeOf = (p: Pose) => {
  const c = p.dist * Math.cos(p.pitch)
  return [p.x + Math.sin(p.az) * c, p.z + Math.cos(p.az) * c, p.dist * Math.sin(p.pitch)]
}
/** How much two pictures differ, in the same measure. */
const stir = (a: Pose, b: Pose) => {
  const [p, q] = [eyeOf(a), eyeOf(b)]
  return Math.max(Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])) / Math.min(a.dist, b.dist)
}
/** How fast the walk may follow a wild turn of the wheel, in scrolling per second: everything on the way stays to be seen. */
export const haste = (m: Moment) => lerp(clamp((2.6 * m.pose.dist) / speed(m.pose.dist), 1800, 9000), 2600, m.near)
/** From rest to full speed over r: how far one has come at x, with speed 1 afterwards. */
const start = (x: number, r: number) => {
  if (x >= r) return x - r / 2
  const t = x / r
  return r * (t ** 3 - t ** 4 / 2)
}
/** More than `lo` to `hi` is brought back, gently at first. */
const beyond = (v: number, lo: number, hi: number) => {
  const soft = 0.25 * (hi - lo)
  const over = v > hi ? v - hi : v < lo ? v - lo : 0
  return over && (over * Math.abs(over)) / (Math.abs(over) + soft)
}

const search = (a: number[], v: number) => {
  let [lo, hi] = [0, a.length - 1]
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (a[m] <= v) lo = m
    else hi = m
  }
  return lo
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
  private line: Line
  /** Where the heights of a scan are counted from. Known once the land is there. */
  rise: (p: PlaceNode) => number = () => 0
  /** Reduced motion: the view holds still at a scan. */
  still = false
  private upright: boolean
  readonly aspect: number

  constructor(readonly route: Route, own: { p: PlaceNode; shape: Shape; seat?: Seat }[], aspect: number) {
    this.upright = aspect < 0.8
    this.aspect = aspect
    this.line = lineOf(route)
    const sorted = [...own].sort((a, b) => a.p.s - b.p.s)
    this.stops = sorted.map((q) => this.place(q, aspect))
    let u = 0
    for (let i = 0; i <= this.stops.length; i++) {
      const [a, b] = [this.stops[i - 1], this.stops[i]]
      const leg: Leg = { a, b, s0: a?.s ?? 0, s1: b?.s ?? route.length, u0: u, u1: u, short: false, ss: [], us: [], vs: [], r0: 0, r1: 0 }
      const gap = leg.s1 - leg.s0
      const apart = a && b ? Math.hypot(a.out.pose.x - b.in.pose.x, a.out.pose.z - b.in.pose.z) : 0
      leg.short = !!a && !!b && (gap < 3 * (a.out.pose.dist + b.in.pose.dist) || apart > 1.6 * gap)
      if (a && b && leg.short) {
        const [p, q] = [a.out.pose, b.in.pose]
        leg.u1 = u + 1300 + 1300 * Math.log1p(apart / Math.min(p.dist, q.dist)) + 700 * Math.max(Math.abs(turn(p.az, q.az)), Math.abs(Math.log(p.dist / q.dist)))
        // Longer still, where one could not follow it with the eyes otherwise.
        const n = 40
        const row = Array.from({ length: n + 1 }, (_, i) => this.across(leg, lerp(leg.u0, leg.u1, i / n)).pose)
        const most = Math.max(...row.slice(1).map((c, i) => stir(row[i], c))) * n / (leg.u1 - u)
        if (most > HOP) leg.u1 = u + ((leg.u1 - u) * most) / HOP
      } else if (gap > 0) {
        for (let s = leg.s0; ; ) {
          leg.ss.push(s)
          if (s >= leg.s1) break
          const step = clamp(this.height(leg, s) * 0.06, 0.4, 250)
          s = leg.s1 - s < step * 1.5 ? leg.s1 : s + step
        }
        // Where the picture turns or slides more than the way itself would, the walk goes slower.
        const own = leg.ss.map((s) => this.between(leg, s).pose)
        const slow = own.map((p, i) => {
          const [a, b] = [Math.max(0, i - 1), Math.min(own.length - 1, i + 1)]
          const v = speed(this.height(leg, leg.ss[i]))
          const most = stir(own[a], own[b]) / (leg.ss[b] - leg.ss[a]) / QUICK
          return Math.log(1 / v + 0.5 * (Math.hypot(1, (most - 1 / v) * v) + (most - 1 / v) * v - 1) / v)
        })
        // Evenly, over a row of steps.
        const W = 5
        const even = (row: number[]) => row.map((_, i) => {
          let [sum, n] = [0, 0]
          for (let k = -W; k <= W; k++) if (row[i + k] !== undefined) [sum, n] = [sum + (W + 1 - Math.abs(k)) * row[i + k], n + W + 1 - Math.abs(k)]
          return sum / n
        })
        leg.vs = even(slow).map((v) => Math.exp(-v))
        // A short, sharp turn is lost in that: there it goes slower still, with the steps around it.
        const over = own.map((_, i) => {
          const [a, b] = [Math.max(0, i - 1), Math.min(own.length - 1, i + 1)]
          return Math.log(Math.max(1, (stir(own[a], own[b]) / (leg.ss[b] - leg.ss[a])) * leg.vs[i] / HOP))
        })
        const more = even(over.map((_, i) => Math.max(...over.slice(Math.max(0, i - W), i + W + 1))))
        leg.vs = leg.vs.map((v, i) => v * Math.exp(-more[i]))
        let x = 0
        leg.us = leg.ss.map((s, i) => (x += i ? ((s - leg.ss[i - 1]) * (1 / leg.vs[i] + 1 / leg.vs[i - 1])) / 2 : 0))
        // It sets off from a scan and comes to one without a jolt.
        leg.r0 = a ? Math.min(EASE, 0.4 * x) : 0
        leg.r1 = b ? Math.min(EASE, 0.4 * x) : 0
        leg.u1 = u + x + (leg.r0 + leg.r1) / 2
      }
      this.legs.push(leg)
      u = leg.u1
      if (b) {
        b.u0 = u
        u = b.u1 = u + b.long
      }
    }
    this.end = u
  }

  /** Metres of path, x of scrolling into a leg. */
  private far(l: Leg, x: number) {
    const all = l.us[l.us.length - 1]
    const long = l.u1 - l.u0
    const v = clamp(x < long / 2 ? (l.r0 ? start(x, l.r0) : x) : all - (l.r1 ? start(long - x, l.r1) : long - x), 0, all)
    const i = search(l.us, v)
    const h = l.us[i + 1] - l.us[i]
    const t = clamp((v - l.us[i]) / h, 0, 1)
    const [t2, t3] = [t * t, t * t * t]
    return l.ss[i] * (2 * t3 - 3 * t2 + 1) + l.vs[i] * h * (t3 - 2 * t2 + t) + l.ss[i + 1] * (3 * t2 - 2 * t3) + l.vs[i + 1] * h * (t3 - t2)
  }

  /** The way of the camera along a scan: the one that was chosen, or a turn round the view it is seen from. */
  private along(p: PlaceNode, shape: Shape, dist: number, az: number, drift: number, tall: boolean): { track: Track; chosen: boolean; seconds?: number; metres?: number } {
    const own = wayOf(p.scene)
    if (own) {
      const mid = roundOf(p.scene)?.c ?? shape.focus
      const way = laid(own.eyes, own.looks ?? own.eyes.map(() => mid), stepBack(tall, p.scene?.setting))
      if (way) return { track: way, chosen: true, seconds: own.seconds, metres: own.metres }
      console.warn('this path leads nowhere:', p.id)
    }
    const at = (k: number, d: number) => from(shape.focus, az + drift * k, shape.pitch, dist * d)
    return { track: track([at(-1, 1.08), at(0, 0.94), at(1, 1.08)], [shape.focus, shape.focus, shape.focus]), chosen: false }
  }
  /** Eye and point looked at as the numbers of a pose. Its x, z and lift are still those of the scan. */
  private seen({ eye, look }: { eye: Vec3; look: Vec3 }): Pose {
    const [x, y, z] = eye.map((v, k) => v - look[k])
    const dist = Math.hypot(x, y, z)
    return { x: look[0], z: look[2], lift: look[1], dist, az: Math.atan2(x, z), pitch: Math.asin(clamp(y / (dist || 1), -1, 1)) }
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
      // On wide screens the picture is moved to the right for the words (rig.ts), so there is less of it on that side.
      const right_ = (shape.dan ? shape.dan[0] : side) > 0 && aspect >= 0.8
      const room = (dist - (shape.dan?.[1] ?? beside)) * half * (right_ ? 0.7 : 0.86) - 0.3
      const small = room < 0.5
      const fore = shape.dan?.[1] ?? (small ? -1.1 : beside)
      const out = shape.dan ? Math.sign(shape.dan[0]) * Math.min(Math.abs(shape.dan[0]), room) : side * (small ? 0.3 : Math.min(room, shape.across * 0.5 + 0.7))
      spot = { x: x + right[0] * out + Math.sin(az) * fore, z: z + right[1] * out + Math.cos(az) * fore, yaw: 0 }
      spot.yaw = Math.atan2(x - spot.x, z - spot.z)
    }
    const { track, chosen, seconds, metres } = this.along(p, shape, dist, az, drift, aspect < 0.8)
    const v = { p, track }
    const edge = (t: number): Edge => {
      const pose = this.pose(v, t)
      const { x, z } = this.over(p.s, pose.dist)
      return { pose, on: [x, z], off: Math.hypot(pose.x - x, pose.z - z) }
    }
    const long = metres ?? (seconds ? seconds * PACE : STAY.base + STAY.long * track.long)
    return {
      p, shape, seat, s: p.s, u0: 0, u1: 0, long: clamp(long, STAY.least / 2, STAY.most * (metres || seconds ? 4 : 1)), track, chosen,
      pose: chosen ? this.pose(v, 0.5) : { x, z, dist, az, pitch: shape.pitch, lift: shape.focus[1] }, full: track.far, in: edge(0), out: edge(1),
      spot, on, off: Math.hypot(spot.x - on[0], spot.z - on[1]),
    }
  }
  private pose({ p, track }: { p: PlaceNode; track: Track }, t: number): Pose {
    const q = this.seen(track.at(t))
    return { ...q, x: q.x + p.x, z: q.z + p.z }
  }

  /** Viewing distance on a leg: it rises with every step away from a scan, until it is as high as the camera travels. */
  private height(l: Leg, s: number) {
    const p = 4
    let k = HIGH ** -p
    if (l.a) k += (l.a.out.pose.dist + SLOPE * Math.abs(s - l.s0)) ** -p
    if (l.b) k += (l.b.in.pose.dist + SLOPE * Math.abs(s - l.s1)) ** -p
    return k ** (-1 / p)
  }

  /** The direction of the walk as a whole, turned a little so that it leads through the picture. Where the path doubles
   *  back the camera turns over some kilometres, not at once. */
  course(s: number) {
    return spline(this.line.turns, s / TURN)
  }

  /** The camera over the path, where no scan is near. */
  private over(s: number, dist: number): Pose {
    const { x, z, gx, gz } = this.line
    const high = smooth(Math.log(300), Math.log(2200), Math.log(dist))
    return {
      x: lerp(spline(x, s / STEP), spline(gx, s / GLIDE), 0.6 * high), z: lerp(spline(z, s / STEP), spline(gz, s / GLIDE), 0.6 * high), dist,
      az: this.course(s),
      pitch: lerp(0.4, 0.33, high), lift: 1.2 * (1 - high),
    }
  }

  /** Moves the picture just so far that a scan lies in it. `own`: how much that scan matters here. */
  private frame(pose: Pose, { pose: at }: Edge, own: number) {
    const k = own * (1 - smooth(Math.log(20), Math.log(55), Math.log(pose.dist / at.dist)))
    if (k <= 0) return
    const [sin, cos] = [Math.sin(pose.az), Math.cos(pose.az)]
    const [x, z] = [at.x - pose.x, at.z - pose.z]
    // Metres to the right of the middle, and nearer than the point looked at.
    const [right, near] = [x * cos - z * sin, x * sin + z * cos]
    const half = Math.tan((lens(this.upright, 0) * Math.PI) / 360) * this.aspect
    const wide = 0.55 * half * most(0.4 * pose.dist, pose.dist - near, 0.6 * pose.dist)
    const [r, n] = [k * beyond(right, -wide, wide), k * beyond(near, -1.5 * pose.dist, 0.2 * pose.dist)]
    pose.x += r * cos + n * sin
    pose.z += -r * sin + n * cos
  }

  /** Both ends of a leg as they are felt at s: how far aside the walk has gone to the scan, and how near the camera is. */
  private pull(l: Leg, s: number) {
    return ([[l.a, l.a?.out, l.s0], [l.b, l.b?.in, l.s1]] as const).flatMap(([v, end, at]) => {
      if (!v || !end) return []
      const d = Math.abs(s - at)
      const f = Math.log(end.pose.dist + SLOPE * d)
      const own = l.a && l.b ? 1 - smooth(0.5, 0.9, d / (l.s1 - l.s0)) : 1
      const [lo, hi] = [Math.max(1.3 * end.off, 1.5 * end.pose.dist), Math.max(8 * end.off, 8 * end.pose.dist)]
      return [{ v, end, d, own, aside: own * (1 - smooth(Math.log(lo), Math.log(hi), f)), near: own * (1 - smooth(0, Math.log(14), f - Math.log(end.pose.dist))) }]
    })
  }

  /** The camera at a scan. t: how much of the way along it has passed; also a little before and after it. */
  at(v: Stop, t: number): Pose {
    const q = this.pose(v, this.still ? 0.5 : t)
    q.lift += this.rise(v.p)
    return q
  }
  /** Beyond its ends the way along a scan goes on as fast as it went, and dies away. */
  private past = (v: Stop, d: number) => BEYOND * (1 - Math.exp(-d / (v.long * BEYOND)))
  /** How large a scan is in the picture. */
  private close = (v: Stop, dist: number) => 1 - smooth(0, Math.log(7), Math.log(dist / v.full))

  look(u_: number): Moment {
    const u = clamp(u_, 0, this.end)
    const i = this.stops.findIndex((v) => u <= v.u1)
    const v = this.stops[i]
    if (v && u >= v.u0) {
      const t = (u - v.u0) / (v.u1 - v.u0)
      return { pose: this.at(v, t), s: v.s, stop: v, t, by: v, near: 1, close: 1, land: 0 }
    }
    const l = this.legs[i < 0 ? this.legs.length - 1 : i]
    if (l.short) return this.across(l, u)
    return this.between(l, this.far(l, u - l.u0), u - l.u0, l.u1 - u)
  }

  /** The way between two scans that lie apart. `on`, `off`: how much has been scrolled since the one, and will be to the other. */
  private between(l: Leg, s: number, on = 0, off = 0): Moment {
    const pose = this.over(s, this.height(l, s))
    const ends = this.pull(l, s)
    let best: (typeof ends)[number] | undefined
    let [close, land] = [0, 1]
    for (const q of ends) {
      const [v0, at] = [q.v, q.v === l.a ? this.at(q.v, 1 + this.past(q.v, on)) : this.at(q.v, -this.past(q.v, off))]
      pose.x += q.aside * (at.x - q.end.on[0])
      pose.z += q.aside * (at.z - q.end.on[1])
      pose.dist = Math.exp(lerp(Math.log(pose.dist), Math.log(at.dist + SLOPE * q.d), q.near))
      // Always round the same side, also where the two directions are opposite.
      const ref = this.course(v0.s)
      pose.az = lerp(pose.az, ref + turn(ref, q.end.pose.az) + turn(q.end.pose.az, at.az), q.near)
      // Down over the roofs, not through them.
      pose.pitch = lerp(pose.pitch, at.pitch, q.near) + 0.12 * Math.sin(Math.PI * q.near) ** 2
      pose.lift = lerp(pose.lift, at.lift, q.near)
      land *= 1 - q.near
      if (!best || q.near > best.near) best = q
    }
    for (const q of ends) this.frame(pose, q.end, l.a && l.b ? 1 - smooth(0.3, 0.72, q.d / (l.s1 - l.s0)) : 1)
    for (const q of ends) close += q.own * this.close(q.v, pose.dist)
    return { pose, s, t: 0, by: best?.near ? best.v : undefined, near: best?.near ?? 0, close: Math.min(1, close), land }
  }

  /** From one scan straight to the next. */
  private across(l: Leg, u: number): Moment {
    const [v, w] = [l.a!, l.b!]
    const e = smooth(l.u0, l.u1, u)
    const [a, b] = [this.at(v, 1 + this.past(v, u - l.u0)), this.at(w, -this.past(w, l.u1 - u))]
    const [p, q] = [v.out.pose, w.in.pose]
    // Where one lies over the other there is nothing to climb over.
    const far = Math.hypot(p.x - q.x, p.z - q.z)
    const top = Math.max(p.dist, q.dist)
    const hop = Math.max(0.7 * smooth(0.1, 0.8, far / top), Math.log(Math.max(1e-3, (0.9 * far) / top)))
    const pose = mix(a, b, e, 4 * e * (1 - e) * hop + 1e-9)
    // The way round is chosen once, also where the two look in opposite directions.
    const from = p.az + turn(p.az, a.az)
    pose.az = lerp(from, p.az + turn(p.az, q.az) + turn(q.az, b.az), e)
    pose.pitch += 0.2 * Math.sin(Math.PI * e) ** 2 * smooth(0.05, 0.5, hop)
    this.frame(pose, v.out, 1 - smooth(0.3, 0.6, e))
    this.frame(pose, w.in, smooth(0.4, 0.7, e))
    return { pose, s: lerp(l.s0, l.s1, e), t: 0, by: e < 0.5 ? v : w, near: Math.abs(2 * e - 1), close: lerp(this.close(v, pose.dist), this.close(w, pose.dist), e), land: 0 }
  }

  // ---- the drawn Dan, for whoever switches the figure on again (FIGURE in config.ts)
  /** Where he is on a leg. e: share of a short one. */
  private step(l: Leg, s: number, e = 0): [number, number] {
    const [x, z] = trail(this.route, s)
    const ends = l.short ? [{ v: l.a!, aside: 1 - e }, { v: l.b!, aside: e }] : this.pull(l, s)
    return ends.reduce(([a, b], { v, aside }) => [a + aside * (v.spot.x - v.on[0]), b + aside * (v.spot.z - v.on[1])], [x, z])
  }
  /** Where he is and which way he goes. */
  private stride(l: Leg, s: number, e = 0) {
    const [x, z] = this.step(l, s, e)
    const h = l.short ? 0.02 : 1
    const at = (k: number) => (l.short ? this.step(l, lerp(l.s0, l.s1, clamp(e + k * h, 0, 1)), clamp(e + k * h, 0, 1)) : this.step(l, clamp(s + k * h, l.s0, l.s1)))
    const [a, b] = [at(-1), at(1)]
    return { x, z, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }
  }
  walker(u: number, { stop: v, s, t, by, near }: Moment): Walker {
    const i = this.stops.findIndex((q) => u <= q.u1)
    if (!v) {
      const l = this.legs[i < 0 ? this.legs.length - 1 : i]
      return { ...this.stride(l, s, l.short ? smooth(l.u0, l.u1, u) : 0), turned: 0, seated: 0, drone: 0, away: by?.shape.alone ? smooth(0.2, 0.6, near) : 0 }
    }
    const later = t > 0.5
    const way = this.stride(this.legs[later ? i + 1 : i], v.s, later ? 0 : 1).yaw
    const turned = later ? 1 - smooth(0.93, 1, t) : smooth(0, 0.07, t)
    return {
      x: v.spot.x, z: v.spot.z, yaw: lean(way, v.spot.yaw, turned), turned,
      seated: v.seat?.sits ? smooth(0.07, 0.2, t) * (1 - smooth(0.82, 0.93, t)) : 0,
      away: v.shape.alone ? 1 : 0,
      drone: v.seat?.drone ? smooth(0.24, 0.5, t) * (1 - smooth(0.6, 0.8, t)) : 0,
    }
  }

  /** Metres of path to scroll distance: just before any scan that stands there. */
  of(s: number) {
    const l = this.legs.find((q) => s <= q.s1) ?? this.legs[this.legs.length - 1]
    // The first scan may stand where the route begins: there is no way to it.
    if (l.s1 <= l.s0) return l.u0
    if (l.short) return lerp(l.u0, l.u1, clamp((s - l.s0) / (l.s1 - l.s0 || 1), 0, 1))
    let [lo, hi] = [0, l.u1 - l.u0]
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2
      if (this.far(l, m) < s) lo = m
      else hi = m
    }
    return l.u0 + hi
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
