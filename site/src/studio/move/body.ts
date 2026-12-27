import * as THREE from 'three'

// How the camera of "Move freely" moves: around a spot, along with a spot, towards a spot. No page in here, only numbers, in
// metres from the place. The camera always stands upright: it has a direction and a tilt, and nothing else.
// Every movement keeps its spot exactly where it is on the picture, so choosing another spot never moves anything.

const UP = new THREE.Vector3(0, 1, 0)
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const TILT: [number, number] = [-1.3, 1.55]
/** Seconds in which a movement that is let go runs out, and in which a step of the wheel is made. */
const RUN = 0.16
const STEP = 0.07

export interface Place {
  /** Middle of the scan, how far it reaches, and how near and far the camera may go. */
  mid: THREE.Vector3
  size: number
  near: number
  far: number
  /** The lowest the camera may be here. */
  floor: (p: THREE.Vector3) => number
  /** Is there a wall between two spots? */
  wall: (a: THREE.Vector3, b: THREE.Vector3) => boolean
  /** How much stands right around a spot: above 1 one would only see a blur. Missing: nothing. */
  tight?: (p: THREE.Vector3) => number
}
export interface Stand {
  at: THREE.Vector3
  /** Direction from which it looks, tilt downwards, and metres to what is looked at. */
  az: number
  pitch: number
  dist: number
}
interface Trip {
  from: Stand
  to: Stand
  t: number
  secs: number
}

const shortest = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
/** From what is looked at to the eye. */
export const back = (az: number, pitch: number) => new THREE.Vector3(Math.sin(az) * Math.cos(pitch), Math.sin(pitch), Math.cos(az) * Math.cos(pitch))
export const middleOf = (s: Stand) => s.at.clone().addScaledVector(back(s.az, s.pitch), -s.dist)

export class Body implements Stand {
  at = new THREE.Vector3(0, 40, 80)
  az = 0
  pitch = 0.4
  dist = 80
  /** From the picture (-1 to 1) back to a direction. Set before each frame. */
  lens = new THREE.Matrix4()
  place: Place = { mid: new THREE.Vector3(), size: 80, near: 0.5, far: 900, floor: () => -Infinity, wall: () => false }
  still = false
  private trip?: Trip
  private run?: { kind: 'turn' | 'drag'; spot: THREE.Vector3; x: number; y: number }
  private owed = 0
  private to = new THREE.Vector3()
  /** Where the spot that is dragged along is on the picture, and whether the land slides level under it. */
  private grip?: { spot: THREE.Vector3; at: THREE.Vector2; level: boolean; depth: number }
  /** What was asked for but not done, because a wall is in the way. */
  private debt = { move: 0, zoom: 0 }

