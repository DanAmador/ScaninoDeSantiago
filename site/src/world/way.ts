import type { PlaceNode, Route, Vec3 } from '../journey'
import { USUAL, between, open, seenBy } from './film'
import type { Seat } from './seats'
import { CROSS, type Near, laidOf, blockView } from './block'
import { overOf, overView } from './inside'
import { roomOf } from './room'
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
  /** Upright angle of the lens on a wide screen, how soft it is around what is looked at, and the fog of a low view: only where a path asks for it, see film.ts. */
  lens?: number
  blur?: number
  fog?: number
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
  /** The same with the look from above into its room before and after it (over). Without one they are u0 and u1. */
  d0: number
  d1: number
  /** Where the camera looks into its room from above, over a low wall: before it goes down into it, and once it is up again. Their lift is the height in the scan.
   *  In a building with several rooms only the first has the one and the last the other, and then it is the whole house that one looks into. */
  over?: [Pose | undefined, Pose | undefined]
  /** Scrolling from one to the other, and the most of it in a second. */
  long: number
  most: number
  /** The way of the camera along the scan: chosen (scene.path), or made from the view the walk comes down to. */
  track: Track
  chosen: boolean
  /** That view. */
  pose: Pose
  /** Share of the way at which it is seen from its best side: whoever comes by a link, by "Next" or by a click stands there. */
  best: number
  /** What the way looks at first, and at last, lies outside of the subject: the scan opens already while the camera comes down to it, and still as it leaves. */
  early: [boolean, boolean]
  /** The largest distance on the way along it, or that of the look from above: from here on it is looked at. */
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
  /** From room to room of a building: the two it goes between, and how far each of them is the one that is left or come to. */
  rooms?: Near[]
  /** After the last scan: how far the camera has risen to the whole route, 0 to 1 (rig.ts). */
  up?: number
}

/** The camera over the path, far from any scan: from how far it looks, how far ahead of the walker (as a share of that), and how it is
 *  turned from the way ahead and tipped. The walker is in the lower middle and the path leads from there into the picture. An upright
 *  screen is so narrow that the path would run out at its side: there it is higher, looks straight along it, and leaves room for the words. */
const CRUISE = { wide: { high: 1800, ahead: 0.3, side: 0.2, pitch: 0.28 }, tall: { high: 2600, ahead: 0.12, side: 0.1, pitch: 0.32 } }
type Cruise = (typeof CRUISE)['wide']
/** Metres the camera rises for every metre walked away from a scan. */
const SLOPE = 1.1
/** Scrolling along a scan: the least, the most, and for everything that passes in the picture (Track.long). A notch of
 *  the wheel is about 700. So the widest ways, nearly all round, take some 16 notches of 20 degrees each; a look around takes four. With
 *  a hundred scans on the walk, more than that is work. */
const STAY = { least: 4000, most: 11500, base: 2400, long: 1400 }
/** The most for a way that looks at several things in turn: it goes past each of them and turns from one to the next. Squeezed into the length of a
 *  way round one thing, all of that would pass twice as fast. */
const WEAVE = 20000
/** How much of the picture may pass in a second (see stir), however wildly somebody scrolls. Along a scan 1 is a turn of one radian round
 *  it: 45 degrees in a second, and 62 for a hand that goes on pushing, because that one wants to get on. On the way down to it and up again
 *  the picture may turn by twice that, and slide or come nearer by RUSH: there everything streams towards one spot. */
const DIZZY = [0.78, 1.08]
const RUSH = 4.5
/** Seconds that a scan stands at the least, also where hardly anything turns there and one would be through at once. Not where somebody chose how long. */
const STAND = 3.2
/** Scrolling in a second while the walk goes along a scan by itself: some 22 seconds for nearly all the way round, 15 degrees in each. */
export const PACE = 520
/** Share of the height of the picture that a scan fills. */
const FILL = 0.42
/** Radians the view turns round a scan during a stay, to either side, where nobody chose a path. */
export const DRIFT = 0.15
/** Metres of path between two known directions. */
const TURN = 250
/** Scrolling over which the walk comes to rest on the path while the way along the scan takes over. */
export const EASE = 900
/** Share of the way along a scan that it goes on beyond its ends. */
const BEYOND = 0.1
/** Scrolling over which one looks into a room from above. The picture turns a little meanwhile, this much in all: scrolling always moves it. */
export const REST = 1400
const SWAY = 0.07
/** The least scrolling from there down into the room, and from the room up. */
const DIVE = 1800

/** The best side of a scan on a way that was chosen. That is its middle, unless one would look at the back of the thing there: a way all
 *  round a statue passes its face near one end. Where it looks at several things it is a moment at which it looks at one of them, whichever
 *  that is, and not one on the way from the one to the next. Of these the thing nearest to the middle of the scan is the one it is about. */
