import * as THREE from 'three'
import { PHONE, REDUCED_MOTION } from '../config'
import type { PlaceNode, World } from '../journey'
import { type Mode, get, set } from '../store'
import { type Footing, enlarge, walk } from './splats'

/** The camera always looks at a focus point from a distance; zooming is only a change of distance. */
export interface Pose {
  x: number
  z: number
  dist: number
  az: number
  pitch: number
  /** Metres the focus sits above the ground. */
  lift: number
}
interface Flight {
  from: Pose
  to: () => Pose
  t: number
  dur: number
  /** Below 1 it gets going sooner. */
  lead: number
  done?: () => void
}

const MIN = 45
const MAX = 420000
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const bell = (d: number, w: number) => Math.exp(-(d * d) / (2 * w * w))

/** Scroll distance spent on each scan: going in, being there, coming out again. */
const VISIT = 4200
interface Visit {
  p: PlaceNode
  /** Where the visit starts and ends on the walk, see Rig.u. */
  u0: number
  s: number
  /** Metres of path to the nearest other scan. */
  gap: number
  /** When it was scanned. If the walk came past on another day, only the hour is kept. */
  when: number
  stage: number
}
/** Metres of path over which the light turns from the walk's time to that of a scan, and back. */
const DUSK = 1500
const DAY = 864e5
/** From one time of day to another the short way round the clock; the date does not matter. */
const between = (a: number, b: number, k: number) => a + (b - a - Math.round((b - a) / DAY) * DAY) * k

/** Moves between two poses so that things on screen, not metres, change at an even pace. */
function mix(a: Pose, b: Pose, e: number, hop = 0): Pose {
  const dist = Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), e) + hop)
  const along = Math.abs(Math.log(a.dist / b.dist)) > 0.5 && hop === 0 ? clamp((a.dist - dist) / (a.dist - b.dist), 0, 1) : e
  return {
    x: lerp(a.x, b.x, along),
    z: lerp(a.z, b.z, along),
    dist,
    az: a.az + turn(a.az, b.az) * e,
    pitch: lerp(a.pitch, b.pitch, e),
    lift: lerp(a.lift, b.lift, along),
  }
}

export class Rig {
  pose: Pose
  goal: Pose
  /** Position on the route in metres. Follows from u. */
  s = 0
  /** The walk itself: route metres plus a stretch of VISIT at every scan, where s stands still. */
  u = 0
  uGoal = 0
  visits: Visit[] = []
  /** How much of a scan has formed, and the ground it stands on. */
  formed: (p: PlaceNode) => number = () => 0
  base: (p: PlaceNode) => number = () => 0
  private ground: (x: number, z: number) => number = () => 0
  private open = 0
  speed = 0
  inside = 0
  /** Follows `inside` smoothly, because that jumps when a scan is entered from far away. */
  private lens = 0
  private flight?: Flight
  /** How far the view is given over to a capture that replaces its surroundings. */
  taken = 0
  private back?: { mode: Mode; pose: Pose }
  private aspect = 1
  foot: (p: PlaceNode) => Footing = () => { throw new Error('not ready') }

  constructor(private world: World) {
    const own = world.stops.filter((p) => p.splat).sort((a, b) => a.s - b.s)
    this.visits = own.map((p, i) => ({
      p, s: p.s, u0: p.s + i * VISIT,
      gap: Math.min(p.s - (own[i - 1]?.s ?? -1e9), (own[i + 1]?.s ?? 1e9) - p.s),
      when: this.sameDay(p),
      stage: Math.max(0, world.route.stages.findIndex((q) => q.id === p.stage)),
    }))
    const at = new Map(this.visits.map((v) => [v.p, v]))
    walk.route = world.route
    walk.through = (p) => {
      const v = at.get(p)
      return v ? clamp((this.u - v.u0) / VISIT, 0, 1) : this.s > p.s ? 1 : 0
    }
    this.pose = this.overview()
    this.goal = { ...this.pose }
  }

