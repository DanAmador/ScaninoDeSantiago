import * as THREE from 'three'
import { REDUCED_MOTION } from '../../config'
import { get } from '../../store'
import { pathOf } from '../../world/setup'
import { ground, here, site } from '../frame'
import { now, tell } from '../state'
import { eyeFrom } from '../handles/look'
import { arrive } from '../world'
import type { Stand } from './body'
import { body } from './move'
import * as scan from './scan'

// From the visitor's camera to the free one and back, without the picture jumping.

/** Where the drawn camera stands, in metres from the place. */
export function drawn(): Stand {
  const { cam, stage } = site
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(cam!.quaternion)
  const ahead = cam!.getWorldDirection(new THREE.Vector3())
  return {
    at: ground.worldToLocal(cam!.position.clone()),
    az: Math.atan2(-across.z, across.x),
    pitch: -Math.asin(THREE.MathUtils.clamp(ahead.y, -1, 1)),
    dist: stage!.rig.pose.dist / ground.scale.x,
  }
}

/** The hand takes the camera, exactly where it is. False where it may not: in a photo, as a visitor, or on the way from the map. */
export function take(sure = false) {
  const { camera, guest } = now()
  const { stage, cam } = site
  if (!stage || !cam || !here() || camera === 'photo') return false
  if (camera === 'free') return true
  if (!sure && (guest || !get().ready)) return false
  const s = drawn()
  const { mid, size } = scan.scope_()
  const { rig } = stage
  if (!sure && rig['flight'] && s.at.distanceTo(mid) > size * 9) return false
  // The rig comes to rest in the scan, so that land and light are those of the place.
  const f = rig['flight']
  if (f) {
    f.t = 1
    f.done = undefined
  }
  rig['run'] = undefined
  body.set(s)
  tell({ camera: 'free', guest: false })
  return true
}

let melt: { at: THREE.Vector3; turn: THREE.Quaternion; t: number } | undefined
/** The site's camera takes over from someone who stands here: as near to it as visitors can come. */
export function visitor(eye: THREE.Vector3) {
  const p = here()
  const { stage, cam } = site
  if (!p || !stage || !cam) return
  const { rig } = stage
  if (!REDUCED_MOTION) melt = { at: ground.worldToLocal(cam.position.clone()), turn: cam.quaternion.clone(), t: 0 }
  if (pathOf(p.scene)) return arrive(p)
  const a = rig['at'](p, rig.berth(p).az)
  const v = eye.clone().sub(eyeFrom(p, a).look)
  const { near, far, yaw: most, pitch } = rig.bounds(p)
  const dist = Math.max(0.1, v.length())
  let az = Math.atan2(v.x, v.z)
  if (most && most[1] < Math.PI) az = most[0] + THREE.MathUtils.clamp(Math.atan2(Math.sin(az - most[0]), Math.cos(az - most[0])), -most[1], most[1])
  rig['flight'] = rig['run'] = rig['step'] = undefined
  rig.pose = {
    ...a,
    az,
    pitch: THREE.MathUtils.clamp(Math.asin(v.y / dist), pitch[0], pitch[1]),
    dist: THREE.MathUtils.clamp(dist, near, far),
  }
  rig.goal = { ...rig.pose }
}
/** Once per frame while the visitor's camera is on: what is left of the change from the free one. */
export function glide(dt: number, cam: THREE.PerspectiveCamera) {
  if (!melt) return
  melt.t = Math.min(1, melt.t + dt / 0.6)
  const k = melt.t * melt.t * (3 - 2 * melt.t)
  cam.position.copy(ground.localToWorld(melt.at.clone()).lerp(cam.position, k))
  cam.quaternion.copy(melt.turn.clone().slerp(cam.quaternion, k))
  cam.updateMatrixWorld()
  if (melt.t === 1) melt = undefined
}
export const solid = () => void (melt = undefined)