function bestOf({ at, rests, spots: those = [] }: Track, az?: number, mid: Vec3 = [0, 0, 0]) {
  if (rests) {
    const off = (p: Vec3) => Math.hypot(p[0] - mid[0], p[2] - mid[2])
    const least = Math.min(...those.map(off))
    const some = Array.from({ length: 77 }, (_, i) => 0.12 + i / 100).filter(rests)
    const main = some.filter((t) => off(at(t).look) < least + 0.05)
    const all = main.length ? main : some
    const front = az === undefined ? all : all.filter((t) => { const { eye, look } = at(t); return Math.abs(turn(az, Math.atan2(eye[0] - look[0], eye[2] - look[2]))) < 0.8 })
    return (front.length ? front : all).reduce((a, b) => (Math.abs(b - 0.5) < Math.abs(a - 0.5) - 1e-9 ? b : a), all[0] ?? 0.5)
  }
  if (az === undefined) return 0.5
  const off = (t: number) => {
    const { eye, look } = at(t)
    return Math.abs(turn(az, Math.atan2(eye[0] - look[0], eye[2] - look[2])))
  }
  if (off(0.5) < 0.8) return 0.5
  // Not at the very ends: there the camera is still far away.
  const spots = Array.from({ length: 31 }, (_, i) => 0.12 + (0.76 * i) / 30)
  const best = spots.reduce((a, b) => (off(b) < off(a) ? b : a))
  return off(best) < 0.8 ? best : 0.5
}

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
  return { x: lerp(a.x, b.x, along), z: lerp(a.z, b.z, along), dist, az: lean(a.az, b.az, e), pitch: lerp(a.pitch, b.pitch, e), lift: lerp(a.lift, b.lift, along), ...glass(a, b, e) }
}
/** The lens between two poses. Two that say nothing of it go on saying nothing. */
type Seen = Pick<Pose, 'lens' | 'blur' | 'fog'>
const glass = (a: Seen, b: Seen, e: number) =>
  a.lens === undefined && b.lens === undefined ? undefined : { lens: between(a.lens ?? USUAL, b.lens ?? USUAL, e), blur: lerp(a.blur ?? 0, b.blur ?? 0, e), fog: lerp(a.fog ?? 0, b.fog ?? 0, e) }

/** Upright angle of the lens in degrees. Upright screens show a narrow strip, so close by it is a little wider there. own: the lens that a
 *  path asks for, as on a wide screen. */
export const lens = (tall: boolean, near: number, own = USUAL) => seenBy(tall ? lerp(USUAL, 50, near) : USUAL, own)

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
  /** The same for the camera between the scans, which is nearer to the path and follows more of its bends. */
  heads: number[]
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
  const line = { x, z, gx: glide.map((g) => g[0]), gz: glide.map((g) => g[1]), turns: bearings(route), heads: bearings(route, 800, 3800, 0, 7) }
  known.set(route, line)
  return line
}
function bearings(route: Route, back = 2500, fore = 5500, side = 0.38, W = 8) {
  const out: number[] = []
  for (let s = 0; s <= route.length + TURN; s += TURN) {
    const [a, b] = [route.glide(s - back), route.glide(s + fore)]
    const az = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) + side
    out.push(out.length ? out[out.length - 1] + turn(out[out.length - 1], az) : az)
  }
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
  /** From room to room of one building: over its walls. */
  indoors?: boolean
  /** Matching metres of path (on a short one the share of the way) and of scrolling, and how much of the one goes with the other. */
  ss: number[]
  us: number[]
  vs: number[]
  /** Scrolling over which it sets off, and comes to rest. */
  r0: number
  r1: number
}
/** Metres of path for one of scrolling: from high up a turn of the wheel leads far. Lower down it brings the camera nearer
 *  by the same share each time, so that the way down to a scan is one even move. */
const speed = (dist: number, high: number) => Math.min(2.1 * (dist / high) ** 0.62, 0.0014 * dist)
/** The most that the eye, or what it looks at, moves for one of scrolling, as a share of the distance between them. */
const QUICK = 0.0019
/** And at most, wherever it is. */
const HOP = 0.002
/** On the way from the last scan on the path back to a town where paths meet: the share of it at which the path is over. The camera does not go by it. */
const LEFT = 0.3
/** Scrolling that even the shortest way from scan to scan takes, besides what passes in the picture. */
const LEAP = 1500
/** Five rooms of one house follow each other, with an arch in between each time. So these are passed a little faster than those from place to place, and the ways
 *  along the rooms are shorter by this share, unless somebody chose how long: all of the house shall not take more than 45000. */
const [BRISK, INDOORS] = [1.7, 0.67]
/** How far a way from scan to scan arches, so that its top is `up` higher (in logarithms) than its higher end. `apart`: how much the two ends
 *  differ. Counted from the middle between them it would hardly climb where one end is low, and creep over the ground to it. */
