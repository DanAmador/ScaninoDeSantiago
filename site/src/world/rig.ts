import * as THREE from 'three'
import { PHONE, REDUCED_MOTION } from '../config'
import type { PlaceNode, Spot, World } from '../journey'
import { type Mode, get, set } from '../store'
import { over } from './over'
import { along as pathView } from './pose'
import { plays } from './hidden'
import { seatOf } from './seats'
import { PITCH, pathOf } from './setup'
import { shapeOf } from './shapes'
import { carried } from './shift'
import { type Footing, walk } from './splats'
import { type Mark, type Moment, type Pose, STAY, type Stop, Way, clamp, haste, lens, lerp, mix, smooth, turn } from './way'

export { type Pose, mix }
interface Flight {
  from: Pose
  to: () => Pose
  t: number
  dur: number
  /** Below 1 it gets going sooner. */
  lead: number
  done?: () => void
}

/** How far the wheel can get ahead of the walk. */
const AHEAD = 3000
/** Seconds without a push after which the next one is a new one, and how long a scan holds somebody who goes on pushing. */
const PAUSE = 0.25
const LINGER = 0.9
/** Scrolling that ends this close before a scan is led on to it. */
const DRAWN = 2400
/** Looked at closely, outdoors: how near you start and how near you can get, as shares of the distance on the walk. The land stays in the picture. */
const CLOSER = 0.7
const CLOSEST = 0.48
const MIN = 14
const MAX = 420000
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

