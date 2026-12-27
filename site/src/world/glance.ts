import { glide } from './explore'
import { type Pose, clamp, turn } from './way'

/** A short look around on the walk: a drag, two fingers or a pinch turn the camera a little, on top of where the walk has it. The
 *  walk stays in charge. The further, the heavier it gets, and it springs back once the hand lets go or somebody walks on. */

/** The most to either side and up or down, in radians, and how much nearer or further, as a logarithm. */
const SIDE = (35 * Math.PI) / 180
const TILT = (12 * Math.PI) / 180
const NEARER = Math.log(1.6)
const FURTHER = Math.log(1.15)
/** Back in about 0.8 s, and sooner for whoever walks on. */
const BACK = 7
const OFF = 14
/** Seconds that a pinch on a trackpad, which has no end of its own, is held for. */
const HOLD = 0.3
/** Follows the hand one to one at first, and never gets beyond `most`. */
const heavy = (v: number, most: number) => most * Math.tanh(v / most)

export class Glance {
  /** What the hand asks for. */
  private want = [0, 0, 0]
  private now = [0, 0, 0]
  private speed = [0, 0, 0]
  private held = false
  private wait = 0
  private pull = BACK

  constructor(private still = false) {}

  /** Radians to the side and up, and by how much nearer (below 1). `brief`: from a wheel, which never lets go. */
  turn(side: number, up: number, nearer = 1, brief = false) {
    // Whoever takes hold again on its way back goes on from there.
    if (!this.held && this.wait <= 0) this.want = this.now.map((v, k) => { const most = [SIDE, TILT, v > 0 ? FURTHER : NEARER][k]; return most * Math.atanh(clamp(v / most, -0.99, 0.99)) })
    if (brief) this.wait = HOLD
    else this.held = true
    // Beyond three times the limit nothing more is felt, so that the way back begins at once.
    ;[side, up, Math.log(nearer)].forEach((d, k) => { const most = 1.6 * [SIDE, TILT, NEARER][k]; this.want[k] = clamp(this.want[k] + d, -most, most) })
    this.pull = 16
  }
  /** The hand lets go, or somebody walks on. */
  end(walking = false) {
    const on = this.held || this.wait > 0
    this.held = false
    this.wait = 0
    if (on || walking) this.pull = walking ? OFF : BACK
  }
  get on() {
    return this.now.some((v) => Math.abs(v) > 1e-4) || this.held || this.wait > 0
  }
  update(dt: number) {
    if (this.wait > 0 && (this.wait -= dt) <= 0 && !this.held) this.pull = BACK
    const go = this.held || this.wait > 0
    const [a, b, c] = this.want
    const to = go ? [heavy(a, SIDE), heavy(b, TILT), c > 0 ? heavy(c, FURTHER) : heavy(c, NEARER)] : [0, 0, 0]
    for (let k = 0; k < 3; k++) {
      if (this.still) this.now[k] = to[k]
      else [this.now[k], this.speed[k]] = glide(this.now[k], this.speed[k], to[k], this.pull, dt)
      if (!go && Math.abs(this.now[k]) < 1e-5) this.now[k] = this.speed[k] = 0
    }
  }
  /** The walk's camera with the look on top. `yaw`: middle and half of the directions a scan may be seen from. */
  over(p: Pose, yaw?: [number, number]): Pose {
    if (!this.on) return p
    let az = p.az + this.now[0]
    if (yaw && yaw[1] < Math.PI) {
      const from = turn(yaw[0], p.az)
      const half = Math.max(yaw[1], Math.abs(from))
      az = p.az + clamp(from + this.now[0], -half, half) - from
    }
    return { ...p, az, pitch: clamp(p.pitch + this.now[1], Math.min(p.pitch, 0.02), Math.max(p.pitch, 1.5)), dist: p.dist * Math.exp(this.now[2]) }
  }
}