const arch = (up: number, apart: number) => ((apart + 2 * up + Math.sqrt((apart + 2 * up) ** 2 - apart ** 2)) / 4) * smooth(0, 0.35, up)
const eyeOf = (p: Pose) => {
  const c = p.dist * Math.cos(p.pitch)
  return [p.x + Math.sin(p.az) * c, p.z + Math.cos(p.az) * c, p.dist * Math.sin(p.pitch)]
}
/** How much two pictures differ, in the same measure. */
export const stir = (a: Pose, b: Pose) => {
  const [p, q] = [eyeOf(a), eyeOf(b)]
  const wider = a.lens === b.lens ? 0 : Math.abs(open(a.lens ?? USUAL) - open(b.lens ?? USUAL))
  return Math.max(wider, Math.max(Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])) / Math.min(a.dist, b.dist))
}
/** How fast the walk may follow a wild turn of the wheel, in scrolling per second: everything on the way stays to be seen. passes, turns: how
 *  much passes in the picture here for one of scrolling, and how far it turns. eager: 1 for a hand that has been pushing on for a while. */
export const haste = (m: Moment, passes = 0, turns = 0, eager = 0) => {
  const calm = lerp(DIZZY[0], DIZZY[1], eager)
  const free = lerp(clamp((2.6 * m.pose.dist) / speed(m.pose.dist, CRUISE.wide.high), 1800, 9000), lerp(2600, 3200, eager), m.near)
  const stand = lerp(free, m.by?.most ?? free, smooth(0.9, 1, m.near))
  return Math.min(free, stand, lerp(RUSH, calm, smooth(0.9, 1, m.near)) / Math.max(passes, 1e-6), lerp(2 * calm, calm, smooth(0.6, 1, m.near)) / Math.max(turns, 1e-6))
}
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

/** Evenly, over a row of steps. */
const EVEN = 5
const even = (row: number[]) => row.map((_, i) => {
  let [sum, n] = [0, 0]
  for (let k = -EVEN; k <= EVEN; k++) if (row[i + k] !== undefined) [sum, n] = [sum + (EVEN + 1 - Math.abs(k)) * row[i + k], n + EVEN + 1 - Math.abs(k)]
  return sum / n
})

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
 *  share of that stay or way that has passed. part: on the way from the look from above down into a room, or up again. Scroll distances differ from screen to screen, see recover.ts. */
export interface Mark {
  id?: string
  stay: boolean
  e: number
  part?: 'down' | 'up'
}

/** How far the walk lets the surroundings of a scan come, by what was scrolled, and by how far off the camera is (1: as at the scan). */
export function opened(v: Stop | undefined, u: number, far: number) {
  if (!v) return 1 - smooth(1.2, 1.7, far)
  const [a, b] = v.early
  const here = (a ? smooth(v.u0 - 2100, v.u0 - 1300, u) : smooth(v.u0 - 500, v.u0 + 100, u)) * (1 - (b ? smooth(v.u1 + 1100, v.u1 + 1900, u) : smooth(v.u1 - 100, v.u1 + 500, u)))
  const early = u < (v.u0 + v.u1) / 2 ? a : b
  return here * (1 - (early ? smooth(7, 11, far) : smooth(1.2, 1.7, far)))
}

export class Way {
  readonly stops: Stop[]
  private legs: Leg[] = []
  /** Down into a room and up again, for the scans that are looked into from above. */
  private dives = new Map<Stop, [Leg | undefined, Leg | undefined]>()
  readonly end: number
  private line: Line
  /** Where the heights of a scan are counted from. Known once the land is there. */
  rise: (p: PlaceNode) => number = () => 0
  /** Reduced motion: the view holds still at a scan. */
  still = false
  private upright: boolean
  private cruise: Cruise
  readonly aspect: number

