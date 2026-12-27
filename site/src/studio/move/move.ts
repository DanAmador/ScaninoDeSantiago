import * as THREE from 'three'
import { create } from 'zustand'
import { REDUCED_MOTION } from '../../config'
import { ground, here, site } from '../frame'
import * as photos from '../photos'
import { now, running, tell } from '../state'
import { fitted } from '../handles/glass'
import { Body, type Stand, back, middleOf } from './body'
import { grip } from './grip'
import { drawn, solid, take } from './handover'
import * as scan from './scan'

// The free camera: body.ts moves it, grip.ts is the hand, scan.ts says what is under it. Everything of "Move freely" and the
// view buttons comes together here.

export const body = new Body()
body.still = REDUCED_MOTION
let hand: ReturnType<typeof grip> | undefined
export const holding = () => hand

// ---- views to go back to
/** How many there are. */
export const useViews = create(() => ({ back: 0 }))
let past: Stand[] = []
const count = () => useViews.setState({ back: past.length })
const alike = (a: Stand, b: Stand) => a.at.distanceTo(b.at) < 0.01 * a.dist && Math.abs(a.az - b.az) < 0.01 && Math.abs(a.pitch - b.pitch) < 0.01
/** Before a jump. */
export function remember() {
  const { camera } = now()
  if (!here() || !site.cam || camera === 'photo') return
  const s = camera === 'free' ? body.bound() : drawn()
  if (past.length && alike(past[past.length - 1], s)) return
  past.push(s)
  if (past.length > 30) past.shift()
  count()
}
export function last() {
  const s = past.pop()
  count()
  if (s && free()) go(s)
}

/** Where one stands, to come back to later. It moves along when the scan is moved. */
export function keep(): Stand {
  const s = now().camera === 'free' ? body.bound() : drawn()
  past.unshift(s)
  return s
}
export function backTo(s: Stand) {
  past = past.filter((q) => q !== s)
  count()
  if (free()) go(s, true)
}

// ---- views of the whole place
const free = () => {
  if (now().camera === 'photo') photos.leave('free')
  return take(true)
}
function go(s: Stand, exact = false) {
  hand?.forget()
  body.fly(s, undefined, exact)
}
/** Told when a view of the whole place is chosen: all of it, from above, a side. */
export const jumps = new Set<() => void>()
const jump = (s: () => Stand) => {
  remember()
  if (free()) go(s())
}
/** Flies there, with the way back kept. */
export const jumpTo = (eye: THREE.Vector3, at: THREE.Vector3) => jump(() => body.facing(eye, at))
/** Far enough to have all of it in the picture, from this side. */
function around(az: number, pitch: number, near = 1): Stand {
  const { mid, size } = scan.scope_()
  const { cam } = site
  const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam!.fov / 2)) * Math.min(1, cam!.aspect))
  const dist = ((size * 1.05) / Math.sin(half)) * near
  return { at: mid.clone().addScaledVector(back(az, pitch), dist), az, pitch, dist }
}
/** A ball in the picture, from the side one is on. For handles that lie outside of the scan. */
/** The part of the picture that no panel covers (on phones one lies over the lower half): how much of it, and where its middle is, -1 to 1. */
export function clear() {
  const g = site.gl!.domElement.getBoundingClientRect()
  // On phones the small picture lies across the top.
  const [top, end] = matchMedia('(max-width: 800px)').matches ? [Math.max(70, (document.querySelector('.peek')?.getBoundingClientRect().bottom ?? 0) + 6 - g.top), Math.min(g.bottom, innerHeight * 0.55 - 62) - g.top] : [0, g.height]
  return { free: (end - top) / g.height, up: 1 - (top + end) / g.height }
}
export const frameBall = (at: THREE.Vector3, r: number) => jump(() => {
  const { cam } = site
  const { free, up } = clear()
  const t = Math.tan(THREE.MathUtils.degToRad(cam!.fov / 2))
  const dist = (r * 1.12) / Math.sin(Math.atan(t * Math.min(free, cam!.aspect)))
  const pitch = Math.min(1.1, Math.max(0.45, body.pitch))
  const b = back(body.az, pitch)
  const over = new THREE.Vector3(-Math.sin(body.az) * Math.sin(pitch), Math.cos(pitch), -Math.cos(body.az) * Math.sin(pitch))
  return { at: at.clone().addScaledVector(b, dist).addScaledVector(over, -up * t * dist), az: body.az, pitch, dist }
})
const over = (s: () => Stand) => {
  for (const f of jumps) f()
  jump(s)
}
/** All of it, from the side one is on. */
export const whole = () => over(() => around(body.az, Math.min(1.1, Math.max(0.55, body.pitch))))
/** North is at the top, as on the map. */
export const above = () => over(() => around(0, 1.5))
export const SIDES: [string, string, number][] = [['N', 'north', Math.PI], ['E', 'east', Math.PI / 2], ['S', 'south', 0], ['W', 'west', -Math.PI / 2]]
export const side = (az: number) => over(() => around(az, 0.42, 0.72))
/** What a visitor sees first. */
export function front() {
  const p = here()
  const { stage } = site
  if (!p || !stage) return
  jump(() => {
    const { rig, splats, terrain } = stage
    const a = rig['at'](p, rig.berth(p).az)
    const to = new THREE.Vector3(a.x - p.x, a.lift - splats.base(p) + terrain.height(a.x, a.z), a.z - p.z)
    return { at: to.addScaledVector(back(a.az, a.pitch), a.dist), az: a.az, pitch: a.pitch, dist: a.dist }
  })
}

