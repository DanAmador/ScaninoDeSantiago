import * as THREE from 'three'
import { REDUCED_MOTION } from '../../config'
import type { PlaceNode } from '../../journey'
import { GLSL, U } from '../shared'
import type { Seat } from '../seats'
import { type Walker as Whereabouts, smooth } from '../way'
import { Shade, card } from './paint'
import { Drone, POSES, type Pose, Walker, alive, gaze, mix, outfit, rise, risen, step, stride, walk } from './walker'

export type Dan = Whereabouts & { place: PlaceNode; seat?: Seat; /** The land already has the shape of the scan's own ground, and he stands this many metres above it. */ firm?: number }
/** Metres from the eye at which a man on a path can still be made out. Further off he is a light. */
const SEEN = [260, 110]
const PACE = 1.25
/** Steps per second at which legs still look like legs. The walk is told faster than it was walked. */
const QUICK = 1.5
const UP = new THREE.Vector3(0, 1, 0)

/** Dan on his walk: leads the way, turns aside to where he really sat, sends up the drone, and walks on.
 *  Where he is comes from the walk (way.ts); here is only how he moves there. */
export class Companion {
  readonly group = new THREE.Group()
  /** How much of him is there, 0 to 1. */
  shown = 0
  /** Where he stands, relative to the rendering origin. */
  readonly feet = new THREE.Vector3()
  private body = new THREE.Group()
  private paint = card(GLSL, U)
  private metal = card(GLSL, U)
  private him = new Walker(this.paint)
  private shade = new Shade(this.him.rods, GLSL, U)
  private drone = new Drone(this.metal)
  private last?: { x: number; z: number }
  private way = 0
  private moving = 0
  /** 1 going on, -1 going back. */
  private facing = 1
  private turnedBy = 0
  private dressed = ''
  private hidden = 0

  constructor() {
    this.body.add(this.him.mesh, this.shade.mesh)
    this.shade.mesh.renderOrder = 3
    this.group.add(this.body, this.drone.mesh)
    this.group.visible = false
    for (const m of [this.him.mesh, this.drone.mesh]) m.renderOrder = 1
  }

  /** `base`: height of the ground his seat was measured from. */
  update(dt: number, dan: Dan, origin: { x: number; z: number }, eye: THREE.Vector3, height: (x: number, z: number) => number, base: number, watched: boolean, aside = false) {
    const { seat } = dan
    const land = height(dan.x, dan.z)
    // At his seat the scan is the ground.
    const up = seat ? smooth(4, 0.6, Math.hypot(dan.x - dan.place.x - seat.feet[0], dan.z - dan.place.z - seat.feet[2])) : 0
    const y = (land + (up ? up * (base + seat!.feet[1] - land) : dan.turned * (dan.firm ?? dan.place.stand?.foot ?? 0) * (dan.firm === undefined ? dan.place.scene?.shift?.size ?? 1 : 1))) * U.uExag.value
    this.feet.set(dan.x - origin.x, y, dan.z - origin.z)
    // Always as tall as he is: he is the measure of everything around him.
    const want = smooth(SEEN[0], SEEN[1], eye.distanceTo(this.feet)) * (1 - (dan.away ?? 0))
    this.shown = REDUCED_MOTION ? want : this.shown + (want - this.shown) * (1 - Math.exp(-dt * 6))
    this.group.visible = this.shown > 0.01
    if (!this.group.visible) return void (this.last = undefined)
    if (this.dressed !== dan.place.id) {
      this.dressed = dan.place.id
      // Only the shadows' names know the number of the clip.
      this.him.dress(outfit(new Date(dan.place.when).toISOString(), dan.place.id.slice(-4)))
    }
    let went = this.last ? Math.hypot(dan.x - this.last.x, dan.z - this.last.z) : 0
    if (went > 200) went = 0
    // Going back along the path he turns round, except on the few steps to his seat.
    if (this.last && went > 0.002 && dan.turned === 0) {
      const ahead = (dan.x - this.last.x) * Math.sin(dan.yaw) + (dan.z - this.last.z) * Math.cos(dan.yaw)
      if (Math.abs(ahead) > 0.3 * went) this.facing = Math.sign(ahead)
    }
    this.last = { x: dan.x, z: dan.z }
    const pace = went / Math.max(dt, 1e-3)
    this.moving += (smooth(0.05, 0.5, pace) - this.moving) * (1 - Math.exp(-dt * (pace > 0.3 ? 12 : 5)))
    this.way += Math.min(went, QUICK * stride(PACE) * dt)
    this.turnedBy += ((dan.turned ? 0 : this.facing < 0 ? Math.PI : 0) - this.turnedBy) * (REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 7))

    const still = REDUCED_MOTION ? 0 : 1
    let pose: Pose = mix(POSES.stand, walk(this.way, PACE, 'straps'), REDUCED_MOTION ? 0 : this.moving)
    if (dan.turned > 0) pose = step(pose, risen(POSES.bench), dan.turned)
    if (dan.seated > 0) pose = rise(POSES.bench, risen(POSES.bench), 1 - dan.seated)
    pose = alive(pose, U.uTime.value, still * (1 - 0.7 * this.moving))

    this.body.position.copy(this.feet)
    this.body.rotation.y = dan.yaw + this.turnedBy
    this.body.updateMatrixWorld()

    // The drone goes straight up from his hands, and he looks after it.
    const flying = dan.drone > 0.001
    this.drone.mesh.visible = !!seat?.drone && dan.turned > 0.9 && (dan.seated > 0.6 || !seat.sits)
    if (seat && this.drone.mesh.visible) {
      const at = this.drone.mesh
      const ahead = new THREE.Vector3(Math.sin(seat.yaw), 0, Math.cos(seat.yaw))
      at.position.copy(this.feet).addScaledVector(ahead, 0.75 + 1.4 * dan.drone).addScaledVector(UP, 0.05 + 6.5 * dan.drone * dan.drone * (3 - 2 * dan.drone))
      at.rotation.y = seat.yaw + 0.6 * dan.drone
      if (flying) this.drone.spin(REDUCED_MOTION ? 0 : U.uTime.value)
      const to = this.body.worldToLocal(at.position.clone())
      if (flying) pose = gaze(pose, to, 0.9 * smooth(0, 0.08, dan.drone) * (1 - 0.55 * smooth(0.6, 1, dan.drone)))
    } else if (watched && dan.turned === 0 && this.moving < 0.5) {
      // Standing still, he looks round to whoever is walking with him.
      pose = gaze(pose, this.body.worldToLocal(eye.clone()), 0.8 * (1 - 2 * this.moving))
    }
    // His pack is part of the scan by the bench; anywhere else he carries it.
    this.him.set(pose, { pack: dan.seated < 0.05, pad: this.drone.mesh.visible })

    this.shade.lay(U.uSun.value.clone().applyAxisAngle(UP, -this.body.rotation.y), 0.03)
    // Somebody looks closely at the scan, and he is in front of it.
    this.hidden = Math.min(1, Math.max(0, this.hidden + (aside ? dt : -dt) / 0.35))
    const fade = this.shown * (1 - U.uRoom.value) * (1 - this.hidden)
    this.body.visible = fade > 0.01
    for (const m of [this.paint, this.shade.mesh.material]) m.uniforms.uFade.value = fade > 0.99 ? 1 : fade
  }

  dispose() {
    this.him.dispose()
    this.shade.dispose()
    this.drone.dispose()
    this.paint.dispose()
    this.metal.dispose()
  }
}