  constructor(readonly route: Route, own: { p: PlaceNode; shape: Shape; seat?: Seat }[], aspect: number) {
    this.upright = aspect < 0.8
    this.aspect = aspect
    this.cruise = CRUISE[this.upright ? 'tall' : 'wide']
    this.line = lineOf(route)
    const sorted = [...own].sort((a, b) => a.p.s - b.p.s)
    this.stops = sorted.map((q) => this.place(q, aspect))
    let u = 0
    for (let i = 0; i <= this.stops.length; i++) {
      const [a, b] = [this.stops[i - 1], this.stops[i]]
      const leg: Leg = { a, b, s0: a?.s ?? 0, s1: b?.s ?? route.length, u0: u, u1: u, short: false, ss: [], us: [], vs: [], r0: 0, r1: 0 }
      const gap = leg.s1 - leg.s0
      const apart = a && b ? Math.hypot(a.out.pose.x - b.in.pose.x, a.out.pose.z - b.in.pose.z) : 0
      // Behind the end of the path there is no path to go along.
      leg.short = !!a && !!b && (leg.s1 > route.length || gap < 3 * (a.out.pose.dist + b.in.pose.dist) || apart > 1.6 * gap)
      leg.indoors = leg.short && !!laidOf(a.p) && laidOf(a.p) === laidOf(b.p)
      if (a && b && leg.short) {
        // Each piece takes as long as what passes in the picture there. By its quickest moment alone all of it would drag on.
        const n = 80, quick = leg.indoors ? BRISK : 1
        leg.ss = Array.from({ length: n + 1 }, (_, i) => i / n)
        const row = leg.ss.map((e) => this.across(leg, e).pose)
        const cost = even(row.map((_, i) => {
          const [a, b] = [Math.max(0, i - 1), Math.min(n, i + 1)]
          return LEAP / quick + (stir(row[a], row[b]) * n) / (b - a) / HOP / quick
        }))
        this.pace(leg, cost.map((c) => 1 / c))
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
          const v = speed(this.height(leg, leg.ss[i]), this.cruise.high)
          const most = stir(own[a], own[b]) / (leg.ss[b] - leg.ss[a]) / QUICK
          return Math.log(1 / v + 0.5 * (Math.hypot(1, (most - 1 / v) * v) + (most - 1 / v) * v - 1) / v)
        })
        const vs = even(slow).map((v) => Math.exp(-v))
        // A short, sharp turn is lost in that: there it goes slower still, with the steps around it.
        const over = own.map((_, i) => {
          const [a, b] = [Math.max(0, i - 1), Math.min(own.length - 1, i + 1)]
          return Math.log(Math.max(1, (stir(own[a], own[b]) / (leg.ss[b] - leg.ss[a])) * vs[i] / HOP))
        })
        const more = even(over.map((_, i) => Math.max(...over.slice(Math.max(0, i - EVEN), i + EVEN + 1))))
        this.pace(leg, vs.map((v, i) => v * Math.exp(-more[i])))
      }
      this.legs.push(leg)
      u = leg.u1
      if (b) {
        b.d0 = u
        const down = b.over?.[0] && this.dive(b, 0)
        b.u0 = down ? down.u1 : u
        b.u1 = b.u0 + b.long
        const up = b.over?.[1] && this.dive(b, 1)
        u = b.d1 = up ? up.u1 + REST : b.u1
        if (down || up) this.dives.set(b, [down, up])
      }
    }
    this.end = u
  }

  /** From the look from above down into the room (0), or out of it and up (1). As fast as from scan to scan, only never hurried. */
  private dive(v: Stop, side: 0 | 1): Leg {
    const n = 40, quick = laidOf(v.p) ? 1.25 : 1, u0 = side ? v.u1 : v.d0 + REST
    const leg: Leg = { a: v, b: v, s0: v.s, s1: v.s, u0, u1: u0, short: true, ss: Array.from({ length: n + 1 }, (_, i) => i / n), us: [], vs: [], r0: 0, r1: 0 }
    const row = leg.ss.map((e) => this.through(v, side, e, 0, 0))
    const cost = even(row.map((_, i) => {
      const [a, b] = [Math.max(0, i - 1), Math.min(n, i + 1)]
      return LEAP / 2 + (stir(row[a], row[b]) * n) / (b - a) / HOP / quick
    }))
    this.pace(leg, cost.map((c) => 1 / c))
    const long = leg.u1 - leg.u0
    if (long < DIVE) this.pace(leg, cost.map((c) => long / DIVE / c))
    return leg
  }
  /** e: share of that way. on, off: scrolling since it began and until it is over. */
  private through(v: Stop, side: 0 | 1, e: number, on: number, off: number): Pose {
    const [a, b] = side ? [this.at(v, 1 + this.past(v, on)), this.above(v, 1, -off)] : [this.above(v, 0, REST + on), this.at(v, -this.past(v, off))]
    const [p, q] = side ? [v.out.pose, v.over![1]!] : [v.over![0]!, v.in.pose]
    return { ...mix(a, b, e), az: lerp(p.az + turn(p.az, a.az), p.az + turn(p.az, q.az) + turn(q.az, b.az), e) }
  }
  /** The look into its room from above. x: scrolling since it began; before that and after it the picture comes to rest. */
  private above(v: Stop, side: 0 | 1, x: number): Pose {
    const far = (d: number) => 400 * (1 - Math.exp(-d / 400))
    const t = x < 0 ? -far(-x) : x > REST ? REST + far(x - REST) : x
    const p = v.over![side]!
    return { ...p, az: p.az + SWAY * (t / REST - 0.5), lift: p.lift + this.rise(v.p) }
  }
  /** How fast each step of a leg passes says how long it is. */
  private pace(leg: Leg, vs: number[]) {
    let x = 0
    leg.vs = vs
    leg.us = leg.ss.map((s, i) => (x += i ? ((s - leg.ss[i - 1]) * (1 / vs[i] + 1 / vs[i - 1])) / 2 : 0))
    // It sets off from a scan and comes to one without a jolt, and to the end of the path, where the camera rises (rig.ts).
    leg.r0 = leg.a ? Math.min(EASE, 0.4 * x) : 0
    leg.r1 = Math.min(EASE, 0.4 * x)
    leg.u1 = leg.u0 + x + (leg.r0 + leg.r1) / 2
  }

  /** Metres of path, x of scrolling into a leg. On a short one the share of the way. */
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

  /** Metres of path on a short way, by the share of it that has passed, and back. Where it leaves the path for good the rest of that is walked first. */
  private met({ s0, s1 }: Leg, e: number) {
    const { length } = this.route
    if (s0 >= length || s1 <= length) return lerp(s0, s1, e)
    return e < LEFT ? lerp(s0, length, e / LEFT) : lerp(length, s1, (e - LEFT) / (1 - LEFT))
  }
  private share({ s0, s1 }: Leg, s: number) {
    const { length } = this.route
    if (s0 >= length || s1 <= length) return (s - s0) / (s1 - s0 || 1)
    return s < length ? (LEFT * (s - s0)) / (length - s0) : LEFT + ((1 - LEFT) * (s - length)) / (s1 - length)
  }

  /** The way of the camera along a scan: the one that was chosen, or a turn round the view it is seen from. */
  private along(p: PlaceNode, shape: Shape, dist: number, az: number, drift: number, tall: boolean): { track: Track; chosen: boolean; seconds?: number; metres?: number } {
    const own = wayOf(p.scene)
    if (own) {
      const mid = roundOf(p.scene)?.c ?? shape.focus
      const way = laid(own.eyes, own.looks ?? own.eyes.map(() => mid), stepBack(tall, p.scene?.setting), own.glass)
      if (way) return { track: way, chosen: true, seconds: own.seconds, metres: own.metres }
      console.warn('this path leads nowhere:', p.id)
    }
    const at = (k: number, d: number) => from(shape.focus, az + drift * k, shape.pitch, dist * d)
    return { track: track([at(-1, 1.08), at(0, 0.94), at(1, 1.08)], [shape.focus, shape.focus, shape.focus]), chosen: false }
  }
  /** Eye and point looked at as the numbers of a pose. Its x, z and lift are still those of the scan. */
  private seen({ eye, look, lens, blur, fog }: ReturnType<Track['at']>): Pose {
    const [x, y, z] = eye.map((v, k) => v - look[k])
    const dist = Math.hypot(x, y, z)
    return { x: look[0], z: look[2], lift: look[1], dist, az: Math.atan2(x, z), pitch: Math.asin(clamp(y / (dist || 1), -1, 1)), ...(lens && { lens, blur, fog }) }
  }

  /** One stop, for a place as it is or as somebody is just trying it. */
  place({ p, shape, seat }: { p: PlaceNode; shape: Shape; seat?: Seat }, aspect = this.aspect): Stop {
    const { route } = this
    const on = trail(route, p.s)
    const dist = distance(shape, aspect)
    const az = shape.az ?? this.course(p.pass)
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
    const edge = (pose: Pose): Edge => {
      // Where the walk is there, or the picture would not come to it: not where the path passed it.
      const { x, z } = this.over(Math.min(p.s, route.length), pose.dist)
      return { pose, on: [x, z], off: Math.hypot(pose.x - x, pose.z - z) }
    }
    // From where a room is looked into from above, as the way along it begins there and ends.
    const block = laidOf(p)
    const over = (block || overOf(p)) && ([0, 1].map((t) => {
      if (block && p !== block.rooms[t ? block.rooms.length - 1 : 0]) return
      const { az } = this.pose(v, t)
      const { look: [x, y, z], ...q } = block ? blockView(block, p, az, aspect, lens(aspect < 0.8, 1)) : overView(p, az, aspect, lens(aspect < 0.8, 1))
      // Counted on from there, not once more round.
      return { ...q, az: az + turn(az, q.az), x: p.x + x, z: p.z + z, lift: y }
    }) as Stop['over'])
    const best = chosen ? bestOf(track, shape.az, shape.focus) : 0.5
    const long = metres ?? (seconds ? seconds * PACE : STAY.base + STAY.long * track.long)
    // As the walk treats several things, or one that lies off the middle: seen from further away on the way in and out.
    const outside = (t: number) => { const { look } = track.at(t); return chosen && (!!track.rests || !look.some((v, k) => k !== 1 && Math.abs(v - track.at(1 - t).look[k]) > 0.02)) && Math.hypot(look[0] - shape.focus[0], look[2] - shape.focus[2]) > shape.edge }
    const early: [boolean, boolean] = [outside(0), outside(1)]
    const full = clamp(long, STAY.least / 2, metres || seconds ? 4 * STAY.most : track.rests || early[0] ? WEAVE : STAY.most)
    const all = block && !metres && !seconds ? Math.max(Math.min(full, STAY.least), INDOORS * full) : full
    return {
      p, shape, seat, early, s: p.s, u0: 0, u1: 0, d0: 0, d1: 0, over, long: all, most: metres || seconds ? Infinity : all / STAND, track, chosen, best,
      pose: chosen ? this.pose(v, track.rests ? best : 0.5) : { x, z, dist, az, pitch: shape.pitch, lift: shape.focus[1] }, full: over ? Math.max(track.far, over[0]?.dist ?? 0, over[1]?.dist ?? 0, block ? this.crest(p) + CROSS.off : 0) : track.far, in: edge(over?.[0] ?? this.pose(v, 0)), out: edge(over?.[1] ?? this.pose(v, 1)),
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
    let k = this.cruise.high ** -p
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
    const c = this.cruise
    const high = smooth(Math.log(250), Math.log(950), Math.log(dist))
    // It looks at a spot further on, once it has climbed away from a scan.
    const on = (s + high * c.ahead * dist) / GLIDE
    const [px, pz, at] = [spline(x, s / STEP), spline(z, s / STEP), s / GLIDE]
    const dx = 0.6 * high * (spline(gx, at) - px) + spline(gx, on) - spline(gx, at)
    const dz = 0.6 * high * (spline(gz, at) - pz) + spline(gz, on) - spline(gz, at)
    return {
      x: px + dx, z: pz + dz, dist,
      az: spline(this.line.heads, s / TURN) + c.side,
      pitch: lerp(0.4, c.pitch, high), lift: 1.2 * (1 - high),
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
    const half = Math.tan((lens(this.upright, 0, pose.lens) * Math.PI) / 360) * this.aspect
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
      const near = own * (1 - smooth(0, Math.log(14), f - Math.log(end.pose.dist)))
      if (!v.track.rests && !v.early[0]) return [{ v, end, d, own, aside: own * (1 - smooth(Math.log(lo), Math.log(hi), f)), near, round: near }]
      // The first and the last thing of a weaving way may lie to any side of the walk. So the picture goes there and turns from further away: what it
      // comes down to is seen all the time, and it has time to turn far.
      const far = 14 ** clamp(Math.abs(turn(this.course(v.s), end.pose.az)) / 1.2, 1, 1.8)
      return [{ v, end, d, own, aside: own * (1 - smooth(Math.log(2 * lo), Math.log(3 * hi), f)), near, round: own * (1 - smooth(0, Math.log(far), f - Math.log(end.pose.dist))) }]
    })
  }

  /** The camera at a scan. t: how much of the way along it has passed; also a little before and after it. */
  at(v: Stop, t: number): Pose {
    const q = this.pose(v, this.still ? v.best : t)
    q.lift += this.rise(v.p)
    return q
  }
  /** The camera where the walk comes to a scan (0) or leaves it (1), and `d` of scrolling away from that. */
  private rim(v: Stop, side: 0 | 1, d: number): Pose {
    if (v.over?.[side]) return this.above(v, side, side ? REST + d : -d)
    return this.at(v, side ? 1 + this.past(v, d) : -this.past(v, d))
  }
  /** Beyond its ends the way along a scan goes on as fast as it went, and dies away. */
  private past = (v: Stop, d: number) => BEYOND * (1 - Math.exp(-d / (v.long * BEYOND)))
  /** How large a scan is in the picture. */
  private close = (v: Stop, dist: number) => 1 - smooth(0, Math.log(7), Math.log(dist / v.full))

  /** The last scan stands behind the end of the path: the walk has come back to a town. */
  get back() {
    return (this.stops[this.stops.length - 1]?.s ?? 0) > this.route.length
  }
  look(u_: number): Moment {
    const u = clamp(u_, 0, this.end)
    const i = this.stops.findIndex((v) => u <= v.d1)
    const v = this.stops[i]
    const last = this.stops[this.stops.length - 1]
    // Behind the end of the path the camera rises straight from the last scan (rig.ts): the way along it dies away meanwhile.
    if (this.back && u_ > last.d1) return { pose: this.rim(last, 1, u_ - last.d1), s: last.s, t: 0, by: last, near: 1, close: 1, land: 0 }
    if (v && u >= v.d0 && (u < v.u0 || u > v.u1)) {
      // Looking into its room from above, and down into it or up again: there it is looked at already, and the picture may move faster than along it.
      const side = u < v.u0 ? 0 : 1
      const l = this.dives.get(v)![side]!
      const rests = u < l.u0 || u > l.u1
      const e = rests ? 0 : this.far(l, u - l.u0)
      const pose = rests ? this.above(v, side, side ? u - l.u1 : u - v.d0) : this.through(v, side, e, u - l.u0, l.u1 - u)
      return { pose, s: v.s, t: side, by: v, near: rests ? 1 : 1 - 0.1 * Math.sin((Math.PI * (u - l.u0)) / (l.u1 - l.u0)) ** 2, close: 1, land: 0 }
    }
    if (v && u >= v.u0) {
      const t = (u - v.u0) / (v.u1 - v.u0)
      return { pose: this.at(v, t), s: v.s, stop: v, t, by: v, near: 1, close: 1, land: 0 }
    }
    const l = this.legs[i < 0 ? this.legs.length - 1 : i]
    if (l.short) return this.across(l, this.far(l, u - l.u0), u - l.u0, l.u1 - u)
    return this.between(l, this.far(l, u - l.u0), u - l.u0, l.u1 - u)
  }

  /** The way between two scans that lie apart. `on`, `off`: how much has been scrolled since the one, and will be to the other. */
  private between(l: Leg, s: number, on = 0, off = 0): Moment {
    const pose = this.over(s, this.height(l, s))
    const ends = this.pull(l, s)
    let best: (typeof ends)[number] | undefined
    let [close, land] = [0, 1]
    for (const q of ends) {
      const [v0, at] = [q.v, q.v === l.a ? this.rim(q.v, 1, on) : this.rim(q.v, 0, off)]
      pose.x += q.aside * (at.x - q.end.on[0])
      pose.z += q.aside * (at.z - q.end.on[1])
      pose.dist = Math.exp(lerp(Math.log(pose.dist), Math.log(at.dist + SLOPE * q.d), q.near))
      // Always round the same side, also where the two directions are opposite.
      const ref = this.course(v0.s)
      pose.az = lerp(pose.az, ref + turn(ref, q.end.pose.az) + turn(q.end.pose.az, at.az), q.round)
      // Down over the roofs, not through them.
      pose.pitch = lerp(pose.pitch, at.pitch, q.near) + 0.12 * Math.sin(Math.PI * q.near) ** 2
      pose.lift = lerp(pose.lift, at.lift, q.near)
      Object.assign(pose, glass(pose, at, q.near))
      land *= 1 - q.near
      if (!best || q.near > best.near) best = q
    }
    for (const q of ends) this.frame(pose, q.end, l.a && l.b ? 1 - smooth(0.3, 0.72, q.d / (l.s1 - l.s0)) : 1)
    // The even line cuts the corners of the path, and a scan pulls the picture to itself already from afar. Together with looking ahead that could
    // leave the walker below the picture. Lower down, on the way to the scan, it is the scan that counts.
    const [px, pz] = [spline(this.line.x, s / STEP), spline(this.line.z, s / STEP)]
    const most = (this.cruise.ahead + 0.1) * pose.dist
    const back = (1 + (Math.hypot(pose.x - px, pose.z - pz) / most) ** 4) ** -0.25
    const free = smooth(Math.log(0.3), Math.log(0.95), Math.log(pose.dist / this.cruise.high))
    pose.x = px + (pose.x - px) * lerp(1, back, free)
    pose.z = pz + (pose.z - pz) * lerp(1, back, free)
    for (const q of ends) close += q.own * this.close(q.v, pose.dist)
    return { pose, s, t: 0, by: best?.near ? best.v : undefined, near: best?.near ?? 0, close: Math.min(1, close), land }
  }

  /** From one scan straight to the next. e: share of the way. `on`, `off` as above. */
  private across(l: Leg, e: number, on = 0, off = 0): Moment {
    if (l.indoors) return this.cross(l, e, on, off)
    const [v, w] = [l.a!, l.b!]
    const [a, b] = [this.rim(v, 1, on), this.rim(w, 0, off)]
    const [p, q] = [v.out.pose, w.in.pose]
    // Where one lies over the other there is nothing to climb over.
    const far = Math.hypot(p.x - q.x, p.z - q.z)
    const top = Math.max(p.dist, q.dist)
    const [from, to] = [Math.log(p.dist), Math.log(q.dist)]
    const up = Math.max(0.7 * smooth(0.1, 0.8, far / top), Math.log(Math.max(1e-3, (0.9 * far) / top)))
    const hop = arch(up, Math.abs(from - to))
    const pose = mix(a, b, e, 4 * e * (1 - e) * hop + 1e-9)
    // The higher it is, the further it goes for the same picture: it crosses over up there, and comes down where it wants to be.
    const high = (k: number) => Math.exp(lerp(from, to, k) + 4 * k * (1 - k) * hop - Math.log(top))
    const crossed = (k: number) => { let sum = 0; for (let i = 0; i <= 24; i++) sum += (i % 24 ? (i % 2 ? 4 : 2) : 1) * high((k * i) / 24); return sum * k }
    const along = crossed(e) / crossed(1)
    pose.x = lerp(a.x, b.x, along)
    pose.z = lerp(a.z, b.z, along)
    pose.lift = lerp(a.lift, b.lift, along)
    // The way round is chosen once, also where the two look in opposite directions.
    const az = p.az + turn(p.az, a.az)
    pose.az = lerp(az, p.az + turn(p.az, q.az) + turn(q.az, b.az), e)
    pose.pitch += 0.2 * Math.sin(Math.PI * e) ** 2 * smooth(0.05, 0.5, hop)
    this.frame(pose, v.out, 1 - smooth(0.3, 0.6, e))
    this.frame(pose, w.in, smooth(0.4, 0.7, e))
    // As on a long way: how far off the camera is already, in the air or beside it.
    const near = (end: Pose) => 1 - smooth(0, Math.log(14), Math.log(Math.hypot(pose.dist, pose.x - end.x, pose.z - end.z) / end.dist))
    return { pose, s: this.met(l, e), t: 0, by: e < 0.5 ? v : w, near: Math.abs(2 * e - 1) * near(e < 0.5 ? p : q), close: lerp(this.close(v, pose.dist), this.close(w, pose.dist), e), land: 0 }
  }

  /** Metres above its floor that the eye goes at when it comes out of a room of a building, or down into it: over its ceiling. */
  private crest = (p: PlaceNode) => { const r = roomOf(p)!; return Math.max(CROSS.high, (r.top - r.floor) * (p.scene?.shift?.size ?? 1) + CROSS.over) }
  /** From one room of a building to the next: up out of the one, over the walls, and down into the other. The eye rises first and only then goes aside, so
   *  that it never comes through a wall. What is looked at stays on the floor of the house, and the ways round follow each other instead of adding up. */
  private cross(l: Leg, e: number, on = 0, off = 0): Moment {
    const [v, w] = [l.a!, l.b!]
    const [a, b] = [this.rim(v, 1, on), this.rim(w, 0, off)]
    const [p, q] = [v.out.pose, w.in.pose]
    const [ends, k] = [[a, b].map((o) => ({ off: o.dist * Math.cos(o.pitch), up: o.dist * Math.sin(o.pitch) })), smooth(0.24, 0.76, e)]
    const lift = lerp(a.lift, b.lift, k)
    const floor = lerp(this.rise(v.p) + roomOf(v.p)!.floor, this.rise(w.p) + roomOf(w.p)!.floor, k)
    // The further apart they are, the higher it goes, so that one of them stays in the picture.
    const more = 0.32 * Math.max(0, Math.hypot(p.x - q.x, p.z - q.z) - 14)
    const top = floor + Math.max(this.crest(v.p), this.crest(w.p)) + more
    const high = smooth(0, 0.42, e) * (1 - smooth(0.58, 1, e))
    // Out of a low room it may back off sooner, or it would look straight down.
    const [soon, late] = [v, w].map(({ p: o }) => 0.1 + 0.1 * smooth(2.6, 5.5, roomOf(o)!.top - roomOf(o)!.floor))
    const wide = smooth(soon, 0.44, e) * (1 - smooth(0.56, 1 - late, e))
    const up = lerp(lerp(a.lift + ends[0].up, b.lift + ends[1].up, k), top, high) - lift
    const aside = lerp(lerp(ends[0].off, ends[1].off, k), Math.max(CROSS.off + more, ends[0].off, ends[1].off), wide)
    const az = p.az + turn(p.az, a.az)
    const pose: Pose = {
      x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), lift, dist: Math.hypot(aside, up), pitch: Math.atan2(up, aside),
      az: lerp(az, p.az + turn(p.az, q.az) + turn(q.az, b.az), smooth(0.18, 0.82, e)), ...glass(a, b, e),
    }
    return { pose, s: this.met(l, e), t: 0, by: e < 0.5 ? v : w, near: 1 - 0.2 * Math.sin(Math.PI * e) ** 2, close: 1, land: 0, rooms: [{ p: v.p, k: 1 - smooth(0.2, 0.5, e) }, { p: w.p, k: smooth(0.5, 0.8, e) }] }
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
    const at = (k: number) => (l.short ? this.step(l, this.met(l, clamp(e + k * h, 0, 1)), clamp(e + k * h, 0, 1)) : this.step(l, clamp(s + k * h, l.s0, l.s1)))
    const [a, b] = [at(-1), at(1)]
    return { x, z, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }
  }
  walker(u: number, { stop: v, s, t, by, near }: Moment): Walker {
    const i = this.stops.findIndex((q) => u <= q.d1)
    if (!v) {
      const l = this.legs[i < 0 ? this.legs.length - 1 : i]
      return { ...this.stride(l, s, l.short ? this.far(l, u - l.u0) : 0), turned: 0, seated: 0, drone: 0, away: by?.shape.alone ? smooth(0.2, 0.6, near) : 0 }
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
    const to = l.short ? this.share(l, s) : s
    let [lo, hi] = [0, l.u1 - l.u0]
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2
      if (this.far(l, m) < to) lo = m
      else hi = m
    }
    return l.u0 + hi
  }
  /** Where u is, for another screen, and back. */
  mark(u: number): Mark {
    const i = this.stops.findIndex((v) => u <= v.d1)
    const v = this.stops[i]
    if (v && u >= v.d0 && u < v.u0) return { id: v.p.id, stay: false, part: 'down', e: (u - v.d0) / (v.u0 - v.d0) }
    if (v && u > v.u1) return { id: v.p.id, stay: false, part: 'up', e: (u - v.u1) / (v.d1 - v.u1) }
    if (v && u >= v.u0) return { id: v.p.id, stay: true, e: (u - v.u0) / (v.u1 - v.u0) }
    const l = this.legs[i < 0 ? this.legs.length - 1 : i]
    return { id: v?.p.id, stay: false, e: (u - l.u0) / (l.u1 - l.u0 || 1) }
  }
  spot({ id, stay, e, part }: Mark) {
    const i = this.stops.findIndex((v) => v.p.id === id)
    // A scan that is no longer on the walk.
    if (id && i < 0) return 0
    if (part) {
      const v = this.stops[i]
      return part === 'down' ? lerp(v.d0, v.u0, clamp(e, 0, 1)) : lerp(v.u1, v.d1, clamp(e, 0, 1))
    }
    const q = stay ? this.stops[i] : this.legs[i < 0 ? this.legs.length - 1 : i]
    return lerp(q.u0, q.u1, clamp(e, 0, 1))
  }
}