// ---- what camera.ts needs
export const stands = () => ({ eye: body.at.clone(), look: middleOf(body) })
/** The hand forgets its spots, because the camera is somewhere else now. */
export const forget = () => hand?.forget()
export function nudge(d: THREE.Vector3) {
  body.shift(d)
  hand?.shift(d)
  for (const s of past) s.at.add(d)
}
export function hands(el: HTMLElement) {
  const own = (hand = grip(el, body, {
    take,
    own: () => !!here() && now().camera === 'free',
    press: (e) => photos.press(e),
    whole,
    sync: () => now().camera === 'free' && put(site.cam!),
    jump: remember,
  }))
  return () => {
    own.off()
    if (hand === own) hand = undefined
  }
}

/** The drawn camera goes where the body is. The raised picture on upright screens stays that of the site, the lens comes from glass.ts. */
function put(cam: THREE.PerspectiveCamera) {
  cam.near = Math.min(2, Math.max(0.05, body.dist * 0.01))
  cam.far = 90000
  cam.updateProjectionMatrix()
  cam.position.copy(ground.localToWorld(body.at.clone()))
  cam.quaternion.copy(body.quaternion)
  cam.updateMatrixWorld()
}
let of: string | undefined
let since: string | undefined
/** Once per frame, after the rig. */
export function wake(dt: number, cam: THREE.PerspectiveCamera, camera: 'visitor' | 'free' | 'photo') {
  const { id, guest } = now()
  if (id !== of) {
    of = id
    scan.forget()
    hand?.forget()
    body.rest()
    solid()
    past = []
    count()
    if (guest) tell({ guest: false })
  }
  scan.fresh()
  scan.follow(!hand?.busy)
  // Whatever still ran belongs to the free camera only.
  if (camera !== since) {
    if (since === 'free') body.rest()
    since = camera
  }
  fitted(cam, dt)
  if (camera !== 'photo') body.lens.copy(cam.projectionMatrixInverse)
  if (camera === 'free') {
    const { mid, size } = scan.scope_()
    Object.assign(body.place, { mid, size, near: Math.min(5, Math.max(0.35, size * 0.03)), far: Math.max(size * 9, running.far), floor: scan.floor, wall: scan.wall, tight: scan.tight })
    hand?.step(dt)
    body.step(dt)
    put(cam)
  }
  hand?.after(cam, ground.matrixWorld)
}