  get quaternion() {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(-this.pitch, this.az, 0, 'YXZ'))
  }
  get moving() {
    return !!this.trip || !!this.run || Math.abs(this.owed) > 1e-4
  }
  /** Straight ahead. */
  ahead() {
    return back(this.az, this.pitch).negate()
  }
  /** Direction through a point of the picture. */
  way(x: number, y: number) {
    const v = new THREE.Vector4(x, y, 0.5, 1).applyMatrix4(this.lens)
    return new THREE.Vector3(v.x, v.y, v.z).divideScalar(v.w).normalize().applyQuaternion(this.quaternion)
  }
  /** Where a spot is on the picture. */
  seen(p: THREE.Vector3) {
    const v = p.clone().sub(this.at).applyQuaternion(this.quaternion.invert()).applyMatrix4(this.lens.clone().invert())
    return new THREE.Vector2(v.x, v.y)
  }
  copy(): Stand {
    return { at: this.at.clone(), az: this.az, pitch: this.pitch, dist: this.dist }
  }
  /** Stands there at once. */
  set(s: Stand) {
    this.rest()
    this.at.copy(s.at)
    this.az = s.az
    this.pitch = clamp(s.pitch, -1.55, 1.55)
    this.dist = s.dist
  }
  /** The stand from which one looks at something. */
  facing(eye: THREE.Vector3, at: THREE.Vector3): Stand {
    const v = eye.clone().sub(at)
    const dist = Math.max(0.1, v.length())
    return { at: eye, dist, pitch: Math.asin(clamp(v.y / dist, -1, 1)), az: Math.hypot(v.x, v.z) > dist * 1e-4 ? Math.atan2(v.x, v.z) : this.az }
  }
  look(eye: THREE.Vector3, at: THREE.Vector3) {
    this.set(this.facing(eye, at))
  }
  flyTo(eye: THREE.Vector3, at: THREE.Vector3) {
    this.fly(this.facing(eye, at))
  }
  /** Where it is, or where it is flying to. */
  bound(): Stand {
    const to = this.trip?.to
    return to ? { ...to, at: to.at.clone() } : this.copy()
  }
  /** Everything comes to rest where it is. */
  rest() {
    this.trip = this.run = this.grip = undefined
    this.owed = this.debt.move = this.debt.zoom = 0
  }
  /** The scan itself moved: all goes along. */
  shift(d: THREE.Vector3) {
    this.at.add(d)
    this.trip?.from.at.add(d)
    this.trip?.to.at.add(d)
    this.run?.spot.add(d)
    if (this.owed) this.to.add(d)
    this.grip?.spot.add(d)
  }
  /** Something at this spot is now what is looked at: only the distance changes, not the picture. */
  notice(p: THREE.Vector3) {
    const d = -p.clone().sub(this.at).dot(back(this.az, this.pitch))
    if (d > 0.05) this.dist = d
  }

  // ---- the three movements
  private high(p: THREE.Vector3) {
    return p.y - this.place.floor(p)
  }
  /** Goes there unless a wall is in the way. Who goes on pushing (`hard`) comes out on the other side. */
  private free(to: THREE.Vector3, hard: boolean) {
    const { wall } = this.place
    if (!wall(this.at, to)) return true
    return hard && !wall(to, to)
  }
  /** Turning never leads through a wall, nor so close to one that only a blur is left. Whoever stands close already may always go
   *  where there is more room. */
  private clear(to: THREE.Vector3) {
    const { wall, tight } = this.place
    if (wall(this.at, to)) return false
    const t = tight?.(to) ?? 0
    return t <= 1 || t <= tight!(this.at)
  }
  private turned(p: THREE.Vector3, da: number, dp: number) {
    const v = this.at.clone().sub(p).applyAxisAngle(UP, da)
    const az = this.az + da
    return v.applyAxisAngle(new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), -dp).add(p)
  }
  /** Around a spot. */
  turn(p: THREE.Vector3, da: number, dp: number) {
    dp = clamp(this.pitch + dp, ...TILT) - this.pitch
    let to = this.turned(p, da, dp)
    // Not into the ground: less tilt, or over the hill. Whoever stands lower already does not have to go up.
    const least = Math.min(0, this.high(this.at))
    if (this.high(to) < least - 1e-6) {
      let [low, up] = [dp, Math.min(dp + 0.9, TILT[1] - this.pitch)]
      if (dp < 0 && this.high(this.turned(p, da, 0)) >= least) up = 0
      if (this.high(this.turned(p, da, up)) < least) return
      for (let i = 0; i < 12; i++) {
        const half = (low + up) / 2
        if (this.high(this.turned(p, da, half)) < least) low = half
        else up = half
      }
      dp = up
      to = this.turned(p, da, dp)
    }
    // Something in the way: along it, with whichever half of the movement still goes.
    if (!this.clear(to)) {
      const half = ([[da, 0], [0, dp]] as const).find(([a, b]) => (a || b) && this.high((to = this.turned(p, a, b))) >= least - 1e-6 && this.clear(to))
      if (!half) return
      ;[da, dp] = half
    }
    this.at.copy(to)
    this.az += da
    this.pitch += dp
  }
  /** Takes hold of a spot, which then follows the pointer. */
  hold(spot: THREE.Vector3, x: number, y: number) {
    const way = this.way(x, y)
    // Looking down, the land slides under the camera, which keeps its height. Looking along it, the picture is moved.
    const level = way.y < -0.3 && this.pitch > 0.3 && this.at.y > spot.y
    this.grip = { spot: spot.clone(), at: new THREE.Vector2(x, y), level, depth: -spot.clone().sub(this.at).dot(back(this.az, this.pitch)) }
    this.debt.move = 0
  }
  /** The spot that is held goes to this point of the picture. */
  drag(x: number, y: number) {
    const { grip } = this
    if (!grip) return
    grip.at.set(x, y)
    const way = this.way(x, y)
    const to = this.at.clone()
    if (grip.level) {
      const down = Math.min(way.y, -0.12)
      const t = (this.at.y - grip.spot.y) / -down
      to.set(grip.spot.x - way.x * t, this.at.y, grip.spot.z - way.z * t)
    } else to.copy(grip.spot).addScaledVector(way, -grip.depth / Math.max(0.05, -way.dot(back(this.az, this.pitch))))
    this.move(to)
  }
  /** Sideways, forwards or up, by so many metres. */
  go(d: THREE.Vector3) {
    this.move(this.at.clone().add(d), true)
  }
  private move(to: THREE.Vector3, keys = false) {
    const { mid, far } = this.place
    const [was, is] = [this.at.distanceTo(mid), to.distanceTo(mid)]
    if (is > far && is > was) to.sub(mid).setLength(Math.max(far, was)).add(mid)
    const low = this.place.floor(to)
    if (to.y < low && to.y - low < this.high(this.at)) to.y = Math.max(to.y, low + Math.min(0, this.high(this.at)))
    // Whoever keeps on walking against a wall means to go through. Pulling the picture along never does.
    const step = to.distanceTo(this.at)
    this.debt.move += step
    if (this.place.wall(this.at, to)) {
      if (!keys || !step || this.debt.move < Math.max(2, this.dist * 0.3)) return
      to.sub(this.at).setLength(this.debt.move).add(this.at)
      if (this.place.wall(to, to) || this.high(to) < Math.min(0, this.high(this.at))) return
    }
    this.debt.move = 0
    this.at.copy(to)
  }
  /** Towards a spot (below 1) or away from it. The spot stays where it is on the picture. */
  zoom(p: THREE.Vector3, by: number) {
    const { near, far, mid } = this.place
    const v = this.at.clone().sub(p)
    const d = v.length()
    if (d < 1e-6) return
    by *= Math.exp(this.debt.zoom)
    if (by < 1) by = Math.min(1, Math.max(by, near / d))
    let to = v.clone().multiplyScalar(by).add(p)
    if (by > 1 && to.distanceTo(mid) > far) {
      // As far as it goes, on the same line.
      const [a, b, c] = [v.lengthSq(), 2 * v.dot(p.clone().sub(mid)), p.distanceToSquared(mid) - far * far]
      const root = b * b - 4 * a * c
      by = Math.max(1, root > 0 ? (-b + Math.sqrt(root)) / (2 * a) : 1)
      to = v.clone().multiplyScalar(by).add(p)
    }
    const low = this.place.floor(to)
    if (to.y < low && this.high(to) < this.high(this.at)) to.y = low + Math.min(0, this.high(this.at))
    const l = Math.log(by)
    if (!this.free(to, Math.abs(l) > 0.6)) return void (this.debt.zoom = l)
    this.debt.zoom = 0
    this.at.copy(to)
    this.dist = Math.max(near, this.dist * by)
  }

  // ---- in time
  /** A step of the wheel or a key: made within a few frames. */
  nearer(p: THREE.Vector3, by: number) {
    this.trip = this.run = undefined
    if (this.owed && this.to.distanceToSquared(p) > 1e-6) this.zoom(this.to, Math.exp(this.owed)), (this.owed = 0)
    this.to.copy(p)
    this.owed = clamp(this.owed + Math.log(by), -1.6, 1.6)
    if (this.still) this.zoom(p, Math.exp(this.owed)), (this.owed = 0)
  }
  /** Let go while moving, with radians or parts of the picture a second. It runs out gently. */
  loose(kind: 'turn' | 'drag', spot: THREE.Vector3, x: number, y: number) {
    if (!this.still && Math.hypot(x, y) > 0.02) this.run = { kind, spot: spot.clone(), x, y }
    else if (kind === 'drag') this.grip = undefined
  }
  letGo() {
    this.grip = undefined
  }
  /** Over there without a cut. exact: somebody stood there before, so it is allowed, also below the usual height above the ground. */
  fly(to: Stand, secs = 0.75, exact = false) {
    this.rest()
    to = { ...to, at: to.at.clone(), pitch: exact ? to.pitch : clamp(to.pitch, ...TILT) }
    if (!exact) to.at.y = Math.max(to.at.y, this.place.floor(to.at))
    if (this.still) return this.set(to)
    this.trip = { from: this.copy(), to, t: 0, secs }
  }
  step(dt: number) {
    const { trip, run } = this
    if (trip) {
      trip.t = Math.min(1, trip.t + dt / trip.secs)
      const k = trip.t * trip.t * (3 - 2 * trip.t)
      const [a, b] = [trip.from, trip.to]
      const dist = Math.exp(Math.log(a.dist) + Math.log(b.dist / a.dist) * k)
      this.az = a.az + shortest(a.az, b.az) * k
      this.pitch = a.pitch + (b.pitch - a.pitch) * k
      this.dist = dist
      this.at.copy(middleOf(a).lerp(middleOf(b), k)).addScaledVector(back(this.az, this.pitch), dist)
      this.at.y = Math.max(this.at.y, Math.min(this.place.floor(this.at), Math.max(a.at.y, b.at.y)))
      if (trip.t === 1) this.set(b)
      return
    }
    if (this.owed) {
      const part = Math.abs(this.owed) < 0.002 ? this.owed : this.owed * (1 - Math.exp(-dt / STEP))
      this.owed -= part
      this.zoom(this.to, Math.exp(part))
    }
    if (run) {
      const part = RUN * (1 - Math.exp(-dt / RUN))
      if (run.kind === 'turn') this.turn(run.spot, run.x * part, run.y * part)
      else if (this.grip) this.drag(this.grip.at.x + run.x * part, this.grip.at.y + run.y * part)
      run.x *= Math.exp(-dt / RUN)
      run.y *= Math.exp(-dt / RUN)
      if (Math.hypot(run.x, run.y) < 0.012) {
        if (run.kind === 'drag') this.grip = undefined
        this.run = undefined
      }
    }
  }
  /** A hand takes over: what was still running stops. */
  stop() {
    if (this.owed) this.owed = 0
    this.trip = this.run = undefined
  }
}
