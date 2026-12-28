import * as THREE from 'three'
import { PHONE, REDUCED_MOTION } from '../config'
import { type PlaceNode, type Spot, type Vec3, type VisitNode, type World, apart, besides, chaptersOf, dayOf } from '../journey'
import { type Mode, get, set } from '../store'
import { type Aim, Explorer, aimOf, glide, poseOf } from './explore'
import { USUAL, angle, between as widened, open } from './film'
import { Glance } from './glance'
import { type Near, blockOf } from './block'
import { houses, overOf } from './inside'
import { over } from './over'
import { back, roomOf } from './room'
import { plays } from './hidden'
import { seatOf } from './seats'
import { PITCH, wayOf } from './setup'
import { shapeOf, sphereOf } from './shapes'
import { carried, unspun } from './shift'
import { type Footing, entered, shut, walk } from './splats'
import type { Sight } from './towns'
import { EASE, type Mark, type Moment, PACE, type Pose, REST, type Stop, Way, clamp, haste, lens, lerp, mix, most, opened, smooth, stir, turn } from './way'

export { type Pose, mix }
interface Flight {
  from: Pose
  to: () => Pose
  t: number
  dur: number
  /** Below 1 it gets going sooner. */
  lead: number
  done?: () => void
  /** Exploring begins when it is over. Until then a hand changes nothing, or it would end on the free map. */
  held?: boolean
  /** How large the scan was in the picture as it began, see `near`. */
  near: number
  /** Not far: true heights are kept, so that the camera does not follow every bump on the way. */
  level: boolean
}

/** How far the wheel can get ahead of the walk: high above the land, and at a scan. */
const AHEAD = [3000, 1300]
/** Scrolling before and behind a spot between which it is measured how much passes in the picture there. */
const FELT = 40
/** How quickly the walk follows the hand. */
const FOLLOW = 7
/** The same while the walk plays by itself. */
export const STROLL = 5
/** So near to a scan its name is shown. */
const NAMED = 0.72
/** Seconds without a push after which the next one is a new one. For whoever wants no motion: one push, one scan. */
const PAUSE = 0.25
/** Scrolling that "Walk on" does by itself. */
const AWAY = 1500
/** Scrolling after the end of the path, over which the camera rises to the whole route. */
const LIFT = 6000
/** The same where no path is left: from the last scan on. The nearer that one is looked at, the longer, so that no picture runs away from the one before:
 *  out of a room it is a longer way up than from over a town. */
const rise = (dist: number) => Math.max(7200, 1060 * Math.log(230000 / dist))
/** The closer view of the studio, outdoors: how near it starts, as a share of the distance on the walk. */
const CLOSER = 0.7
/** Scrolling between two spots at which the houses in the way are looked for. */
const CELL = 160
/** Radians that the camera tips at most for one of scrolling, to pass over a house. */
const EVEN = 0.0012
/** So many CELLs before and after where the walk is, houses are out of the way of the camera already: it takes them a third of a second to go, and a
 *  hand that scrolls wildly gets no further in that. */
const CLEAR = 16
/** From further off than this it flies over all of them. */
const OVER = 400
const MIN = 14
const MAX = 420000
/** Scrolling before the last scan on the path at which the town behind it begins to load: a wild hand is over there in five seconds. */
const SOON = 3000
/** Seconds a flight takes. */
export const airtime = (a: Pose, b: Pose) =>
  REDUCED_MOTION ? 0.001 : clamp(1.4 + 0.4 * Math.abs(Math.log(a.dist / b.dist)) + 0.65 * Math.log1p(Math.hypot(a.x - b.x, a.z - b.z) / Math.max(a.dist, b.dist)), 1.4, 4.6)
export const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

/** Metres of path over which the light turns from the walk's time to that of a scan, and back. */
const DUSK = 1500
const DAY = 864e5
/** Keeps a direction within `half` either side of `mid`. */
const hold = (az: number, limit?: [number, number]) => (limit && limit[1] < Math.PI ? limit[0] + clamp(turn(limit[0], az), -limit[1], limit[1]) : az)
/** From one time of day to another the short way round the clock; the date does not matter. */
const between = (a: number, b: number, k: number) => a + (b - a - Math.round((b - a) / DAY) * DAY) * k

/** The camera. On the walk it follows way.ts and nothing else; somebody who explores a scan moves it by hand (explore). */
export class Rig {
  pose: Pose
  goal: Pose
  way: Way
  /** Where the walk is now. */
  now!: Moment
  /** Position on the route in metres. Follows from u. */
  s = 0
  /** Position on the walk, in metres of scrolling, see way.ts. */
  u = 0
  uGoal = 0
  /** Seconds this has been running. */
  private clock = 0
  private pushed = -1e9
  /** How fast u goes. */
  private rush = 0
  /** 1 once somebody has kept pushing further than the walk follows for a while: it lets them through a little quicker. */
  private eager = 0
  /** The last direction somebody pushed the walk in, for whoever wants no motion. */
  private dir = 0
  /** This push has led back to the path, and does nothing more. */
  private idle = false
  /** How much of a scan has formed, and the ground it stands on. */
  formed: (p: PlaceNode) => number = () => 0
  base: (p: PlaceNode) => number = () => 0
  private ground: (x: number, z: number) => number = () => 0
  /** Height of a house at a point, for passing over it. */
  roof: (x: number, z: number) => number = () => -1e4
  /** Houses that hide the scan step aside: told where the eye is, what it looks at, how much that matters, and where it is about to be. */
  part: (eye?: THREE.Vector3Like, at?: THREE.Vector3Like, wide?: number, way?: Sight[]) => void = () => {}
  /** Height of the land, and how much steeper the walk has to look down, for every CELL of scrolling. */
  private cells = new Map<number, [number, number]>()
  private sight = new Map<number, Sight | false>()
  private turnOf = 0
  /** What is left of a change that nobody made by scrolling: land or houses that came late, another screen, other settings. It
   *  dies away, and then the picture is again exactly the one of this spot of the walk. */
  private left?: { x: number; z: number; dist: number; az: number; pitch: number; lift: number; near: number; lens: number; blur: number; fog: number }
  speed = 0
  /** Which way the walk goes: 1 on, -1 back. turned: how far it was when that was last looked at, so that a little to and fro changes nothing. */
  private heading: 1 | -1 = 1
  private turned = 0
  /** How near the camera is to the scan it is at: 1 when it has come down to it, or closer. */
  near = 0
  /** 0 on the walk, 1 while somebody explores and may come lower. */
  private low = 0
  /** A short look around, on top of the walk's camera. */
  readonly glance = new Glance(REDUCED_MOTION)
  /** The hand of whoever explores, and the height its scan stood on. */
  private hand?: Explorer
  private stood = 0
  /** How far below the ground of the map lay what was looked at as exploring began. */
  private sunk = 0
  private wrote?: Pose
  /** The lens exploring began with: it stays, or the scan would change its size under the hand. Blur and fog go: they look at anything. */
  private kept?: { lens?: number; blur: number; fog: number }
  /** What the picture is sharp at, for film.ts and the shaders: metres from the eye, and before and behind that; how soft it gets beyond,
   *  how much of a film view it is at all, 0 to 1, and how much fog that brings. The studio writes its own here. */
  focus = { dist: 1, half: 1, blur: 0, film: 0, fog: 0 }
  /** 1 on the walk, where the horizon is in the picture. */
  private tilt = 0
  /** What is left of a change of `near` where the camera did not fly. */
  private gap = 0
  private was?: Mode
  /** 1 while an indoor scan is looked at closely. Only then nothing of the land is drawn. */
  room = 0
  /** How far the surroundings of the phone scan the walk is at have come, 0 to 1, see wide.ts. Only its subject comes along the way:
   *  the rest opens once the camera is down, or it would pass through their torn backs. */
  open = 0
  /** The scan that is opened before one is there, or after. */
  opens?: string
  private flight?: Flight
  private back?: { mode: Mode; pose: Pose }
  private aspect = 1
  /** Seconds spent waiting for a scan, or looking at one that does not move. */
  private held = 0
  /** The first frame has been drawn. */
  running = false
  foot: (p: PlaceNode) => Footing = () => { throw new Error('not ready') }
  /** Share by which the subject makes room for the words on the left of wide screens. The studio has none there. */
  margin = 1
  /** For the studio only: the picture it wants to see, instead of the one of the walk. */
  led?: () => Pose