/** The camera. On the walk it follows way.ts and nothing else; it goes nearer to a scan only when asked to (enter). */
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
  /** A finger is on the picture. */
  private finger = false
  /** The scan at which the push under way comes to rest, in which direction, and since when the camera is there. */
  private rest?: { v: Stop; dir: number; since?: number; /** However long that push goes on. */ whole?: boolean }
  /** The last direction somebody pushed the walk in, until it has come to rest. */
  private dir = 0
  /** How much of a scan has formed, and the ground it stands on. */
  formed: (p: PlaceNode) => number = () => 0
  base: (p: PlaceNode) => number = () => 0
  /** Looking closely: how far the foot of the scan lies above the land under the point looked at, when the camera was last placed. */
  private step?: { id: string; up: number }
  private ground: (x: number, z: number) => number = () => 0
  /** Height of a house at a point, for passing over it. */
  roof: (x: number, z: number) => number = () => -1e4
  /** Houses that hide the scan step aside: told where the eye is, what it looks at, and how much that matters. */
  part: (eye?: THREE.Vector3Like, at?: THREE.Vector3Like, wide?: number) => void = () => {}
  private steeper = 0
  speed = 0
  /** How near the camera is to the scan it is at: 1 when it has come down to it, or closer. */
  near = 0
  /** 1 while an indoor scan is looked at closely. Only then nothing of the land is drawn. */
  room = 0
  private flight?: Flight
  private back?: { mode: Mode; pose: Pose }
  private aspect = 1
  /** Seconds spent waiting for a scan, or looking at one that does not move. */
  private held = 0
  /** Seconds along the camera path of the place that is looked at closely, until the visitor takes over. */
  private run?: number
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
      return v ? clamp((this.u - v.u0) / STAY, 0, 1) : this.s > p.s ? 1 : 0
    }
    this.now = this.way.look(0)
    this.pose = this.overview()
    this.goal = { ...this.pose }
  }

  private plan() {
    const way = new Way(this.world.route, this.world.stops.filter((p) => p.splat).map(this.own), this.aspect)
    way.still = REDUCED_MOTION
    way.rise = (v) => v.shape.focus[1] + this.base(v.p) - this.ground(v.pose.x, v.pose.z)
    return way
  }
  // Where Dan is to be found in the scan itself, the figure does not sit down in their place.
  private own = (p: PlaceNode) => ({ p, shape: shapeOf(p, p.splat && this.world.info[p.splat.url], this.aspect < 0.8), seat: plays(p) ? undefined : seatOf(p) })
  /** What a place is on the walk has changed, or the shape of the screen: lay the walk out again and stay where you are. */
  replan() {
    const old = this.way
    this.way = this.plan()
    this.rest = undefined
    const same = (u: number) => {
      const mark = old.mark(u)
      // A scan that has left the walk: stay on that piece of the path.
      return mark.id && !this.stops.some((v) => v.p.id === mark.id) ? this.way.of(old.look(u).s) : this.way.spot(mark)
    }
    this.u = same(this.u)
    this.uGoal = same(this.uGoal)
    this.now = this.way.look(this.u)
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
    return { ...v.pose, lift: this.way.rise(v) }
  }
  /** From how far the walk looks at it. Nothing, if it does not come by. */
  private beside = (p: PlaceNode) => (this.stopOf(p) ? this.berth(p).dist : undefined)
  /** Where in a stay you stand when you come by a link or a click. */
  private mid = (v: Stop) => (v.u0 + v.u1) / 2

  /** When it was scanned. If the walk came past on another day, only the hour is kept. */
  private hour(p: PlaceNode) {
    const when = p.lit ?? p.when
    return when - Math.round((when - this.world.route.at(p.s).time) / DAY) * DAY
  }
  /** The scan the walk stands at. */
  get visiting() {
    return this.now.stop
  }
  /** The day the walk is in. Of two days that meet at a scan it is the one the scan belongs to. */
  get stage() {
    const i = this.now.stop ? this.world.route.stages.findIndex((q) => q.id === this.now.stop!.p.stage) : -1
    return i < 0 ? this.world.route.at(this.s).stage : i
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
    const t = last && next && a + b < 2 * DUSK ? between(this.hour(last.p), this.hour(next.p), smooth(0, a + b || 1, a))
      : a < b ? between(this.hour(last.p), here, smooth(0, DUSK, a)) : next ? between(this.hour(next.p), here, smooth(0, DUSK, b)) : here
    return between(here, t, 1)
  }

  get flying() {
    return !!this.flight
  }
  /** On the way to somewhere, by hand or by itself. */
  get moving() {
    return get().playing || Math.abs(this.uGoal - this.u) > 4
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

  get end() {
    return this.way.end
  }
  /** The walk: along the path, down to each scan and up again. */
  along = (u: number): Pose => this.way.look(u).pose

  /** Where to stand close to a scan on this screen. */
  view = (p: PlaceNode) => carried(this.aspect < 0.8 ? { ...p.view, ...p.view?.portrait } : p.view, p.scene?.shift)

  /** Close to a scan, because somebody asked for it. The land stays around it. `az` is the way the walk faces, `run` (0..1)
   *  leads along the scan's own camera path. */
  private at(p: PlaceNode, az: number, run = 0): Pose {
    const f = this.foot(p)
    const track = pathOf(p.scene)
    if (track) return this.onPath(p, pathView(track.keys, REDUCED_MOTION ? 0 : run))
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

  /** One view of a camera path. The point looked at is moved along the line of sight, which leaves the picture as it is:
   *  too far away, the land around would come back; and the camera is kept a share of that distance above the ground. */
  private onPath(p: PlaceNode, v: ReturnType<typeof pathView>): Pose {
    const f = this.foot(p)
    const [x, y, z] = v.focus
    const c = Math.cos(v.pitch)
    const [dx, dy, dz] = [Math.sin(v.azimuth) * c, Math.sin(v.pitch), Math.cos(v.azimuth) * c]
    const [ex, ey, ez] = [x + dx * v.distance, y + dy * v.distance, z + dz * v.distance]
    const over = this.base(p) + ey - this.ground(p.x + ex, p.z + ez)
    const dist = Math.min(v.distance, f.entry * (f.metric ? 1.5 : 1), Math.max(over / 0.036, v.distance * 0.2))
    const [fx, fz] = [p.x + ex - dx * dist, p.z + ez - dz * dist]
    return { x: fx, z: fz, dist, az: v.azimuth, pitch: v.pitch, lift: ey - dy * dist + this.base(p) - this.ground(fx, fz) }
  }
  /** Not so near that the land around is lost. Indoors there is none. */
  private outside(p: PlaceNode, dist: number, share: number) {
    return p.scene?.setting === 'indoor' ? dist : Math.max(dist, share * (this.beside(p) ?? 0))
  }
  /** From how far a scan is looked at on the walk. */
  full = (p: PlaceNode) => this.beside(p) ?? this.foot(p).entry * 2
  /** Distance at which a scan is first seen when somebody goes close to it on this screen. */
  arrival = (p: PlaceNode) => this.at(p, 0).dist
  /** How near, how far and at which angles somebody can look at it closely. The one place where this is decided: the studio asks
   *  here too. Further away than `far` one is back on the walk. */
  bounds(p: PlaceNode): { near: number; far: number; yaw?: [number, number]; pitch: [number, number] } {
    const { yaw, pitch, distance } = p.scene?.limits ?? {}
    const first = this.arrival(p)
    return {
      near: distance ? Math.min(distance[0], first) : Math.min(first, this.outside(p, this.foot(p).entry * 0.45, CLOSEST)),
      // Never so near that arriving would be leaving.
      far: Math.max(distance?.[1] ?? (this.beside(p) ?? first * 2) * 1.5, first * 1.15),
      // A window is only worth seeing from the side that was filmed.
      yaw: yaw ?? (p.display === 'window' && p.view?.azimuth !== undefined ? [p.view.azimuth, 1] : undefined),
      pitch: pitch ?? PITCH,
    }
  }

  // ---- actions
  private fly(to: () => Pose, done?: () => void, lead = 1) {
    const a = this.pose
    const b = to()
    const dur = airtime(a, b)
    this.flight = { from: { ...a }, to, t: 0, dur: dur * (0.3 + 0.7 * lead), lead, done }
  }
  begin() {
    if (!get().ready) return set({ waiting: 'walk' })
    set({ mode: 'path' })
    this.fly(() => this.along(this.u), undefined, PHONE ? 0.7 : 1)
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
    const { s, stop: v } = this.way.look(u)
    const { route } = this.world
    if (at && (at.place ? v?.p !== at.place && Math.abs(at.place.s - s) > 3000 : route.at(at.s!).stage !== route.at(s).stage)) return false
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
    return get().mode === 'overview' ? this.along(this.u) : this.flight?.to()
  }
  /** Stands at u at once. */
  private put() {
    this.now = this.way.look(this.u)
    this.s = this.now.s
    this.pose = { ...this.now.pose }
    this.goal = { ...this.pose }
  }
  toOverview() {
    set({ mode: 'overview', playing: false, active: undefined })
    this.fly(() => this.overview())
  }
  /** Opens the walk at one spot. A scan is seen from a little way before it, and then the camera comes down beside it. */
  arrive({ place, s }: Spot) {
    const v = this.stopOf(place)
    this.u = this.uGoal = v ? Math.max(0, v.u0 - 1400) : this.way.of(place?.s ?? s ?? 0)
    this.put()
    if (v) this.visit(v.p)
    else if (place) this.look(place)
    else set({ mode: 'path' })
  }
  jump(s: number) {
    this.go(this.way.of(clamp(s, 0, this.world.route.length)))
  }
  /** Fly to a point of the walk. */
  private go(u: number) {
    this.rest = undefined
    this.dir = 0
    this.u = this.uGoal = u
    this.now = this.way.look(u)
    this.s = this.now.s
    set({ mode: 'path', playing: false, stagesOpen: false })
    this.fly(() => this.along(this.u))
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
    const v = back ? [...this.stops].reverse().find((q) => q.u0 < this.u) : this.stops.find((q) => q.u1 > this.u)
    return v && Math.abs(v.s - this.s) < 9000 ? v.p.id : undefined
  }
  /** The scan before or after where you are. */
  neighbour(dir: 1 | -1) {
    const past = (v: Stop) => this.mid(v) - this.uGoal
    const at = get().mode === 'overview' ? undefined : this.way.look(this.uGoal).stop
    return dir > 0 ? this.stops.find((v) => v !== at && past(v) > 60)?.p : [...this.stops].reverse().find((v) => v !== at && past(v) < -60)?.p
  }
  scrub(s: number) {
    const u = this.way.of(clamp(s, 0, this.world.route.length))
    // A long way is flown, over the land in between.
    if (get().mode === 'path' && Math.abs(u - this.uGoal) < AHEAD && !this.flight) return this.move(u)
    if (get().mode === 'path' && this.flight) return void (this.u = this.uGoal = u)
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
  /** Scrolling. A push that reaches a scan comes to rest there, however strong it was, and the next one leads on. */
  walk(d: number) {
    if (!d) return
    const dir = Math.sign(d)
    const fresh = this.clock - this.pushed > PAUSE || dir !== this.dir
    this.pushed = this.clock
    this.dir = dir
    if (REDUCED_MOTION) {
      // No gliding: one push, one scan.
      const p = fresh ? this.neighbour(dir as 1 | -1) : undefined
      return p && this.visit(p)
    }
    if (this.rest) {
      const { since, dir: to, whole } = this.rest
      if (dir === to && !(since !== undefined && (whole ? fresh && !this.flight : fresh || this.clock - since > LINGER))) return
      this.rest = undefined
    }
    const u = clamp(this.uGoal + d, this.u - AHEAD, this.u + AHEAD)
    const on = get().mode === 'path'
    const met = on ? this.stops.filter((v) => (this.mid(v) - this.uGoal) * dir > 1 && (this.mid(v) - u) * dir <= 0) : []
    const v = dir > 0 ? met[0] : met[met.length - 1]
    if (v) this.rest = { v, dir }
    this.move(v ? this.mid(v) : u)
  }
  /** A finger comes down (true) or goes up: every touch is a push of its own. */
  grip(down: boolean) {
    this.finger = down
    if (down) this.pushed = -1e9
  }
  /** Once per frame: a walk that ends just before a scan is led on to it. */
  private settle() {
    const r = this.rest
    if (r) {
      if (r.since === undefined && Math.abs(this.u - this.uGoal) < 90) r.since = this.clock
      return
    }
    if (REDUCED_MOTION || !this.dir || this.finger || get().playing || this.flight || this.clock - this.pushed < 0.4) return
    const { dir } = this
    this.dir = 0
    const v = this.stops.find((q) => {
      const way = (this.mid(q) - this.uGoal) * dir
      return way > 1 && way < DRAWN + STAY / 2
    })
    if (!v) return
    this.uGoal = this.mid(v)
    this.rest = { v, dir, since: this.clock }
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
      const next = this.neighbour(1)
      if (next) this.visit(next)
      this.held = 0
      return set({ playing: !!next })
    }
    this.held = wait ? this.held + dt : v && t > 0.1 && t < 0.5 ? this.held : 0
    this.uGoal = Math.min(this.end, this.uGoal + (wait ? 0 : this.pace(this.uGoal, this.now.near)) * dt)
    if (this.uGoal >= this.end) set({ playing: false })
  }
  /** How fast the walk goes by itself here, in scrolling a second: about nine seconds at a scan; the way down to it and up
   *  again take about four each. */
  pace(u: number, near: number) {
    const { stop, t } = this.way.look(u)
    return stop ? STAY * lerp(0.2, 0.095, smooth(0, 0.15, t) * (1 - smooth(0.85, 1, t))) : lerp(850, 440, near)
  }
  /** Goes close to a scan, which only happens when somebody asks for it. `stay`: keep the picture and only let go of the walk. */
  enter(p: PlaceNode, stay = false) {
    const { mode } = get()
    if (mode !== 'place') this.back = { mode, pose: { ...this.pose } }
    // The way back leads to the walk beside this scan, wherever you came from.
    const v = this.stopOf(p)
    if (v && mode !== 'free' && this.now.stop !== v) {
      this.u = this.uGoal = this.mid(v)
      this.now = this.way.look(this.u)
    }
    set({ mode: 'place', active: p.id, playing: false })
    const az = this.pose.az
    this.run = undefined
    if (stay) {
      this.flight = undefined
      this.goal = { ...this.pose }
    } else this.fly(() => this.at(p, az), () => pathOf(p.scene) && !REDUCED_MOTION && (this.run = 0))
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
  free() {
    const { mode, active } = get()
    if (mode === 'place') return
    // Looking around at a scan does not take you off the walk.
    if (mode === 'path' && !this.flight && active && this.now.stop) return this.enter(this.now.stop.p, true)
    if (mode !== 'free') set({ mode: 'free', playing: false })
    if (this.flight) {
      this.flight = undefined
      this.goal = { ...this.pose }
    }
  }

  // ---- direct manipulation
  orbit(dx: number, dy: number) {
    if (get().mode === 'place' && this.flight) return
    this.run = undefined
    this.free()
    const inside = get().mode === 'place'
    this.goal.az -= dx
    if (!inside) set({ active: undefined })
    const p = inside ? this.world.byId.get(get().active!) : undefined
    const { yaw, pitch } = p ? this.bounds(p) : { yaw: undefined, pitch: [0.09, 1.5] }
    this.goal.az = hold(this.goal.az, yaw)
    this.goal.pitch = clamp(this.goal.pitch + dy, pitch[0], pitch[1])
  }
  pan(dx: number, dy: number, h: number, fov: number) {
    if (get().mode === 'place') return this.orbit(dx * 0.006, dy * 0.006)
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
    if (get().mode === 'place') {
      if (this.flight) return
      const p = this.world.byId.get(get().active!)!
      const { near, far } = this.bounds(p)
      this.run = undefined
      this.goal.dist = Math.max(near, this.goal.dist * factor)
      // Far enough away you are back on the walk.
      if (this.goal.dist > far) {
        this.leave()
        // What is left of that push does not lead on along the walk.
        const v = this.stopOf(p)
        if (v && get().mode === 'path') {
          this.rest = { v, dir: 1, whole: true }
          this.dir = 1
          this.pushed = this.clock
        }
      }
      return
    }
    this.free()
    if (this.placed()) return this.zoom(factor)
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
    if (mode !== 'place') this.run = undefined
    if (playing && !this.flight) this.stroll(dt)
    if (mode === 'path') this.settle()
    const s0 = this.s
    const most = haste(this.now) * dt
    this.u = REDUCED_MOTION ? this.uGoal : this.u + clamp((this.uGoal - this.u) * (1 - Math.exp(-dt * (playing ? 6 : 4))), -most, most)
    const now = (this.now = this.way.look(this.u))
    walk.s = this.s = now.s
    walk.on = mode === 'path'
    // On a flight the scan you leave keeps its name until you are over the land between.
    if (mode === 'path' && !(this.flight && get().active && now.by?.p.id !== get().active && this.flight.t < 0.5)) {
      const p = now.near > 0.72 ? now.by?.p : undefined
      const id = p && !get().failed[p.id] ? p.id : undefined
      const missed = p && !id ? p.id : undefined
      if (missed !== get().missed) set({ missed })
      if (id !== get().active && (id || !this.flight || this.near < 0.05)) set({ active: id })
    }
    this.speed = lerp(Math.abs(this.s - s0) / Math.max(dt, 1e-3), this.speed, 0.85)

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
      this.pose = mix(a, b, e, hop)
      this.goal = { ...this.pose }
      if (f.t >= 1) {
        this.flight = undefined
        f.done?.()
      }
    } else {
      if (mode === 'path') this.goal = { ...now.pose }
      const here = mode === 'place' && this.run !== undefined ? this.world.byId.get(get().active!) : undefined
      const track = pathOf(here?.scene)
      if (track) {
        const k = (this.run! += dt) / track.seconds
        this.goal = this.at(here!, 0, track.loop === 'repeat' ? k % 1 : track.loop === 'pingpong' ? 1 - Math.abs((k % 2) - 1) : Math.min(k, 1))
      }
      const k = REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * (mode === 'path' ? 7 : 9))
      const p = this.pose
      const g = this.goal
      p.x = lerp(p.x, g.x, k)
      p.z = lerp(p.z, g.z, k)
      p.dist = Math.exp(lerp(Math.log(p.dist), Math.log(g.dist), k))
      p.az += turn(p.az, g.az) * k
      p.pitch = lerp(p.pitch, g.pitch, k)
      p.lift = lerp(p.lift, g.lift, k)
    }
    this.follow(mode === 'place')

    const p = this.pose
    const act = get().active
    const place = act ? this.world.byId.get(act) : undefined
    const beside = place ? this.full(place) : 1
    this.near = place ? 1 - smooth(0, Math.log(7), Math.log(p.dist / beside)) : 0
    this.room = place?.scene?.setting === 'indoor' && mode === 'place' ? smooth(0.95, 0.7, p.dist / beside) * smooth(0.2, 0.7, this.formed(place)) : 0

    const ex = exagAt(p.dist)
    const y = ground(p.x, p.z) * ex + p.lift
    // Over the houses, looking a little ahead and back so that it begins before they are reached. The nearer the scan, the
    // less of it: there the few houses in between step aside, and the view comes level along the whole way down.
    const by = mode === 'path' ? this.now.near : 1
    const want = mode === 'path' && !this.flight ? Math.max(...[-700, -350, 0, 350, 700].map((d) => over(this.way.look(this.u + d).pose, ground, this.roof))) * (1 - smooth(0.35, 0.95, by)) : 0
    this.steeper = lerp(this.steeper, want, 1 - Math.exp(-dt * 3))
    const pitch = p.pitch + this.steeper
    const c = Math.cos(pitch)
    const cx = p.x + Math.sin(p.az) * c * p.dist
    const cz = p.z + Math.cos(p.az) * c * p.dist
    // Never into the ground, and on the walk as high as the eyes of a man, unless something small is looked at.
    const cy = Math.max(y + Math.sin(pitch) * p.dist, ground(cx, cz) * ex + (mode === 'path' ? Math.max(Math.min(1.9, 0.26 * p.dist), p.dist * 0.035) : p.dist * 0.035))
    camera.position.set(cx - origin.x, cy, cz - origin.z)
    const aim = p.dist < 400 && mode !== 'free' && (mode === 'place' || by > 0.45 || this.flight)
    this.part(aim ? { x: cx, y: cy, z: cz } : undefined, { x: p.x, y: y + 0.3, z: p.z }, p.dist)
    camera.up.set(0, 1, 0)
    // On the way the horizon is in the picture; at a scan it is in the middle.
    const at = this.near
    camera.lookAt(p.x - origin.x, y + p.dist * 0.05 * (mode === 'path' ? 1 - at : 0), p.z - origin.z)
    // On upright screens the words fill the lower half, so the subject moves up, and the view widens.
    const tall = camera.aspect < 0.8
    camera.fov = lens(tall, at)
    const W = camera.aspect * 1000
    // On wide ones they stand on the left.
    const [dx, dy] = tall ? [0, 150 * at] : [-0.09 * W * at * this.margin * +(mode === 'path' || mode === 'place'), 0]
    if (dx || dy) camera.setViewOffset(W, 1000, dx, dy, W, 1000)
    else if (camera.view?.enabled) camera.clearViewOffset()
    camera.near = clamp(p.dist * 0.02, 0.04, 3000)
    camera.far = Math.max(90000, p.dist * 3.2)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return ex
  }

  /** The ground of a scan may arrive after the camera did. A view chosen in metres of the scan then moves along with it. */
  private follow(placed: boolean) {
    const place = placed ? this.world.byId.get(get().active!) : undefined
    const track = place && pathOf(place.scene)
    const own = place && (track || this.view(place)?.focus)
    if (!own) return void (this.step = undefined)
    const up = this.base(place) - this.ground(this.goal.x, this.goal.z)
    // While flying, or on a camera path, the pose is worked out afresh in every frame.
    if (this.step?.id === place.id && !this.flight && this.run === undefined) {
      this.goal.lift += up - this.step.up
      this.pose.lift += up - this.step.up
    }
    this.step = { id: place.id, up }
  }

  zoomLevel = () => (Math.log(MAX) - Math.log(this.pose.dist)) / (Math.log(MAX) - Math.log(MIN))
}
