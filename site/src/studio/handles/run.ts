import * as THREE from 'three'
import { create } from 'zustand'
import { REDUCED_MOTION } from '../../config'
import { get, set } from '../../store'
import { type Pose, airtime, ease, mix } from '../../world/rig'
import { coming, pathOf } from '../../world/setup'
import { risen } from '../../world/splats'
import { haste } from '../../world/way'
import { here, live, site } from '../frame'
import type { Stand } from '../move/body'
import { take } from '../move/handover'
import { backTo, body, frameBall, keep } from '../move/move'
import * as scan from '../move/scan'
import { now, running, tell } from '../state'
import { after } from '../world'
import { type Seg, camera, moving, scenery } from './kinds'
import { stir } from './stage'
import { type Ctx, comes, eyeFrom } from './look'
import { is } from './store'

// The way in and out, as visitors see it. The site's own rig is asked for its picture at every moment, with the same delays as
// on the walk, and the answers are kept as a film. Playing, scrubbing and the curve in the scene all read from it.

export interface Frame {
  u: number
  /** Metres of path past the place. */
  ds: number
  pose: Pose
  /** How much of the scan stands. */
  form: number
  mode: 'path' | 'place'
  part: string
}
const RATE = 30
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** How the site's camera follows where it wants to be, number by number (rig.update). */
const nearer = (p: Pose, g: Pose, k: number): Pose => ({
  x: lerp(p.x, g.x, k), z: lerp(p.z, g.z, k), dist: Math.exp(lerp(Math.log(p.dist), Math.log(g.dist), k)),
  az: p.az + Math.atan2(Math.sin(g.az - p.az), Math.cos(g.az - p.az)) * k, pitch: lerp(p.pitch, g.pitch, k), lift: lerp(p.lift, g.lift, k),
})
/** Plays the walk past this place once, without drawing. */
export function shoot(c: Ctx): Frame[] {
  const { rig } = site.stage!
  const { way } = rig
  const i = way.stops.findIndex((q) => q.p === c.p)
  const v = way.stops[i]
  if (!v) return []
  const n = comes(c)
  const last = way.stops[i - 1]
  const next = way.stops[i + 1]
  const start = Math.max(0, way.of(Math.max(0, v.s - n.from - 250)), last ? last.u1 + 1 : 0)
  const most = next ? next.u0 - 1 : way.end
  const end = Math.min(most, Math.max(v.u1 + 1, way.of(Math.min(c.world.route.length, v.s + n.gone + 250))))
  const { scene } = c.p
  const full = rig.full(c.p)
  const seconds = scene?.come?.seconds
  const track = pathOf(scene)
  const out: Frame[] = []
  let [goal, u, form] = [start, start, 0]
  const dt = 1 / RATE
  let now_ = way.look(u)
  let pose = { ...now_.pose }
  const put = (part: string, mode: Frame['mode'], p: Pose, ds: number) => void out.push({ u, ds, pose: { ...p }, form: mode === 'place' ? (form = 1) : form, mode, part })
  const walk = (until: number) => {
    // At the end it goes on until nothing is left.
    for (let k = 0; k < RATE * 90 && u < most - 1 && (u < until - 1 || (until === end && form > 0.005)); k++) {
      goal = Math.min(rig.end, goal + rig.pace(goal, now_.near) * dt)
      const step = haste(now_) * dt
      u += clamp((goal - u) * (1 - Math.exp(-dt * 6)), -step, step)
      now_ = way.look(u)
      pose = nearer(pose, now_.pose, REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 7))
      const ds = now_.s - c.p.s
      const up = coming(scene, ds) ?? risen(full, pose.dist, Math.hypot(c.p.x - pose.x, c.p.z - pose.z))
      form = seconds ? (up > form ? Math.min(up, form + dt / seconds) : Math.max(up, form - dt / seconds)) : up
      const by = now_.by === v ? now_.near : 0
      const part = now_.stop === v ? 'Arrival view' : u < v.u0 ? (form <= 0.01 ? 'On the path' : by > 0.35 ? 'Coming down to it' : form < 0.99 ? 'It begins to appear' : 'It stands whole') : form <= 0.01 ? 'Gone' : form < 0.99 ? 'It goes again' : 'Going on'
      put(part, 'path', pose, ds)
    }
  }
  const fly = (to: () => Pose, mode: Frame['mode'], part: string) => {
    const a = { ...pose }
    const b = to()
    const D = Math.max(a.dist, b.dist)
    const far = Math.hypot(a.x - b.x, a.z - b.z)
    const dur = airtime(a, b)
    for (let t = dt; ; t += dt) {
      const e = ease(Math.min(1, t / dur))
      pose = mix(a, b, e, Math.max(0, Math.log((far * 0.9) / D)) * 4 * e * (1 - e))
      put(part, mode, pose, 0)
      if (t >= dur) return
    }
  }
  put('On the path', 'path', pose, now_.s - c.p.s)
  // Half way through the stay a visitor presses the place, looks at it closely, and goes on.
  walk((v.u0 + v.u1) / 2)
  const close = (run = 0) => rig['at'](c.p, v.pose.az, run)
  fly(() => close(), 'place', 'Pressed: on to the closer view')
  if (track && !REDUCED_MOTION) {
    for (let t = 0; t <= track.seconds; t += dt) put('Camera path', 'place', (pose = close(t / track.seconds)), 0)
  } else for (let k = 0; k < RATE * 3; k++) put('Closer view', 'place', pose, 0)
  u = goal = (v.u0 + v.u1) / 2
  now_ = way.look(u)
  fly(() => way.look(u).pose, 'path', 'Back to the path')
  walk(end)
  return out
}
let film: { key: string; frames: Frame[]; eyes: THREE.Vector3[]; looks: THREE.Vector3[] } | undefined
/** The film for the settings in force. While a handle is dragged the old one stays. */
export function reel(c: Ctx) {
  const { rig } = site.stage!
  const key = JSON.stringify([c.id, c.p.s, c.p.x, c.p.z, c.e.view, c.e.scene?.walk, c.e.scene?.come, c.e.scene?.path, c.e.scene?.move, c.e.scene?.shift, c.e.scene?.clean?.reach, c.e.scene?.clean?.middle, c.e.scene?.limits?.yaw, rig.way.aspect, scan.ready(), Math.round(site.stage!.splats.base(c.p))])
  if (film?.key !== key && !(film && is().dragging && film.key.startsWith(JSON.stringify([c.id]).slice(0, -1)))) {
    const frames = shoot(c)
    const v = frames.map((f) => eyeFrom(c.p, f.pose, f.mode === 'path'))
    film = { key, frames, eyes: v.map((q) => q.eye), looks: v.map((q) => q.look) }
    useRun.setState({ total: frames.length / RATE, parts: parts(frames) })
  }
  return film!
}
const parts = (frames: Frame[]) => frames.flatMap((f, i) => (i && frames[i - 1].part === f.part ? [] : [{ t: i / RATE, name: f.part }]))
/** The way of the camera, with a small camera on it every few seconds. */
const plain = scenery.get('way')
scenery.set('way', (c) => {
  const out: Seg[] = plain?.(c) ?? []
  if (!c.drone) return out
  const { eyes, looks } = reel(c)
  if (!eyes.length) return out
  out.push({ pts: eyes.filter((_, i) => i % 5 === 0) })
  const every = Math.max(1, Math.floor(eyes.length / 14))
  for (let i = 0; i < eyes.length; i += every) out.push(...camera(eyes[i], looks[i], eyes[i].distanceTo(looks[i]) * 0.02, site.cam!.aspect < 0.8))
  return out
})