  private sameDay(p: PlaceNode) {
    return p.when - Math.round((p.when - this.world.route.at(p.s).time) / DAY) * DAY
  }
  /** The scan the walk is in, from its first step to its last. */
  get visiting() {
    return this.spot(this.u).v
  }
  /** Metres of path to the nearest scan. */
  get clearance() {
    return Math.min(...this.visits.map((v) => Math.abs(v.s - this.s)))
  }
  /** The moment whose light falls on the walk. A scan keeps its own hour throughout; on the way to it and
   *  from it the light turns gradually, and between two that are close it goes straight from one to the other. */
  get moment() {
    const { s, v } = this.spot(this.u)
    if (v) return v.when
    const i = this.visits.findIndex((q) => q.u0 > this.u)
    const next = this.visits[i]
    const last = this.visits[(i < 0 ? this.visits.length : i) - 1]
    const [a, b] = [last ? s - last.s : 1e9, next ? next.s - s : 1e9]
    const here = this.world.route.at(s).time
    const t = last && next && a + b < 2 * DUSK ? between(last.when, next.when, smooth(0, a + b, a))
      : a < b ? between(last.when, here, smooth(0, DUSK, a)) : next ? between(next.when, here, smooth(0, DUSK, b)) : here
    return between(here, t, 1)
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
    return this.world.route.length + this.visits.length * VISIT
  }
  /** Route position to walk position: just before any scan that stands there. */
  uOf(s: number) {
    return s + this.visits.filter((v) => v.s < s).length * VISIT
  }
  private spot(u: number): { s: number; v?: Visit; t: number } {
    let n = 0
    for (const v of this.visits) {
      if (u < v.u0) break
      if (u <= v.u0 + VISIT) return { s: v.s, v, t: (u - v.u0) / VISIT }
      n++
    }
    return { s: u - n * VISIT, t: 0 }
  }

  /** The walk: along the path, into each scan facing the way you are going, and out again. */
  along(u: number): Pose {
    const { s, v, t } = this.spot(u)
    const path = this.cruise(s)
    if (!v) return path
    // Until the scan has arrived, wait in front of it.
    const e = smooth(0, 0.37, t) * (1 - smooth(0.69, 1, t)) * lerp(0.35, 1, this.open)
    if (!e) return path
    const goal = this.at(v.p, path.az - 0.38, (t - 0.53) / 0.34)
    const pose = mix(path, goal, e)
    // Which way round to turn is settled once per scan, or it could change its mind half way.
    const side = this.at(v.p, path.az - 0.38).az
    const d = turn(path.az, side)
    pose.az = path.az + (d + turn(side, goal.az)) * e
    if (REDUCED_MOTION) return pose
    // Not a straight push: rise over the small scene, turn towards it early, then sink into it.
    // Leaving, swing on the other way and climb out higher.
    const out = t > 0.53
    const arc = Math.sin(Math.PI * e)
    pose.pitch += arc * (out ? 0.26 : 0.18)
    pose.az += arc * (out ? -0.22 : 0.3) * (Math.sign(d) || 1) * (1 - 0.5 * smooth(1.2, 3, Math.abs(d)))
    return pose
  }