  constructor(private world: World) {
    this.way = this.plan()
    walk.route = world.route
    walk.through = (p) => {
      const v = this.stopOf(p)
      return v ? clamp((this.u - v.u0) / v.long, 0, 1) : this.s > p.s ? 1 : 0
    }
    this.now = this.way.look(0)
    this.pose = this.overview()
    this.goal = { ...this.pose }
  }

  private plan() {
    const way = new Way(this.world.route, this.world.stops.filter((p) => p.splat).map(this.own), this.aspect)
    way.still = REDUCED_MOTION
    way.rise = (p) => this.base(p)
    this.cells.clear()
    this.sight.clear()
    return way
  }
  // Where Dan is to be found in the scan itself, the figure does not sit down in their place.
  private own = (p: PlaceNode) => ({ p, shape: shapeOf(p, p.splat && this.world.info[p.splat.url], this.aspect < 0.8), seat: plays(p) ? undefined : seatOf(p) })
  /** What a place is on the walk has changed, or the shape of the screen: lay the walk out again and stay where you are. */
  replan() {
    const old = this.way
    this.way = this.plan()
    const same = (u: number) => {
      if (u > old.end) return this.way.end + u - old.end
      const mark = old.mark(u)
      // A scan that has left the walk: stay on that piece of the path.
      const { s } = old.look(u)
      const to = mark.id && !this.stops.some((v) => v.p.id === mark.id) ? this.way.of(s) : this.way.spot(mark)
      // The same share of a piece is not quite the same metre: whoever stands where a day begins must not end up in the day before.
      const day = this.world.route.at(s).stage
      return this.dayAt(to) < day ? this.dawn(day) : to
    }
    // Its limits may be others now.
    this.hand = undefined
    this.u = same(this.u)
    this.uGoal = same(this.uGoal)
    this.now = this.picture(this.u)
  }
  get stops() {
    return this.way.stops
  }
  stopOf = (p?: PlaceNode) => (p ? this.stops.find((v) => v.p.id === p.id) : undefined)
  /** A stop of the walk: also with settings that are only being tried, or on another shape of screen. */
  stopFor(p: PlaceNode): Stop {
    const v = this.stopOf(p)
    return v?.p === p && Math.abs(this.way.aspect - this.aspect) < 0.02 ? v : this.way.place(this.own(p), this.aspect)
  }
  /** Where the walk comes down to a scan. */
  berth(p: PlaceNode): Pose {
    const v = this.stopFor(p)
    const pose = v.best === 0.5 ? v.pose : this.way.at(v, v.best)
    return { ...pose, lift: (v.best === 0.5 ? pose.lift + this.base(p) : pose.lift) - this.ground(pose.x, pose.z) }
  }
  /** From how far the walk looks at it. Nothing, if it does not come by. */
  private beside = (p: PlaceNode) => (this.stopOf(p) ? this.stopFor(p).full : undefined)
  /** Where in a stay you stand when you come by a link or a click. */
  private mid = (v: Stop) => lerp(v.u0, v.u1, v.best)

  /** When it was scanned. If the walk came past on another day, only the hour is kept. */
  private hour(p: PlaceNode) {
    const when = p.lit ?? p.when
    return when - Math.round((when - this.world.route.at(p.s).time) / DAY) * DAY
  }
  /** The scan the walk stands at. */
  get visiting() {
    return this.now.stop
  }
  /** The scan that the day goes by: the one the walk stands at, and one in a town where paths meet for as long as its name is shown. */
  private get named() {
    const { stop, by } = this.now
    return stop ?? (by?.p.visit && by.p.id === get().active ? by : undefined)
  }
  /** The town where paths meet that the walk is in now: at a scan there, and from the top of the way back to it on. */
  get town() {
    return this.within({ ...this.now, stop: this.named })
  }
  /** In such a town, after the path of the day has come to its end and before the next one begins: nobody walks there, so there is no clock and no pace. */
  get rests() {
    const { route, visits } = this.world
    return visits.some((v) => !v.back && this.s >= v.places[0]?.s && !(this.s >= route.stageStart(v.stage + 1)))
  }
  private within = ({ stop, by, s }: Moment) => (stop ?? (s > this.world.route.length ? by : undefined))?.p.visit
  /** The day the walk is in. Of two days that meet at a scan it is the one the scan belongs to. */
  get stage() {
    return this.named ? dayOf(this.world, this.named.p) : this.dated(this.s)
  }
  /** Metres of path to the nearest scan. */
  get clearance() {
    return Math.min(...this.stops.map((v) => Math.abs(v.s - this.s)))
  }
  /** The moment whose light falls on the walk. A scan keeps its own hour throughout; on the way to it and
   *  from it the light turns gradually, and between two that are close it goes straight from one to the other. */
  get moment() {
    const { s, stop } = this.now
    if (stop) return this.hour(stop.p)
    const i = this.stops.findIndex((q) => q.u0 > this.u)
    const next = this.stops[i]
    const last = this.stops[(i < 0 ? this.stops.length : i) - 1]
    const [a, b] = [last ? s - last.s : 1e9, next ? next.s - s : 1e9]
    const here = this.world.route.at(s).time
    // Back to a town there is no path: it turns over the whole way.
    const t = last && next && next.s > this.world.route.length ? between(this.hour(last.p), this.hour(next.p), smooth(last.d1, next.d0, this.u))
      : last && next && a + b < 2 * DUSK ? between(this.hour(last.p), this.hour(next.p), smooth(0, a + b || 1, a))
      : a < b ? between(this.hour(last.p), here, smooth(0, DUSK, a)) : next ? between(this.hour(next.p), here, smooth(0, DUSK, b)) : here
    return between(here, t, 1)
  }

  get flying() {
    return !!this.flight
  }
  /** Seconds until a flight to a spot of the walk is over. */
  get landingIn() {
    const f = this.flight
    return f && get().mode === 'path' && get().ready ? (1 - f.t) * f.dur : undefined
  }
  /** On the way to somewhere, by hand or by itself. */
  get moving() {
    return get().playing || Math.abs(this.uGoal - this.u) > 4 || Math.abs(this.rush) > 20
  }

  // ---- poses
  overview(): Pose {
    const { x, z } = this.world.route
    const mid = (a: number[]) => (Math.min(...a) + Math.max(...a)) / 2
    const tall = this.aspect < 0.8
    // Seen from over the Atlantic on wide screens, from the south on tall ones.
    return tall
      ? { x: mid(x) + 4000, z: mid(z) - 2000, dist: 415000, az: -0.12, pitch: 0.98, lift: 0 }
      : { x: mid(x) + 12000, z: mid(z) + 5000, dist: clamp(208000 * (1.75 / this.aspect), 185000, 330000), az: -1.18, pitch: 0.56, lift: 0 }
  }