// ---- playing it
export const useRun = create<{ on: boolean; t: number; total: number; playing: boolean; through: boolean; parts: { t: number; name: string }[] }>(() => ({ on: false, t: 0, total: 0, playing: false, through: false, parts: [] }))
const run = useRun.getState
const say = useRun.setState
/** Where the camera of the film is now, for its sign in the scene. */
export const spot = new THREE.Vector3()
useRun.subscribe((a, b) => { if (a.on !== b.on || a.through !== b.through) { moving.at = a.on && !a.through ? spot : undefined; stir() } })
let kept: { id: string; stand: Stand; mode: ReturnType<typeof get>['mode']; active?: string; u: number; goal: number; pose: Pose; aim: Pose; back: unknown } | undefined
/** Can it be shown here? A place that is not on the walk has no way in. */
export const possible = () => !!site.stage && !!here() && !!site.stage.rig.stopOf(here())

export function start(c: Ctx, through = false) {
  const { rig } = site.stage!
  if (run().on || !reel(c).frames.length) return
  if (now().camera === 'photo') return
  const flight = rig['flight']
  if (flight) flight.t = 1
  kept = { id: c.id, stand: keep(), mode: get().mode, active: get().active, u: rig.u, goal: rig.uGoal, pose: { ...rig.pose }, aim: { ...rig.goal }, back: rig['back'] }
  running.on = true
  running.far = Math.max(...reel(c).eyes.filter((_, i) => i % 30 === 0).map((e) => e.length())) * 3
  rig.led = () => at(run().t).pose
  say({ on: true, t: 0, playing: false, through })
  seen(through)
  put(at(0))
  if (!through) outside(c)
  soon = true
}
/** It plays by itself once the camera has come to where it can be seen. */
let soon = false
/** Far enough out that the way of the camera around the scan is in the picture. What lies further off is named at the edge. */
function outside(c: Ctx) {
  const { frames, eyes } = reel(c)
  const near = eyes.filter((e, i) => frames[i].form > 0.01 && e.distanceTo(c.mid) < c.size * 3.5)
  const ball = new THREE.Box3().setFromPoints([...near, c.mid.clone().addScalar(c.size * 0.8), c.mid.clone().addScalar(-c.size * 0.8)]).getBoundingSphere(new THREE.Sphere())
  frameBall(ball.center, ball.radius)
}
/** Through the eyes of a visitor, or from where one stands. */
export function seen(through: boolean) {
  say({ through })
  if (through) tell({ camera: 'visitor', guest: false })
  else take(true)
}
function at(t: number): Frame {
  const { frames } = film!
  const k = clamp(t * RATE, 0, frames.length - 1)
  const i = Math.floor(k)
  const [a, b] = [frames[i], frames[Math.min(i + 1, frames.length - 1)]]
  return i === k ? a : { ...a, pose: mix(a.pose, b.pose, k - i), form: lerp(a.form, b.form, k - i) }
}
function put(f: Frame) {
  const { rig } = site.stage!
  rig.u = rig.uGoal = f.u
  const p = here()!
  if (get().mode !== f.mode || (f.mode === 'place' && get().active !== p.id)) set({ mode: f.mode, playing: false, ...(f.mode === 'place' && { active: p.id }) })
  spot.copy(eyeFrom(p, f.pose, f.mode === 'path').eye)
  const l = live()
  if (!l) return
  l.form = l.held = 1
  l.slow = f.form
}
export function scrub(t: number) {
  soon = false
  say({ t: clamp(t, 0, run().total), playing: false })
}
export function play() {
  const q = run()
  soon = false
  say({ playing: !q.playing, ...(!q.playing && q.t > q.total - 0.1 && { t: 0 }) })
}
export function stop() {
  if (!run().on) return
  soon = false
  say({ on: false, playing: false })
  running.on = false
  running.far = 0
  const { stage } = site
  if (!stage || !kept) return
  const { rig } = stage
  rig.led = undefined
  if (here()?.id === kept.id) {
    if (now().camera === 'visitor') take(true)
    rig.u = rig.uGoal = kept.goal
    rig['back'] = kept.back as (typeof rig)['back']
    rig.pose = { ...kept.pose }
    rig.goal = { ...kept.aim }
    set({ mode: 'place', active: here()!.id, playing: false })
    const l = live()
    if (l) l.slow = l.land = 1
    // One stands again where one stood before.
    if (now().camera !== 'photo') backTo(kept.stand)
  }
  kept = undefined
}
after.add((dt) => {
  const q = run()
  if (!q.on) return
  if (!film) return stop()
  // The hand on the picture leaves the eyes of the visitor.
  if (q.through && now().camera !== 'visitor') say({ through: false })
  if (soon && !(now().camera === 'free' && body.moving)) { soon = false; return say({ playing: true }) }
  let { t } = q
  if (q.playing) {
    t = Math.min(q.total, t + Math.min(dt, 0.1))
    say({ t, playing: t < q.total })
  }
  put(at(t))
})
/** What is happening now, in words. */
export const part = (t: number) => { let name = ''; for (const p of run().parts) if (p.t <= t + 1e-3) name = p.name; return name }
