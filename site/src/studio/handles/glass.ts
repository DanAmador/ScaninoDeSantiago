import type * as THREE from 'three'
import type { Vec3 } from '../../journey'
import { USUAL, angle, between, open } from '../../world/film'
import { lens } from '../../world/way'
import { lookFrom } from '../camera'
import { here, site } from '../frame'
import { body } from '../move/move'
import { now } from '../state'
import type { Track } from './simple'

// The lens of the free camera: the usual one, or that of the path while one goes along it or looks through one of its dots.

export interface Through { lens: number; blur: number; fog: number; dist: number; eye?: THREE.Vector3; of: string }
let through: Through | undefined
let shown: number | undefined

/** The lens in front of the camera, as on a wide screen. */
export const held = () => shown ?? USUAL
/** The picture is that of a path from now on, until somebody turns away or `drop()`. eye: a dot, which holds only while one stands there. */
export const hold = (q?: { lens?: number; blur?: number; fog?: number }, dist = 1, eye?: THREE.Vector3) => { const p = here(); through = q && p && { lens: q.lens ?? USUAL, blur: q.blur ?? 0, fog: q.fog ?? 0, dist, eye, of: p.id } }
/** Goes to a dot of the path and looks through its lens. */
export function lookThrough(eye: Vec3, look: Vec3, q: { lens: number; blur: number; fog?: number }) {
  lookFrom(eye, look)
  const { eye: at, look: to } = { eye: body.at.clone(), look }
  hold(q, Math.hypot(...to.map((v, k) => v - eye[k])), at)
}

/** Once per frame, before the free camera is placed (move.ts). Lets go of the lens slowly: a jump would look as if one had moved. */
export function fitted(cam: THREE.PerspectiveCamera, dt: number) {
  const { rig } = site.stage!
  if (now().camera !== 'free') { through = undefined; shown = rig.pose.lens; return }
  if (through && (through.of !== now().id || (through.eye && through.eye.distanceTo(body.at) > 0.02 * through.dist))) through = undefined
  const to = through?.lens ?? USUAL
  shown = through ? to : between(shown ?? USUAL, to, 1 - Math.exp(-6 * dt))
  if (Math.abs(open(shown) - open(USUAL)) < 1e-3) shown = undefined
  cam.fov = lens(cam.aspect < 0.8, 1, shown)
  cam.updateProjectionMatrix()
  rig.focus = through ? rig['sharp']({ ...rig.pose, dist: through.dist, lens: through.lens, blur: through.blur, fog: through.fog }, here()) : { ...rig.focus, blur: 0, film: 0, fog: rig.focus.fog * Math.exp(-6 * dt) }
}

/** The lists of a path stay in step with its dots: one more after the i-th, or without it. */
export function grown(t: Track, i: number): Track {
  const half = (a: number, b: number) => Math.round((a + b) * 50) / 100
  const mid = (v: number[], f: (a: number, b: number) => number) => [...v.slice(0, i + 1), f(v[i], v[i + 1]), ...v.slice(i + 1)]
  return { ...t, ...(Array.isArray(t.lens) && { lens: mid(t.lens, (a, b) => Math.round(angle((open(a) + open(b)) / 2) * 10) / 10) }), ...(Array.isArray(t.blur) && { blur: mid(t.blur, half) }), ...(Array.isArray(t.fog) && { fog: mid(t.fog, half) }) }
}
export const shrunk = (t: Track, i: number): Track => ({ ...t, ...(Array.isArray(t.lens) && { lens: t.lens.filter((_, k) => k !== i) }), ...(Array.isArray(t.blur) && { blur: t.blur.filter((_, k) => k !== i) }), ...(Array.isArray(t.fog) && { fog: t.fog.filter((_, k) => k !== i) }) })