  /** The path ends a little sooner: the last scrolling lifts the camera to the whole route. */
  get end() {
    return this.way.back ? this.brink + rise(this.stops[this.stops.length - 1].out.pose.dist) : this.way.end + LIFT
  }
  /** The walk: along the path, down to each scan and up again. */
  along = (u: number): Pose => this.picture(u).pose
  /** The picture of a spot of the walk: always the same one, however it was reached. */
  picture(u: number): Moment {
    const m = this.way.look(u)
    const { pose } = m
    pose.lift += (m.land && m.land * this.curve(u, (k) => this.cell(k)[0])) - this.ground(pose.x, pose.z)
    pose.pitch += this.steep(Math.min(u, this.way.end))
    return this.rise(m, u)
  }
  /** Behind the last scan, still on the path, the camera begins to rise. */
  private get brink() {
    const last = this.stops[this.stops.length - 1]?.d1 ?? 0
    return this.way.back ? last : Math.max(last, this.way.end - EASE)
  }
  private rise(m: Moment, u: number): Moment {
    const from = this.brink
    if (u <= from) return m
    const up = smooth(from, this.end, u)
    const high = (p: Pose) => ({ ...p, lift: this.ground(p.x, p.z) + p.lift })
    const pose = mix(high(m.pose), high(this.overview()), up)
    pose.lift -= this.ground(pose.x, pose.z)
    const less = 1 - smooth(0, 0.1, up)
    return { ...m, pose, up, near: m.near * less, close: m.close * less }
  }
  /** What the walk has to know of the land here: how high it lies, and how much steeper the camera looks down because of it and
   *  of the houses. The nearer the scan, the less because of houses: there the few in between step aside. */
  private survey(k: number): [number, number] {
    const { pose, near, land, by } = this.way.look(clamp(k * CELL, 0, this.end))
    // From high up it follows the land as a whole, not each hump of it.
    const r = 0.15 * pose.dist * land
    const high = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].reduce((n, [x, z]) => n + this.ground(pose.x + x, pose.z + z) / 5, 0)
    pose.lift += land * high - high
    const eye = pose.dist * Math.cos(pose.pitch)
    const floor = this.ground(pose.x + Math.sin(pose.az) * eye, pose.z + Math.cos(pose.az) * eye) + (by?.chosen ? 1.3 - 0.3 * near : 1.3) * this.least(pose.dist, by?.chosen ? near : 0)
    const up = Math.asin(clamp((floor - high - pose.lift) / pose.dist, -1, 0.95)) - pose.pitch
    return [high, Math.max(0, up, near > 0.95 ? 0 : over(pose, this.ground, this.roof) * (1 - smooth(0.35, 0.95, near)))]
  }
  /** Metres that the eye stays above the ground: on the walk as high as the eyes of a man, unless something small is looked at.
   *  Whoever explores (free: 1), and a path that was chosen, may go lower. */
  private least(dist: number, free: number) {
    const low = Math.max(0.2, dist * 0.035)
    return lerp(Math.max(low, Math.min(1.9, 0.26 * dist)), low, free)
  }
  /** Where the eye is on the walk around here, wherever houses could be in its way, the nearest first. */
  private *sights(): Generator<Sight> {
    const k0 = Math.round(this.u / CELL)
    for (let j = 0; j <= 2 * CLEAR; j++) {
      const k = k0 + (j % 2 ? 1 : -1) * Math.ceil(j / 2)
      if (k * CELL < 0 || k * CELL > this.end) continue
      let v = this.sight.get(k)
      if (v === undefined) {
        const { pose: p, by } = this.picture(k * CELL)
        const [y, c] = [this.ground(p.x, p.z) + p.lift, Math.cos(p.pitch) * p.dist]
        // At a building that is drawn as a house of its own nothing else is in the way, and what is goes with its roof: see hall.ts.
        this.sight.set(k, (v = p.dist < OVER && !(by && blockOf(by.p)) && { eye: { x: p.x + Math.sin(p.az) * c, y: y + Math.sin(p.pitch) * p.dist, z: p.z + Math.cos(p.az) * c }, at: { x: p.x, y, z: p.z } }))
      }
      if (v) yield v
    }
  }
  private cell(k: number) {
    let v = this.cells.get(k)
    if (!v) this.cells.set(k, (v = this.survey(k)))
    return v
  }
  /** A curve without corners through what is known for every CELL. */
  private curve(u: number, at: (k: number) => number) {
    const x = u / CELL
    const i = Math.floor(x)
    const t = x - i
    const [t2, t3] = [t * t, t * t * t]
    return (at(i - 1) * (1 - t) ** 3 + at(i) * (3 * t3 - 6 * t2 + 4) + at(i + 1) * (-3 * t3 + 3 * t2 + 3 * t + 1) + at(i + 2) * t3) / 6
  }
  /** Looks ahead and back, so that it begins before a house is reached, and not faster than one can follow. */
  private steep(u: number) {
    const at = (k: number) => {
      let v = 0
      for (let j = -8; j <= 8; j++) v = Math.max(v, this.cell(k + j)[1] - Math.max(0, Math.abs(j) - 2) * EVEN * CELL)
      return v
    }
    return this.curve(u, at)
  }

  /** Where to stand close to a scan on this screen. */
  view = (p: PlaceNode) => carried(this.aspect < 0.8 ? { ...p.view, ...p.view?.portrait } : p.view, p.scene?.shift)

  /** The closer view of a scan, as the studio sets it. The land stays around it. `az` is the way the walk faces. */
  private at(p: PlaceNode, az: number): Pose {
    const f = this.foot(p)
    const tall = this.aspect < 0.8
    const view = this.view(p)
    const [x, y, z] = view?.focus ?? [0, f.eye, 0]
    // A scene filmed all the way round is seen in walking direction; others keep their best side.
    const round = f.metric && p.display !== 'window' && !view?.fixed
    return {
      x: p.x + x, z: p.z + z,
      // Upright screens show a narrow strip: step back a little, and look wider (see update).
      dist: this.outside(p, tall ? (view?.distance ?? f.entry) * 1.12 : f.entry, view?.fixed ? 0 : CLOSER),
      az: hold(round ? az : (view?.azimuth ?? f.az ?? az), p.scene?.limits?.yaw),
      // From a little above, so that the land goes on behind it. A view chosen by hand stays as it is.
      pitch: view?.fixed ? view.pitch ?? 0.2 : Math.max(view?.pitch ?? 0.2, 0.14),
      lift: y + (view?.focus ? this.base(p) - this.ground(p.x + x, p.z + z) : 0),
    }
  }

  /** Not so near that the land around is lost (indoors there is none), and never further off than the walk itself, unless somebody chose
   *  that. It counts from the middle of the way along the scan, where the camera is nearest: from the ends of a way that goes round it,
   *  twice as far off, "closer" would lead away. */
  private outside(p: PlaceNode, dist: number, share: number) {
    const walk = this.stopOf(p) && this.stopFor(p).pose.dist
    if (walk && !this.view(p)?.fixed) dist = Math.min(dist, walk)
    return p.scene?.setting === 'indoor' ? dist : Math.max(dist, share * (walk ?? 0))
  }
  /** From how far a scan is looked at on the walk. */
  full = (p: PlaceNode) => this.beside(p) ?? this.foot(p).entry * 2
  /** The furthest that the way along it leads from what it looks at: where one looks into its room from above, that is much nearer than full(). */
  far = (p: PlaceNode) => (this.stopOf(p) ? this.stopFor(p).track.far : this.full(p))
  /** Distance at which a scan is first seen when somebody goes close to it on this screen. */
  arrival = (p: PlaceNode) => this.at(p, 0).dist
  /** How near, how far and at which angles somebody can explore it. The one place where this is decided: the studio asks here too. */
  bounds(p: PlaceNode): { near: number; far: number; yaw?: [number, number]; pitch: [number, number] } {
    const { yaw, pitch, distance } = p.scene?.limits ?? {}
    const { r } = this.sphere(p)
    const near = distance?.[0] ?? Math.max(0.25, 0.12 * r)
    // A window is only worth seeing from the side that was filmed.
    const side = yaw ?? (p.display === 'window' && p.view?.azimuth !== undefined ? [p.view.azimuth, 1] as [number, number] : undefined)
    const q = {
      near, far: Math.max(distance?.[1] ?? Math.max(2.6 * r, 1.6 * (this.stopOf(p) ? this.far(p) : 0)), near * 1.5),
      yaw: side && ([...side] as [number, number]), pitch: [...(pitch ?? PITCH)] as [number, number],
    }
    // Whatever the walk shows of it can be explored as well.
    const v = this.stopOf(p)
    if (v?.chosen) for (let i = 0; i <= 24; i++) {
      const { eye, look } = v.track.at(i / 24)
      const [x, y, z] = eye.map((e, k) => e - look[k])
      const dist = Math.hypot(x, y, z)
      const up = Math.asin(y / dist)
      q.near = Math.min(q.near, dist)
      q.far = Math.max(q.far, dist)
      q.pitch = [Math.min(q.pitch[0], up), Math.max(q.pitch[1], up)]
      if (q.yaw) q.yaw[1] = Math.min(Math.PI, Math.max(q.yaw[1], Math.abs(turn(q.yaw[0], Math.atan2(x, z)))))
    }
    return q
  }
  /** What is shown of a scan and what exploring stays around, metres from the place. */
  sphere = (p: PlaceNode) => sphereOf(p, p.splat && this.world.info[p.splat.url])

  // ---- actions
  private fly(to: () => Pose, done?: () => void, lead = 1, quick = false) {
    const a = this.pose
    const b = to()
    // Back from exploring it is only a few steps.
    const dur = quick && !REDUCED_MOTION ? Math.min(airtime(a, b), 1.5) : airtime(a, b)
    this.hand = this.left = undefined
    this.gap = 0
    this.flight = { from: { ...a }, to, t: 0, dur: dur * (0.3 + 0.7 * lead), lead, done, near: this.near, level: Math.hypot(a.x - b.x, a.z - b.z) < 2 * Math.max(a.dist, b.dist) }
  }
  begin() {
    if (!get().ready) return set({ waiting: 'walk' })
    if (this.over) this.renew()
    set({ mode: 'path' })
    this.fly(() => this.along(this.u), undefined, PHONE ? 0.7 : 1)
  }
  /** At the end, in the air. Whoever has been there starts at the beginning. */
  private get over() {
    return (this.now.up ?? 0) > 0.5
  }
  private renew() {
    this.u = this.uGoal = this.way.of(0)
    this.now = this.picture(this.u)
    this.s = this.now.s
  }
  /** From the last scan up to the whole route, as the last scrolling does. */
  finish() {
    this.go(this.end)
  }
  /** Everything for the first stretch is there. Whoever pressed start before that sets off now. */
  steady() {
    const { waiting } = get()
    set({ ready: true, progress: 1, waiting: undefined })
    // The still picture fades first, or the route would be seen twice.
    if (waiting) setTimeout(() => get().mode === 'overview' && (waiting === 'walk' ? this.begin() : this.togglePlay()), 350)
  }
  /** Goes on where the walk was when the page had to start afresh. Not if the address has since become another. */
  resume(mark: Mark, at?: Spot) {
    const u = this.way.spot(mark)
    const m = this.way.look(u)
    const { s, stop: v } = m
    const { route } = this.world
    const here = this.within(m)
    // Back in a town is another place than the end of the path, however near.
    if (at && (at.place ? v?.p !== at.place && (Math.abs(at.place.s - s) > 3000 || !!at.place.visit?.back !== !!here?.back) : here?.back || route.at(at.s!).stage !== route.at(s).stage)) return false
    this.u = this.uGoal = clamp(u, 0, this.end)
    this.put()
    set({ mode: 'path' })
    return true
  }
  /** Where the walk is, for whoever has to start afresh. */
  get mark() {
    return this.way.mark(this.u)
  }
  /** Where the camera will come down, or would if the walk began now: so that the land there is ready by then. */
  landing(): Pose | undefined {
    return get().mode === 'overview' ? this.along(this.over ? this.way.of(0) : this.u) : this.flight?.to()
  }
  /** Everywhere that the camera comes down before the land there could be ready on its own: where a flight lands; on the way over the land back to
   *  a town, and a little before it, at its two ends, both of them, so that it is the same picture whichever way it goes; and below the rise at the end. */
  coming(): Pose[] {
    const to = this.landing()
    if (to) return [to]
    if (!get().ready || get().mode !== 'path') return []
    if (this.now.up) return [this.way.look(this.brink).pose]
    const i = this.stops.findIndex((v) => v.s > this.world.route.length)
    const [a, b] = [this.stops[i - 1], this.stops[i]]
    return a && this.u >= a.u0 - SOON && this.u <= this.mid(b) ? [a.out.pose, b.in.pose] : []
  }
  /** Stands at u at once. */
  private put() {
    this.now = this.picture(this.u)
    this.s = this.now.s
    this.pose = { ...this.now.pose }
    this.goal = { ...this.pose }
    this.near = this.now.close
    this.rush = this.gap = 0
    this.tilt = 1
    this.left = undefined
  }
  toOverview() {
    set({ mode: 'overview', playing: false, active: undefined })
    this.fly(() => this.overview())
  }
  /** Opens the walk at one spot. A scan is seen from a little way before it, and then the camera comes down beside it. */
  arrive({ place, s, day, visit, house }: Spot) {
    const v = this.stopOf(place)
    this.u = this.uGoal = v ? Math.max(0, v.over?.[0] ? v.d0 : v.u0 - 1400) : day !== undefined ? this.dawn(day) : this.way.of(place?.s ?? s ?? 0)
    this.put()
    if (visit) this.toVisit(visit)
    else if (v && house) this.toHouse(v.p)
    else if (v) this.visit(v.p)
    else if (place) this.look(place)
    else set({ mode: 'path' })
  }
  jump(s: number) {
    this.go(this.way.of(clamp(s, 0, this.last)))
  }
  /** The last metre of the walk: the end of the path, or the last scan behind it. */
  private get last() {
    return Math.max(this.world.route.length, this.stops[this.stops.length - 1]?.s ?? 0)
  }
  /** Goes to the start of a day, and has it announced. */
  toDay(i: number) {
    const { stages } = this.world.route
    if (!stages[i]) return
    const u = this.dawn(i)
    if (Math.abs(u - this.uGoal) > 1 || get().mode !== 'path') this.go(u)
    if (this.told !== i) this.begun = { stage: i, brief: this.way.look(u).near > 0.3 }
    this.told = i
  }
  /** Where a day begins. One metre in, or rounding could end in the day before; where that day ends at a scan, this one begins behind it, and behind its
   *  name if that tells of another date. */
  private dawn(i: number) {
    const { route } = this.world
    let u = this.way.of(route.stageStart(i) + 1)
    // What was visited in the evening before, or on a day of rest, belongs to the day before.
    for (const v of this.stops) if (v.p.visit && v.p.visit.stage < i && v.d1 > u) u = v.d1 + 50
    const shown = ({ near, by }: Moment) => near > NAMED && !!by?.p.visit && by.p.visit.stage < i
    while (u < this.end && (this.dayAt(u) < i || shown(this.way.look(u)))) u += 50
    return u
  }
  private dayAt = (u: number) => this.dated(this.way.look(u).s)
  /** The day at a metre. Between two days it is the one before, but behind what was visited on another date it does not go back to that. */
  private dated(s: number) {
    const { route, visits } = this.world
    const i = route.at(s).stage
    return visits.some((v) => v.stage === i && !v.back && i + 1 < route.stages.length && s > v.places[v.places.length - 1].s + 1e-6) ? i + 1 : i
  }
  /** Goes to the first scan of a visit that is a chapter of its own, and has it announced. */
  toVisit(visit: VisitNode) {
    const v = this.stopOf(visit.places[0])
    if (!v) return
    if (Math.abs(this.mid(v) - this.uGoal) > 1 || get().mode !== 'path') this.visit(v.p)
    const i = this.world.route.stages.length + chaptersOf(this.world).indexOf(visit)
    if (this.told !== i) this.begun = { stage: visit.stage, brief: true, visit }
    this.told = i
  }
  /** To a day, or, counted on behind the last one, to a chapter after it. */
  toChapter(i: number) {
    const v = chaptersOf(this.world)[i - this.world.route.stages.length]
    if (v) this.toVisit(v)
    else this.toDay(i)
  }
  /** What lies before and behind the day the walk is in, as the day line names it. */
  get around() {
    const { active } = get()
    const open = active ? this.world.byId.get(active) : undefined
    return besides(this.world, this.stage, this.town, !!open && open.visit === this.town && apart(this.world, open))
  }
  /** The day before or after this one. */
  day(d: 1 | -1) {
    // Pressed twice, it goes on from the day it is on the way to.
    const i = this.flight && this.told !== undefined ? this.told + d : d > 0 ? this.around.on : this.around.back
    if (i !== undefined) this.toChapter(i)
  }
  /** The day somebody just asked for: Scene.tsx shows its title. */
  begun?: { stage: number; brief: boolean; visit?: VisitNode }
  private told?: number
  /** Fly to a point of the walk. */
  private go(u: number) {
    this.told = undefined
    const quick = get().mode === 'place' && Math.abs(u - this.u) < 1
    this.u = this.uGoal = u
    this.rush = 0
    this.now = this.picture(u)
    this.s = this.now.s
    set({ mode: 'path', playing: false, stagesOpen: false })
    this.fly(() => this.along(this.u), undefined, 1, quick)
  }
  /** To the look into all of a building from above, or to its first room where there is none. */
  toHouse(first: PlaceNode) {
    const v = this.stopOf(first)
    if (v?.over?.[0] && blockOf(first)) this.go(v.d0 + REST / 2)
    else this.visit(first)
  }
  /** Go to a scan as a stop on the walk: beside it, with the land around. Scrolling on leads away on the other side. */
  visit(p: PlaceNode) {
    const v = this.stopOf(p)
    if (v) this.go(this.mid(v))
  }
  /** The next scan in the direction of travel, so it can be fetched before you get there. */
  ahead() {
    if (get().mode !== 'path' && get().mode !== 'overview') return
    const back = this.uGoal < this.u - 50
    const v = back ? [...this.stops].reverse().find((q) => q.d0 < this.u) : this.stops.find((q) => q.d1 > this.u)
    return v && Math.abs(v.s - this.s) < 9000 ? v.p.id : undefined
  }
  /** The other rooms of the building one is in, those next to this one: first the one that comes next the way the walk goes. */
  rooms() {
    const p = get().mode === 'path' ? this.now.by?.p : undefined
    if (!p?.of?.spot) return []
    // Between two rooms both of them are needed, whichever way one goes, and only then the one that follows: a phone has space for two.
    const pair = this.now.rooms?.map((q) => q.p)
    if (pair) return [...pair.filter((q) => q !== p), p.of.rooms[(this.heading > 0 ? Math.max : Math.min)(...pair.map((q) => q.nth!)) + this.heading]].flatMap((q) => q?.id ?? [])
    return [p.nth! + this.heading, p.nth! - this.heading].flatMap((i) => p.of!.rooms[i]?.id ?? [])
  }
  /** The room of a building that the walk is at, or the two it goes between: only of those one sees the scan. */
  between = (): Near[] => this.now.rooms ?? (this.now.by ? [{ p: this.now.by.p, k: 1 }] : [])
  /** The still pictures of the walk for whoever wants no motion: every scan from its best side, and before that its room from above; a building with several rooms once more
   *  after the last of them. Gives the next one. */
  private still(dir: 1 | -1) {
    const at = this.way.look(this.uGoal).stop
    const all = this.stops.flatMap((v) => [...(v.over?.[0] ? [v.d0 + REST / 2] : []), ...(v === at ? [] : [this.mid(v)]), ...(v.over?.[1] && blockOf(v.p) ? [v.d1 - REST / 2] : [])])
    return dir > 0 ? all.find((u) => u > this.uGoal + 60) : all.reverse().find((u) => u < this.uGoal - 60)
  }
  /** The scan before or after where you are. */
  neighbour(dir: 1 | -1) {
    const past = (v: Stop) => this.mid(v) - this.uGoal
    const at = get().mode === 'overview' ? undefined : this.way.look(this.uGoal).stop
    return dir > 0 ? this.stops.find((v) => v !== at && past(v) > 60)?.p : [...this.stops].reverse().find((v) => v !== at && past(v) < -60)?.p
  }
  scrub(s: number) {
    const u = this.way.of(clamp(s, 0, this.last))
    // A long way is flown, over the land in between.
    if (get().mode === 'path' && Math.abs(u - this.uGoal) < AHEAD[0] && !this.flight) return this.move(u)
    if (get().mode === 'path' && this.flight) return void (this.u = this.uGoal = u, this.rush = 0)
    this.go(u)
  }
  private move(u: number) {
    const { mode } = get()
    this.uGoal = clamp(u, 0, this.end)
    if (mode === 'path') return
    set({ mode: 'path' })
    this.u = this.uGoal
    this.fly(() => this.along(this.u))
  }
  /** Scrolling: everything pushed is walked, and what lies on the way is passed at a pace at which it can be seen. */
  walk(d: number) {
    if (!d) return
    const dir = Math.sign(d)
    const fresh = this.clock - this.pushed > PAUSE || dir !== this.dir
    this.pushed = this.clock
    this.dir = dir
    this.glance.end(true)
    // Off the path the first push only leads back to it: what is left of that push would carry one past the spot unseen.
    if (get().mode !== 'path') {
      if (get().ready) this.toPath()
      this.idle = true
      return
    }
    if (fresh || !this.flight) this.idle = false
    if (this.idle) return
    if (REDUCED_MOTION) {
      // No gliding: one push, one scan.
      const u = fresh ? this.still(dir as 1 | -1) : undefined
      if (u !== undefined) return this.go(u)
      return fresh && dir > 0 && this.u < this.end ? this.finish() : undefined
    }
    const ahead = lerp(AHEAD[0], AHEAD[1], this.now.near)
    // Turning round counts at once.
    const from = (this.uGoal - this.u) * dir < 0 ? this.u : this.uGoal
    this.move(clamp(from + d, this.u - ahead, this.u + ahead))
  }
  /** A finger comes down (true) or goes up: every touch is a push of its own. */
  grip(down: boolean) {
    if (down) this.pushed = -1e9
    this.hand?.grip(down)
  }
  togglePlay() {
    if (!get().ready) return set({ waiting: 'play' })
    const { playing, mode } = get()
    if (!playing && mode !== 'path') this.begin()
    if (this.u > this.end - 10) this.jump(0)
    this.held = 0
    set({ playing: !playing })
  }
  /** When somebody last stopped the walk by itself. */
  stopped = -1e9
  /** The visitor takes over: stop here, not a few hundred metres on. */
  stop() {
    if (!get().playing) return
    this.stopped = performance.now()
    this.uGoal = lerp(this.u, this.uGoal, 0.25)
    set({ playing: false })
  }
  /** One frame of walking by itself. */
  private stroll(dt: number) {
    const { stop: v, t } = this.way.look(this.uGoal)
    // Wait for a scan that is still loading, but not for ever.
    const wait = !!v && t > 0.1 && t < 0.5 && this.formed(v.p) < 0.9 && !get().failed[v.p.id] && this.held < 25
    if (REDUCED_MOTION) {
      // No gliding: stand still at each scan for a while, then on to the next.
      this.held += dt
      if (wait || this.held < (v ? 10 : 2)) return
      const next = this.still(1)
      if (next !== undefined) this.go(next)
      else this.finish()
      this.held = 0
      return set({ playing: next !== undefined })
    }
    this.held = wait ? this.held + dt : v && t > 0.1 && t < 0.5 ? this.held : 0
    this.uGoal = Math.min(this.end, this.uGoal + (wait ? 0 : this.pace(this.uGoal, this.now.near)) * dt)
    if (this.uGoal >= this.end) set({ playing: false })
  }
  /** How fast the walk goes by itself here, in scrolling a second: five to twenty-two seconds along a scan; the way down to it and up
   *  again take about four each. */
  pace(_: number, near: number) {
    return lerp(850, PACE, near)
  }
  /** Lets go of the walk at a scan: from the picture that is there, by hand. The walk waits where it is. */
  explore(p: PlaceNode) {
    const { mode } = get()
    if (mode === 'place' && get().active === p.id && !this.flight) return
    // Still on the way there: it goes on, and exploring begins beside the scan.
    if (mode === 'path' && this.flight && this.now.by?.p === p) {
      this.flight.held = true
      this.flight.done = () => get().mode === 'path' && this.now.by?.p === p && this.explore(p)
      return
    }
    // From somewhere else it goes there first.
    const away = (mode === 'path' ? this.near : this.nearnessOf(p, this.pose)) < 0.3 || Math.hypot(this.pose.x - p.x, this.pose.z - p.z) > 3 * this.full(p)
    if (mode !== 'place') this.back = { mode, pose: { ...this.pose } }
    // The way back leads to this scan, wherever one came from.
    if (mode !== 'path' && this.stopOf(p) && this.now.by?.p !== p) {
      this.u = this.uGoal = this.mid(this.stopOf(p)!)
      this.now = this.picture(this.u)
    }
    // What was still to be scrolled is forgotten.
    this.uGoal = this.u
    this.rush = 0
    this.flight = this.left = undefined
    set({ mode: 'place', active: p.id, playing: false, stagesOpen: false })
    if (away) return this.fly(() => (this.stopOf(p) ? this.berth(p) : this.at(p, this.pose.az)))
    this.take(p)
    if (mode === 'path') this.face(p)
  }
  /** On the way from one thing to the next a path looks at nothing, and exploring would turn round a spot in the empty air: it goes on to the one
   *  that is nearer to the middle of the picture. */
  private face(p: PlaceNode) {
    const { stop, t } = this.now
    if (stop?.p !== p || !this.hand || !stop.track.rests || stop.track.rests(t)) return
    const { eye, look } = stop.track.at(t)
    const off = (q: Vec3) => { const [a, b] = [look, q].map((v) => v.map((x, k) => x - eye[k])); return -a.reduce((s, x, k) => s + x * b[k], 0) / Math.hypot(...a) / (Math.hypot(...b) || 1) }
    const [x, y, z] = stop.track.spots!.reduce((a, b) => (off(b) < off(a) ? b : a))
    this.hand.face({ x: p.x + x, y: this.stood + y, z: p.z + z })
  }
  /** How far the eye may go back in the room of a scan: 0.25 m before its walls, or as near to them as it is now. Nothing for a scan without one, and for
   *  an eye that is outside: whoever begins there is not caught. */
  private walls(p: PlaceNode, now: Aim) {
    const room = roomOf(p)
    if (!room) return
    const shift = p.scene?.shift
    const of = (a: Aim, free?: number) => {
      const c = Math.cos(a.pitch)
      return back(room, unspun([a.x - p.x, a.y - this.base(p), a.z - p.z], shift), unspun([Math.sin(a.az) * c, Math.sin(a.pitch), Math.cos(a.az) * c], { turn: shift?.turn }), free) * (shift?.size ?? 1)
    }
    const dist = Math.exp(now.far)
    const free = [0.25, 0.1, 0].find((f) => of(now, f) >= dist)
    return free === undefined ? undefined : (a: Aim) => of(a, free)
  }
  private take(p: PlaceNode) {
    const { x, z, dist, az, pitch } = this.pose
    const q = this.bounds(p)
    const { c, r } = this.sphere(p)
    const [base, land] = [this.base(p), this.ground(x, z)]
    const at = aimOf(this.pose, land)
    const mid = { x: p.x + c[0], y: base + c[1], z: p.z + c[2] }
    // Wherever somebody starts, it is allowed there.
    this.hand = new Explorer(at, {
      c: mid, r: Math.max(r, Math.hypot(at.x - mid.x, at.y - mid.y, at.z - mid.z) + 0.15 * dist, ...(this.stopOf(p)?.track.spots ?? []).map((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]))),
      // On a path that leads close by, one can still go nearer, unless somebody chose where it ends.
      near: Math.min(q.near, p.scene?.limits?.distance ? dist : 0.6 * dist), far: Math.max(q.far, dist * 1.02),
      yaw: q.yaw && [q.yaw[0], Math.max(q.yaw[1], Math.abs(turn(q.yaw[0], az)))],
      pitch: [Math.min(q.pitch[0], pitch), Math.max(q.pitch[1], pitch)], back: this.walls(p, at),
    }, REDUCED_MOTION)
    this.stood = base
    this.kept = { lens: this.pose.lens, blur: this.pose.blur ?? 0, fog: this.pose.fog ?? 0 }
    this.sunk = Math.max(0, land - at.y)
    this.wrote = undefined
  }
  /** The hand of whoever explores a scan. */
  get explorer() {
    if (get().mode !== 'place' || this.flight) return
    const p = this.world.byId.get(get().active!)
    // Somebody else has put the camera somewhere (the studio does).
    if (p && (!this.hand || (this.wrote && this.wrote !== this.goal))) this.take(p)
    return this.hand
  }
  /** Goes to the closer view of a scan. For the studio: visitors explore from where they are. */
  enter(p: PlaceNode) {
    const { mode } = get()
    if (mode !== 'place') this.back = { mode, pose: { ...this.pose } }
    const v = this.stopOf(p)
    if (v && mode !== 'free' && this.now.stop !== v) {
      this.u = this.uGoal = this.mid(v)
      this.now = this.picture(this.u)
    }
    set({ mode: 'place', active: p.id, playing: false })
    const az = this.pose.az
    this.fly(() => this.at(p, az))
  }
  /** Fly to a place that has nothing to enter yet. */
  look(p: PlaceNode) {
    this.free()
    const { dist, az } = this.goal
    const active = get().active
    set({ mode: 'free', playing: false, stagesOpen: false })
    // A scan you were in stays until you are out of it.
    const release = () => get().mode === 'free' && get().active === active && set({ active: undefined })
    this.fly(() => ({ x: p.x, z: p.z, dist: clamp(dist, 420, 2600), az, pitch: 0.45, lift: 0 }), release)
  }
  /** Back from looking closely, to where you were. */
  leave() {
    if (get().mode !== 'place') return
    const b = this.back
    if (!b || b.mode === 'path' || b.mode === 'place') return this.toPath()
    const active = get().active
    set({ mode: b.mode })
    const release = () => get().mode !== 'place' && get().active === active && set({ active: undefined })
    this.fly(() => (b.mode === 'overview' ? this.overview() : b.pose), release)
  }
  toPath() {
    this.go(this.uGoal)
  }
  /** From exploring back to the path, and a little way on towards the next scan. */
  walkOn() {
    const v = this.stopOf(this.world.byId.get(get().active ?? '')) ?? this.now.stop
    this.go(v ? v.u1 : this.uGoal)
    if (this.flight && !REDUCED_MOTION) this.flight.done = () => get().mode === 'path' && this.move(this.u + AWAY)
  }
  /** Past this scan, looking back at it from the way on: from the first rooms of a building to behind its last. */
  behind(p: PlaceNode) {
    const i = this.stops.findIndex((v) => v.p === p)
    if (i < 0) return
    const [v, next] = [this.stops[i], this.stops[i + 1]]
    this.go(v.over?.[1] ? v.d1 - REST / 2 : Math.min(v.u1 + AWAY, next ? (v.u1 + next.d0) / 2 : this.end))
  }
  free() {
    const { mode } = get()
    if (mode === 'place') return
    if (mode !== 'free') set({ mode: 'free', playing: false })
    if (this.flight) {
      this.flight = undefined
      this.goal = { ...this.pose }
    }
  }

  // ---- direct manipulation
  orbit(dx: number, dy: number) {
    if (this.flight?.held) return
    this.free()
    if (this.placed()) return this.explorer?.turn(-dx, dy)
    set({ active: undefined })
    this.goal.az -= dx
    this.goal.pitch = clamp(this.goal.pitch + dy, 0.09, 1.5)
  }
  pan(dx: number, dy: number, h: number, fov: number) {
    if (this.flight?.held) return
    this.free()
    if (this.placed()) return this.orbit(dx * 0.006, dy * 0.006)
    const k = (2 * this.goal.dist * Math.tan(fov / 2)) / h
    const f = clamp(1 / Math.sin(Math.max(this.goal.pitch, 0.25)), 1, 3)
    const c = Math.cos(this.goal.az)
    const sn = Math.sin(this.goal.az)
    this.goal.x += -dx * k * c - dy * k * f * sn
    this.goal.z += dx * k * sn - dy * k * f * c
    this.keepIn()
  }
  /** factor > 1 zooms out. `ground` is the point under the pointer, which stays under the pointer. */
  zoom(factor: number, ground?: { x: number; z: number }): void {
    if (this.flight?.held) return
    this.free()
    if (this.placed()) return this.explorer?.zoom(factor)
    const before = this.goal.dist
    this.goal.dist = clamp(before * factor, MIN, MAX)
    // Tip over as you rise, or the whole route ends up seen edge-on.
    if (factor > 1) this.goal.pitch = Math.max(this.goal.pitch, 0.6 * clamp(Math.log(this.goal.dist / 12000) / Math.log(15), 0, 1))
    const k = 1 - this.goal.dist / before
    if (ground && Math.hypot(ground.x - this.goal.x, ground.z - this.goal.z) < before * 3) {
      this.goal.x += (ground.x - this.goal.x) * k
      this.goal.z += (ground.z - this.goal.z) * k
    }
    this.keepIn()
  }
  setZoom(v: number) {
    const d = Math.exp(lerp(Math.log(MAX), Math.log(MIN), v))
    this.zoom(d / this.goal.dist)
  }
  private placed = () => get().mode === 'place'
  private keepIn() {
    const { x, z } = this.world.route
    this.goal.x = clamp(this.goal.x, Math.min(...x) - 35000, Math.max(...x) + 35000)
    this.goal.z = clamp(this.goal.z, Math.min(...z) - 35000, Math.max(...z) + 35000)
  }

  // ---- per frame
  update(dt: number, camera: THREE.PerspectiveCamera, ground: (x: number, z: number) => number, exagAt: (d: number) => number, origin: { x: number; z: number }) {
    this.ground = ground
    this.running = true
    this.clock += dt
    if (Math.abs(this.aspect - camera.aspect) > 0.01) {
      this.aspect = camera.aspect
      this.replan()
      if (get().mode === 'overview' && !this.flight) this.pose = { ...(this.goal = this.overview()) }
      else if (get().mode === 'path' && !this.flight) this.put()
    }
    const { mode, playing } = get()
    if (playing && !this.flight) this.stroll(dt)
    const walking = mode === 'path' && !this.flight && !(__STUDIO__ && this.led)
    // One spot a frame is looked at again: houses and land may have come since.
    const k0 = Math.floor(this.u / CELL) - 4 + (this.turnOf = (this.turnOf + 1) % 10)
    if (mode === 'path' && this.cells.has(k0)) this.cells.set(k0, this.survey(k0))
    this.sight.delete(Math.round(this.u / CELL) - CLEAR + (this.clock * 60 % (2 * CLEAR + 1) | 0))
    if (this.cells.size > 4000) {
      this.cells.clear()
      this.sight.clear()
    }
    // Whatever differs from the last picture without anybody having scrolled is made up for gently.
    if (walking && !REDUCED_MOTION) this.differ(this.picture(this.u))
    const s0 = this.s
    this.scroll(dt, playing)
    if (Math.abs(this.u - this.turned) > 150) [this.heading, this.turned] = [this.u > this.turned ? 1 : -1, this.u]
    const now = (this.now = this.picture(this.u))
    walk.s = this.s = now.s
    walk.on = mode === 'path'
    // On a flight the scan you leave keeps its name until you are over the land between.
    if (mode === 'path' && !(this.flight && get().active && now.by?.p.id !== get().active && this.flight.t < 0.5)) {
      const p = now.near > NAMED ? now.by?.p : undefined
      const id = p && !get().failed[p.id] ? p.id : undefined
      const missed = p && !id ? p.id : undefined
      if (missed !== get().missed) set({ missed })
      if (id !== get().active && (id || !this.flight || this.near < 0.05)) set({ active: id })
    }
    this.speed = lerp(Math.abs(this.s - s0) / Math.max(dt, 1e-3), this.speed, 0.85)

    const near0 = this.near
    let flown: number | undefined
    if (__STUDIO__ && this.led) this.pose = { ...(this.goal = this.led()) }
    else if (this.flight) {
      const f = this.flight
      // Somebody who came by a link to one stop waits before it until everything is in place, and then sees the way there.
      if (get().ready) f.t = Math.min(1, f.t + dt / f.dur)
      const e = ease(f.t ** f.lead)
      const a = f.from
      const b = f.to()
      const far = Math.hypot(a.x - b.x, a.z - b.z)
      // Long hops rise first so the land in between is seen, then come down.
      const top = Math.max(a.dist, b.dist)
      const hop = Math.max(0, Math.log((far * 0.9) / top)) * 4 * e * (1 - e)
      if (f.level) {
        const high = (p: Pose) => ({ ...p, lift: ground(p.x, p.z) + p.lift })
        this.pose = mix(high(a), high(b), e, hop)
        this.pose.lift -= ground(this.pose.x, this.pose.z)
      } else this.pose = mix(a, b, e, hop)
      this.goal = { ...this.pose }
      this.near = lerp(f.near, mode === 'path' ? now.close : mode === 'place' ? this.nearness(b) : 0, e)
      flown = this.near
      if (f.t >= 1) {
        this.flight = undefined
        f.done?.()
      }
    } else if (mode === 'path') {
      this.pose = { ...now.pose }
      this.near = now.close
      this.settle(dt)
      this.goal = { ...this.pose }
    } else if (mode === 'place' && this.explorer) {
      const hand = this.explorer
      const base = this.base(this.world.byId.get(get().active!)!)
      if (base !== this.stood) hand.lift(base - this.stood)
      this.stood = base
      // What somebody looks at is never below the ground, unless it was already where they began.
      hand.goal.y = Math.max(hand.goal.y, ground(hand.goal.x, hand.goal.z) - this.sunk)
      hand.update(dt)
      this.pose = poseOf(hand.now, ground(hand.now.x, hand.now.z))
      this.goal = this.wrote = poseOf(hand.goal, ground(hand.goal.x, hand.goal.z))
      const { kept } = this
      if (kept?.lens) {
        const less = (v: number) => (REDUCED_MOTION || v < 1e-3 ? 0 : v * Math.exp(-3 * dt))
        kept.blur = less(kept.blur)
        kept.fog = less(kept.fog)
        Object.assign(this.pose, kept)
        this.goal.lens = kept.lens
      }
    } else {
      const k = REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 9)
      const p = this.pose
      const g = this.goal
      p.x = lerp(p.x, g.x, k)
      p.z = lerp(p.z, g.z, k)
      p.dist = Math.exp(lerp(Math.log(p.dist), Math.log(g.dist), k))
      p.az += turn(p.az, g.az) * k
      p.pitch = lerp(p.pitch, g.pitch, k)
      p.lift = lerp(p.lift, g.lift, k)
      // Away from the walk and the scans everything is seen with the usual lens.
      if (p.lens) Object.assign(p, Math.abs(p.lens - USUAL) < 0.05 ? { lens: undefined, blur: undefined, fog: undefined } : { lens: widened(p.lens, USUAL, k), blur: 0, fog: (p.fog ?? 0) * (1 - k) })
    }

    // Not kept in the pose: the walk goes on from its own picture.
    if (mode !== 'path' && mode !== 'overview') this.glance.end()
    this.glance.update(dt)
    const p = this.glance.over(this.pose, now.by && now.near > 0.5 ? this.bounds(now.by.p).yaw : undefined)
    // Looking around in a room one does not look through its walls from behind.
    if (p !== this.pose && now.by && now.near > 0.5) {
      const high = (q: Pose) => aimOf(q, ground(q.x, q.z))
      const far = this.walls(now.by.p, high(this.pose))?.(high(p))
      if (far) p.dist = Math.min(p.dist, Math.max(0.2, far))
    }
    const act = get().active
    const place = act ? this.world.byId.get(act) : undefined
    if (flown === undefined && !walking) {
      const to = __STUDIO__ && this.led ? (place ? this.nearness(p) : 0) : mode === 'place' ? this.nearness(p) : 0
      if (mode !== this.was) this.gap = near0 - to
      this.gap = REDUCED_MOTION || Math.abs(this.gap) < 1e-3 ? 0 : this.gap * Math.exp(-4 * dt)
      this.near = to + this.gap
    }
    this.was = mode
    // A room that one may look into from above has its own walls, and the land lies around it.
    this.room = place?.scene?.setting === 'indoor' && mode === 'place' && !(houses.on && (overOf(place) || blockOf(place))) ? smooth(0.95, 0.7, p.dist / this.full(place)) * smooth(0.2, 0.7, this.formed(place)) : 0
    // Coming down to something off the middle of a scan, or leaving it, one is not at the scan yet and still has to see it.
    const early = !place && mode === 'path' && !this.flight && now.by?.early.some(Boolean) ? now.by.p : undefined
    const wide = place ?? early
    this.opens = early?.id
    this.open = this.unfold(wide, wide ? p.dist / this.full(wide) : 1)

    const ex = exagAt(p.dist)
    const y = ground(p.x, p.z) * ex + p.lift
    const c = Math.cos(p.pitch)
    const cx = p.x + Math.sin(p.az) * c * p.dist
    const cz = p.z + Math.cos(p.az) * c * p.dist
    // Never into the ground.
    this.low = clamp(this.low + (mode === 'place' ? dt : -dt) / (REDUCED_MOTION ? 1e-3 : 0.8), 0, 1)
    const over = this.least(p.dist, Math.max(smooth(0, 1, this.low), now.by?.chosen && (mode === 'path' || (mode === 'place' && now.by.p === place)) ? now.near : 0))
    const cy = most(y + Math.sin(p.pitch) * p.dist, ground(cx, cz) * ex + over, 0.5 * over)
    camera.position.set(cx - origin.x, cy, cz - origin.z)
    const by = mode === 'path' ? now.near : 1
    const aim = p.dist < OVER && mode !== 'free' && !(mode !== 'place' && now.by && blockOf(now.by.p)) && (mode === 'place' || by > (p.dist < 60 ? 0.1 : 0.45) || !now.land || this.flight)
    this.part(aim ? { x: cx, y: cy, z: cz } : undefined, { x: p.x, y: y + 0.3, z: p.z }, p.dist, mode === 'path' ? [...this.sights()] : undefined)
    camera.up.set(0, 1, 0)
    // On the way the horizon is in the picture; at a scan it is in the middle.
    const at = this.near
    if (mode !== 'place') this.tilt = clamp(this.tilt + (mode === 'path' ? dt : -dt) / (REDUCED_MOTION ? 1e-3 : 1), 0, mode === 'path' ? 1 - (now.up ?? 0) : 1)
    camera.lookAt(p.x - origin.x, y + p.dist * 0.05 * (1 - Math.max(at, smooth(0, 1, this.low))) * smooth(0, 1, this.tilt), p.z - origin.z)
    // On upright screens the words fill the lower half, so the subject moves up, and the view widens.
    const tall = camera.aspect < 0.8
    camera.fov = lens(tall, at, p.lens)
    this.focus = this.sharp(p, place)
    const W = camera.aspect * 1000
    // On wide ones they stand on the left. Whoever explores has the middle of the picture.
    const words = at * (1 - smooth(0, 1, this.low))
    const [dx, dy] = tall ? [0, 150 * words] : [-0.09 * W * words * this.margin, 0]
    if (dx || dy) camera.setViewOffset(W, 1000, dx, dy, W, 1000)
    else if (camera.view?.enabled) camera.clearViewOffset()
    camera.near = clamp(p.dist * 0.02, 0.04, 3000)
    camera.far = Math.max(90000, p.dist * 3.2)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const above = mode === 'path' && now.by?.over?.[0] && this.u >= now.by.d0 && this.u < now.by.d0 + REST ? blockOf(now.by.p)?.b.id : undefined
    if (above !== get().above) set({ above })
    const unseen = !!place && mode === 'path' && !this.shows(place, p, camera, origin)
    if (unseen !== !!get().unseen) set({ unseen })
    return ex
  }

  /** Is anything of a scan in the picture? Going from one to the next the camera turns away from it long before it is far. */
  private shows(p: PlaceNode, { x, z, dist }: Pose, camera: THREE.PerspectiveCamera, origin: { x: number; z: number }) {
    if (shut(p) && entered(p, this.full(p), dist, x, z) < 0.3) return false
    // On the way along it the camera looks at one thing of it after the other.
    if (this.now.stop?.p === p) return true
    const { c, r } = this.sphere(p)
    const half = Math.tan((camera.fov * Math.PI) / 360)
    const size = Math.min(r, (this.stopOf(p)?.shape.across ?? r) / 2)
    return [c, ...(wayOf(p.scene)?.looks ?? [])].some((q) => {
      const at = new THREE.Vector3(p.x + q[0] - origin.x, this.base(p) + q[1], p.z + q[2] - origin.z).applyMatrix4(camera.matrixWorldInverse)
      return -at.z > -size && Math.abs(at.x) < half * camera.aspect * -at.z + size && Math.abs(at.y) < half * -at.z + size
    })
  }

  /** All of the subject is sharp, and a fifth of the way before and behind it. From further away than a house is high nothing gets soft:
   *  a blurred land looks like a toy. */
  private sharp({ dist, lens, blur = 0, fog = 0 }: Pose, p?: PlaceNode) {
    const v = this.stopOf(p)
    const close = v && lens ? smooth(0.5, 1, this.near) * (1 - smooth(25, 45, dist)) : 0
    return { dist, half: Math.max(0.2 * dist, v ? Math.min(0.55 * v.shape.across, 0.5 * dist) : 0), blur: blur * close, film: close, fog: fog * close }
  }

  /** far: how far off the camera is, 1 as at the stop. */
  private unfold(p: PlaceNode | undefined, far: number) {
    const { mode } = get()
    if (!p || mode === 'free' || mode === 'overview') return 0
    if (mode === 'place') return 1 - smooth(1.6, 2.4, far)
    const v = this.stopOf(p)
    return opened(this.flight ? undefined : v, this.u, far)
  }

  /** The walk follows the hand: no jolt, no overshoot, and never faster than one can see. */
  private scroll(dt: number, playing: boolean) {
    if (REDUCED_MOTION) return void (this.u = this.uGoal)
    const [u, v] = glide(this.u, this.rush, this.uGoal, playing ? STROLL : FOLLOW, dt)
    const far = Math.abs(this.uGoal - this.u) > 0.6 * lerp(AHEAD[0], AHEAD[1], this.now.near) && this.clock - this.pushed < PAUSE
    this.eager = clamp(this.eager + (far ? dt / 1.2 : -dt / 0.6), 0, 1)
    const [a, b] = [Math.max(0, this.u - FELT), Math.min(this.end, this.u + FELT)]
    const [p, q] = [this.along(a), this.along(b)]
    // Seen from high up a turn moves the eye little, and still turns the whole picture.
    const top = haste(this.now, stir(p, q) / (b - a), Math.abs(turn(p.az, q.az)) / (b - a), smooth(0, 1, this.eager)) * dt
    const du = clamp(u - this.u, -top, top)
    this.rush = Math.abs(u - this.u) > top ? du / dt : v
    this.u = clamp(this.u + du, 0, this.end)
    if (Math.abs(this.uGoal - this.u) < 0.02 && Math.abs(this.rush) < 0.5) {
      this.u = this.uGoal
      this.rush = 0
    }
  }
  /** Keeps what lies between the last picture and the one that belongs here now. */
  private differ({ pose: b, close }: Moment) {
    const a = this.pose
    const l = { x: a.x - b.x, z: a.z - b.z, dist: Math.log(a.dist / b.dist), az: turn(b.az, a.az), pitch: a.pitch - b.pitch, lift: a.lift - b.lift, near: this.near - close, lens: a.lens === b.lens ? 0 : open(a.lens ?? USUAL) - open(b.lens ?? USUAL), blur: (a.blur ?? 0) - (b.blur ?? 0), fog: (a.fog ?? 0) - (b.fog ?? 0) }
    const much = Math.max((Math.abs(l.x) + Math.abs(l.z) + Math.abs(l.lift)) / b.dist, Math.abs(l.dist), Math.abs(l.az), Math.abs(l.pitch), Math.abs(l.near), Math.abs(l.lens), Math.abs(l.blur), Math.abs(l.fog))
    this.left = much > 1e-4 ? l : undefined
  }
  private settle(dt: number) {
    const l = this.left
    if (!l) return
    const k = Math.exp(-4 * dt)
    const p = this.pose
    p.x += l.x * k
    p.z += l.z * k
    p.dist *= Math.exp(l.dist * k)
    p.az += l.az * k
    p.pitch += l.pitch * k
    p.lift += l.lift * k
    this.near += l.near * k
    if (l.lens) p.lens = angle(open(p.lens ?? USUAL) + l.lens * k)
    if (l.blur) p.blur = (p.blur ?? 0) + l.blur * k
    if (l.fog) p.fog = (p.fog ?? 0) + l.fog * k
  }
  /** How large the scan somebody looks at is in the picture. */
  private nearness(p: Pose) {
    const place = this.world.byId.get(get().active ?? '')
    return place ? this.nearnessOf(place, p) : 0
  }

  private nearnessOf = (p: PlaceNode, { dist }: Pose) => 1 - smooth(0, Math.log(7), Math.log(dist / this.full(p)))
  zoomLevel = () => (Math.log(MAX) - Math.log(this.pose.dist)) / (Math.log(MAX) - Math.log(MIN))
}