  private cruise(s: number): Pose {
    const { route, stops } = this.world
    const a = route.glide(s - 2500)
    const b = route.glide(s + 5500)
    const here = route.at(s)
    const g = route.glide(s)
    let near = 0
    let close = 0
    let px = 0
    let pz = 0
    let w = 0
    for (const p of stops) {
      const k = bell(p.s - s, 700)
      // Scenes at true size need a nearer look than enlarged miniatures.
      if (this.foot(p).metric) close = Math.max(close, bell(p.s - s, 450))
      near = Math.max(near, k)
      const ww = bell(p.s - s, 260)
      px += p.x * ww
      pz += p.z * ww
      w += ww
    }
    const pull = Math.min(1, w) * 0.85
    const x = lerp(here.x, g[0], 0.6)
    const z = lerp(here.z, g[1], 0.6)
    // Between scans that stand close together, stay low instead of climbing out every time.
    let crowd = 1
    for (const v of this.visits) crowd = Math.min(crowd, lerp(1, clamp((300 + v.gap * 1.6) / 1700, 0.2, 1), bell(v.s - s, 260)))
    return {
      x: w > 1e-6 ? lerp(x, px / w, pull) : x,
      z: w > 1e-6 ? lerp(z, pz / w, pull) : z,
      dist: Math.max(crowd, 0.2) * Math.exp(lerp(0, Math.log(0.36), close) + lerp(Math.log(this.aspect < 0.8 ? 9000 : 7000), Math.log(this.aspect < 0.8 ? 2300 : 1700), near)),
      az: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) + 0.38,
      pitch: lerp(0.29, 0.31, near),
      lift: 0,
    }
  }

  /** Inside a scan. `az` is the way the walk faces; `step` (-1..1) walks a little way through it. */
  private at(p: PlaceNode, az: number, step = 0): Pose {
    const f = this.foot(p)
    const k = clamp(step, -1, 1)
    const tall = this.aspect < 0.8
    const view = tall ? { ...p.view, ...p.view?.portrait } : p.view
    const [x, y, z] = view?.focus ?? [0, f.eye, 0]
    // A scene filmed all the way round is entered in walking direction and turned past; others keep their best side.
    const round = f.metric && p.display !== 'window'
    return {
      x: p.x + x, z: p.z + z,
      // Upright screens show a narrow strip: step back a little, and look wider (see update).
      dist: (tall ? (view?.distance ?? f.entry) * 1.12 : f.entry) * (1 - 0.14 * k),
      az: round ? az + k * 0.45 : (view?.azimuth ?? f.az ?? az) + k * 0.1,
      pitch: view?.pitch ?? 0.2,
      lift: y + (view?.focus ? this.base(p) - this.ground(p.x + x, p.z + z) : 0),
    }
  }

  // ---- actions
  private fly(to: () => Pose, done?: () => void, lead = 1) {
    const a = this.pose
    const b = to()
    const D = Math.max(a.dist, b.dist)
    const travel = Math.hypot(a.x - b.x, a.z - b.z) / D
    const dur = REDUCED_MOTION ? 0.001 : clamp(1.4 + 0.5 * Math.abs(Math.log(a.dist / b.dist)) + 0.9 * Math.log1p(travel), 1.4, 6.5)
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
  /** Goes on where the walk was when the page had to start afresh. */
  resume(u: number) {
    this.u = this.uGoal = clamp(u, 0, this.end)
    this.s = this.spot(this.u).s
    this.pose = this.along(this.u)
    this.goal = { ...this.pose }
    set({ mode: 'path' })
  }
  /** Where the camera will come down, or would if the walk began now: so that the land there is ready by then. */
  landing(): Pose | undefined {
    return get().mode === 'overview' ? this.along(this.u) : this.flight?.to()
  }
  toOverview() {
    if (get().mode === 'place') this.inside = 0
    set({ mode: 'overview', playing: false, active: undefined })
    this.fly(() => this.overview())
  }
  jump(s: number) {
    this.go(this.uOf(clamp(s, 0, this.world.route.length)))
  }
  /** Fly to a point of the walk. */
  private go(u: number) {
    this.u = this.uGoal = u
    set({ mode: 'path', playing: false, stagesOpen: false })
    this.fly(() => this.along(this.u))
  }
  /** Go to a scan as a stop on the walk, so scrolling on carries you out the other side. */
  visit(p: PlaceNode) {
    const v = this.visits.find((q) => q.p === p)
    if (v) this.go(v.u0 + VISIT * 0.5)
  }
  /** The next scan in the direction of travel, so it can be fetched before you get there. */
  ahead() {
    if (get().mode !== 'path' && get().mode !== 'overview') return
    const back = this.uGoal < this.u - 50
    const v = back ? [...this.visits].reverse().find((q) => q.u0 < this.u) : this.visits.find((q) => q.u0 + VISIT * 0.7 > this.u)
    return v && Math.abs(v.s - this.s) < 9000 ? v.p.id : undefined
  }
  /** The scan before or after where you are. */
  neighbour(dir: 1 | -1) {
    const at = this.uGoal - VISIT / 2
    return dir > 0 ? this.visits.find((v) => v.u0 > at + 60)?.p : [...this.visits].reverse().find((v) => v.u0 < at - 60)?.p
  }
  scrub(s: number) {
    this.move(this.uOf(clamp(s, 0, this.world.route.length)))
  }
  private move(u: number) {
    this.uGoal = clamp(u, 0, this.end)
    if (get().mode === 'path') return
    set({ mode: 'path' })
    this.u = this.uGoal
    this.fly(() => this.along(this.u))
  }
  walk(d: number) {
    this.move(this.uGoal + d)
  }
  togglePlay() {
    if (!get().ready) return set({ waiting: 'play' })
    const { playing, mode } = get()
    if (!playing && mode !== 'path') this.begin()
    if (this.u > this.end - 10) this.jump(0)
    set({ playing: !playing })
  }
  enter(p: PlaceNode) {
    const { mode } = get()
    if (mode !== 'place') this.back = { mode, pose: { ...this.pose } }
    set({ mode: 'place', active: p.id, playing: false })
    const az = this.pose.az
    this.fly(() => this.at(p, az))
  }
  /** Fly to a place that has nothing to enter yet. */
  look(p: PlaceNode) {
    this.free()
    this.fly(() => ({ x: p.x, z: p.z, dist: Math.min(this.goal.dist, 2600), az: this.goal.az, pitch: 0.45, lift: 0 }))
  }
  leave() {
    const v = this.visits.find((q) => q.p.id === get().active)
    // Reached on foot: step out ahead, where the walk goes on.
    if (get().mode === 'path' || !this.back || this.back.mode === 'path') {
      if (v) return this.go(v.u0 + VISIT)
    }
    const b = this.back
    set({ mode: b?.mode === 'place' || !b ? 'path' : b.mode })
    const active = get().active
    const release = () => get().mode !== 'place' && get().active === active && set({ active: undefined })
    // Auto-entered by zooming: step back far enough that it does not immediately pull you in again.
    this.fly(() => (b ? { ...b.pose, dist: Math.max(b.pose.dist, 420) } : this.along(this.u)), release)
  }
  toPath() {
    this.go(this.uGoal)
  }
  free() {
    const { mode } = get()
    if (mode === 'place') return
    // Looking around inside a scan does not take you off the walk.
    if (mode === 'path' && !this.flight && get().active && this.inside > 0.55) {
      this.back = { mode, pose: { ...this.pose } }
      this.goal = { ...this.pose }
      return set({ mode: 'place', playing: false })
    }
    if (mode !== 'free') set({ mode: 'free', playing: false })
    if (this.flight) {
      this.flight = undefined
      this.goal = { ...this.pose }
    }
  }

  // ---- direct manipulation
  orbit(dx: number, dy: number) {
    const inside = get().mode === 'place'
    if (inside && this.flight) return
    this.free()
    this.goal.az -= dx
    if (!inside && get().mode === 'free') set({ active: undefined })
    const p = inside ? this.world.byId.get(get().active!) : undefined
    // A window is only worth seeing from the side that was filmed.
    if (p?.display === 'window' && p.view?.azimuth !== undefined) this.goal.az = p.view.azimuth + clamp(turn(p.view.azimuth, this.goal.az), -1, 1)
    this.goal.pitch = clamp(this.goal.pitch + dy, inside ? -0.12 : 0.09, inside ? 1.35 : 1.5)
  }
  pan(dx: number, dy: number, h: number, fov: number) {
    if (get().mode === 'place') return this.orbit(dx * 0.006, dy * 0.006)
    this.free()
    if (this.placed()) return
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
      const f = this.foot(this.world.byId.get(get().active!)!)
      this.goal.dist = Math.max(f.entry * 0.18, this.goal.dist * factor)
      if (this.goal.dist > f.entry * 2.6) this.leave()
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
    // Zooming on into a capture carries you inside it.
    if (factor < 1 && this.goal.dist < 320) {
      const p = this.world.places
        .filter((q) => q.splat && !get().failed[q.id])
        .map((q) => ({ q, d: Math.hypot(q.x - this.goal.x, q.z - this.goal.z) }))
        .sort((a, b) => a.d - b.d)[0]
      if (p && p.d < 160) this.enter(p.q)
    }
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
    if (Math.abs(this.aspect - camera.aspect) > 0.01) {
      this.aspect = camera.aspect
      if (get().mode === 'overview' && !this.flight) this.pose = { ...(this.goal = this.overview()) }
    }
    const { mode, playing } = get()
    if (playing && !this.flight) {
      const { s, v, t } = this.spot(this.uGoal)
      let k = 0
      for (const q of this.visits) k = Math.max(k, bell(q.s - s, 420))
      // Wait at the door for a scan that is still loading.
      const wait = v && t > 0.3 && t < 0.5 && this.open < 0.9 && !get().failed[v.p.id]
      this.uGoal = Math.min(this.end, this.uGoal + (wait ? 0 : v ? VISIT / 11 : lerp(1900, 420, k)) * dt)
      if (this.uGoal >= this.end) set({ playing: false })
    }
    const s0 = this.s
    this.u = lerp(this.uGoal, this.u, Math.exp(-dt * (playing ? 6 : 3.2)))
    const spot = this.spot(this.u)
    this.s = spot.s
    walk.on = mode === 'path'
    if (mode === 'path') {
      const p = spot.v?.p
      this.open = p ? lerp(clamp((this.formed(p) - 0.25) / 0.5, 0, 1), this.open, Math.exp(-dt * 2.5)) : 0
      const id = p && spot.t > 0.1 && spot.t < 0.94 && !get().failed[p.id] ? p.id : undefined
      if (id !== get().active && (id || !this.flight || this.inside < 0.05)) set({ active: id })
    }
    this.speed = lerp(Math.abs(this.s - s0) / Math.max(dt, 1e-3), this.speed, 0.85)

    if (this.flight) {
      const f = this.flight
      f.t = Math.min(1, f.t + dt / f.dur)
      const e = ease(f.t ** f.lead)
      const a = f.from
      const b = f.to()
      const far = Math.hypot(a.x - b.x, a.z - b.z)
      // Long hops rise first so the land in between is seen, then come down.
      const top = Math.max(a.dist, b.dist)
      const hop = Math.max(0, Math.log((far * 0.75) / top)) * 4 * e * (1 - e)
      this.pose = mix(a, b, e, hop)
      this.goal = { ...this.pose }
      if (f.t >= 1) {
        this.flight = undefined
        f.done?.()
      }
    } else {
      if (mode === 'path') this.goal = this.along(this.u)
      const k = REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * (mode === 'path' ? 2.4 : 9))
      const p = this.pose
      const g = this.goal
      p.x = lerp(p.x, g.x, k)
      p.z = lerp(p.z, g.z, k)
      p.dist = Math.exp(lerp(Math.log(p.dist), Math.log(g.dist), k))
      p.az += turn(p.az, g.az) * k
      p.pitch = lerp(p.pitch, g.pitch, k)
      p.lift = lerp(p.lift, g.lift, k)
    }

    const p = this.pose
    const act = get().active
    const foot = act ? this.foot(this.world.byId.get(act)!) : undefined
    const entry = foot?.entry ?? 1
    // How far "inside" follows distance alone, so diving in and backing out are the same motion.
    this.inside = act ? 1 - clamp((Math.log(p.dist) - Math.log(entry * 1.7)) / Math.log(22), 0, 1) : 0

    this.lens = REDUCED_MOTION ? this.inside : lerp(this.inside, this.lens, Math.exp(-dt * 4))

    // The land gives way only once there is a scan to take its place.
    this.taken = foot && !foot.metric ? this.inside * clamp((this.formed(this.world.byId.get(act!)!) - 0.2) / 0.5, 0, 1) : 0
    const ex = exagAt(p.dist)
    const grow = foot ? enlarge(foot, p.dist) : 1
    const y = ground(p.x, p.z) * ex + p.lift * grow
    const c = Math.cos(p.pitch)
    const cx = p.x + Math.sin(p.az) * c * p.dist
    const cz = p.z + Math.cos(p.az) * c * p.dist
    let cy = y + Math.sin(p.pitch) * p.dist
    const floor = ground(cx, cz) * ex + p.dist * 0.035
    cy = Math.max(cy, lerp(floor, y - p.lift * 0.75, this.taken > 0.5 ? 1 : 0))
    camera.position.set(cx - origin.x, cy, cz - origin.z)
    camera.up.set(0, 1, 0)
    camera.lookAt(p.x - origin.x, y + p.dist * 0.05 * (mode === 'path' ? 1 - this.lens : 0), p.z - origin.z)
    // On upright screens the words fill the lower half, so the subject moves up, and the view widens.
    const tall = camera.aspect < 0.8 ? smooth(0, 1, this.lens) : 0
    camera.fov = lerp(42, 56, tall)
    if (tall) camera.setViewOffset(camera.aspect * 1000, 1000, 0, 170 * tall, camera.aspect * 1000, 1000)
    else if (camera.view?.enabled) camera.clearViewOffset()
    camera.near = clamp(p.dist * 0.02, 0.04, 3000)
    camera.far = Math.max(90000, p.dist * 3.2)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return ex
  }

  zoomLevel = () => (Math.log(MAX) - Math.log(this.pose.dist)) / (Math.log(MAX) - Math.log(MIN))
}
