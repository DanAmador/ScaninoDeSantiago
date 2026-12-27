import * as THREE from 'three'
import type { PlaceNode } from '../journey'
import { set } from '../store'
import { outside } from './ball'
import { type Hiding, hidings, keep, plays } from './hidden'
import { type Reward, reward } from './reward'
import { graded, gradeOf, largest } from './setup'
import { U } from './shared'
import { around, points, through } from './sight'
import type { Splats } from './splats'

/** Pixels around Dan in which a press still counts: a finger covers 44, a mouse is finer. */
const [FINGER, MOUSE] = [22, 11]
/** Smaller than this on the screen nobody can tell a person, and further off than this nobody looks for one. */
const SMALL = 5.5
const FAR = 350
/** Metres around the body that are not in its own way, and how much light has to come through. */
const ROOM = 1
const CLEAR = 0.4

interface Seen {
  feet: THREE.Vector3
  head: THREE.Vector3
  /** Pixels between them. */
  tall: number
  dist: number
}
interface Land {
  height: (x: number, z: number) => number
  roof: (x: number, z: number) => number
}

/** The game of finding Dan in the scans. It says nothing before it is won: no pointer, no mark, no sound. */
export class Finder {
  private prize?: Reward
  /** For the tests: where Dan is, and how much of the last look reached them (knees, chest, head). */
  readonly hidings = hidings
  light: number[] = []
  ms = 0
  private on?: string

  constructor(private splats: Splats, private land: Land, private origin: { x: number; z: number }) {}

  private live(id: string) {
    const l = this.splats.live.get(id)
    return l?.ready && l.mesh && l.fx.t.value > 0.9 ? l : undefined
  }
  private body({ feet, tall }: Hiding, group: THREE.Object3D, cam: THREE.PerspectiveCamera, H: number): Seen {
    group.updateWorldMatrix(true, false)
    const a = group.localToWorld(new THREE.Vector3(...feet))
    const b = group.localToWorld(new THREE.Vector3(feet[0], feet[1] + tall, feet[2]))
    const dist = b.distanceTo(cam.position)
    return { feet: a, head: b, dist, tall: (tall * H * cam.projectionMatrix.elements[5]) / (2 * dist) }
  }

  /** Somebody pressed here (CSS pixels of the canvas). Gives back the place if that was Dan. */
  press(x: number, y: number, touch: boolean, cam: THREE.PerspectiveCamera, el: HTMLElement): PlaceNode | undefined {
    const [W, H, began] = [el.clientWidth, el.clientHeight, performance.now()]
    let best: { p: PlaceNode; h: Hiding; off: number } | undefined
    for (const { place: p } of this.splats.live.values()) {
      const l = plays(p) && this.live(p.id)
      if (!l) continue
      for (const h of hidings(p)) {
        const s = this.body(h, l.group, cam, H)
        if (s.tall < SMALL || s.dist > FAR) continue
        const [a, b] = [s.feet.clone().project(cam), s.head.clone().project(cam)]
        if (a.z > 1 || b.z > 1) continue
        const px = (v: THREE.Vector3) => [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]
        const [[ax, ay], [bx, by]] = [px(a), px(b)]
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)))
        // Pixels beside the line from the feet to the head. Dan is about a third as wide as tall.
        const off = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - s.tall * 0.17
        if (off < Math.max(4, (touch ? FINGER : MOUSE) - s.tall * 0.17) && off < (best?.off ?? Infinity) && this.clear(p.id, h, s, cam)) best = { p, h, off }
      }
    }
    if (best) this.found(best.p, best.h, cam, H)
    this.ms = performance.now() - began
    return best?.p
  }

  /** Is Dan in sight, and not behind a wall, a hill or a house? */
  private clear(id: string, h: Hiding, s: Seen, cam: THREE.PerspectiveCamera) {
    const l = this.live(id)!
    this.light = []
    const eye = cam.position
    const span = s.dist
    for (let r = 2; r < span - 6; r += Math.max(1.5, span / 80)) {
      const p = eye.clone().lerp(s.head, r / span)
      const [x, z] = [p.x + this.origin.x, p.z + this.origin.z]
      if (Math.max(this.land.height(x, z), this.land.roof(x, z)) * U.uExag.value > p.y + 1) return false
    }
    const all = points(l.mesh!)
    if (!all) return true
    l.mesh!.updateWorldMatrix(true, false)
    const own = (v: THREE.Vector3) => l.mesh!.worldToLocal(v.clone())
    const parts = [0.35, 0.65, 0.92].map((k) => own(s.feet.clone().lerp(s.head, k)))
    // Outside of the sphere that is shown he is not in the picture.
    const ball = this.splats.ball(l)
    if (ball && parts.every((q) => outside(ball, q.x, q.y, q.z))) return false
    const scale = l.foot.scale
    this.light = through(all, own(eye), parts, ROOM / scale, largest(l.place.scene)[1] / scale, ball)
    return Math.max(...this.light) > CLEAR
  }

  /** Dan is found: the reward, and the sign afterwards. */
  private found(p: PlaceNode, h: Hiding, cam: THREE.PerspectiveCamera, H: number) {
    this.play(p, h, cam, H)
    keep(p.id)
    set({ met: { id: p.id } })
  }
  /** For whoever cannot point at things (see Interface.tsx): the same at every scan, so that it gives nothing away. */
  ask(id: string, cam: THREE.PerspectiveCamera, el: HTMLElement) {
    const l = this.live(id)
    if (!l || !plays(l.place)) return false
    this.found(l.place, hidings(l.place)[0], cam, el.clientHeight)
    return true
  }
  /** Only the reward. The studio tries it this way. */
  try(id: string, cam: THREE.PerspectiveCamera, el: HTMLElement) {
    const l = this.live(id)
    const h = l && hidings(l.place)[0]
    if (h) this.play(l.place, h, cam, el.clientHeight)
    return !!h
  }

  /** Could a visitor press on Dan from here? */
  where(id: string, cam: THREE.PerspectiveCamera): 'seen' | 'hidden' | 'outside' {
    const l = this.live(id)
    const h = l && hidings(l.place)[0]
    if (!l || !h) return 'outside'
    const s = this.body(h, l.group, cam, 1)
    const v = s.head.clone().project(cam)
    return Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1 ? 'outside' : this.clear(id, h, s, cam) ? 'seen' : 'hidden'
  }

  private play(p: PlaceNode, h: Hiding, cam: THREE.PerspectiveCamera, H: number) {
    const l = this.live(p.id)!
    const s = this.body(h, l.group, cam, H)
    const all = points(l.mesh!)
    const own = (v: THREE.Vector3) => l.mesh!.worldToLocal(v.clone())
    l.mesh!.updateWorldMatrix(true, false)
    l.group.updateWorldMatrix(true, false)
    // What Dan is made of there. From far off the scan has only few points in him, then some of what is around help out.
    let dabs = all ? around(all, own(s.feet), own(s.head), 0.42 / l.foot.scale) : []
    if (dabs.length < 24 && all) dabs = around(all, own(s.feet), own(s.head), 1.3 / l.foot.scale)
    const grade = gradeOf(p.scene)
    dabs = dabs.map((d) => ({ ...d, at: l.group.worldToLocal(l.mesh!.localToWorld(d.at)), colour: graded(d.colour, grade) }))
    // As large as Dan where he is near, and never too small to see.
    const metre = s.tall / h.tall
    const size = Math.max(0.75, Math.min(46, H * 0.06) / metre)
    const y = ((1 - s.head.clone().project(cam).y) / 2) * H
    const lift = Math.min(size * 1.4, Math.max(-h.tall / 2, (y - 24) / metre - size))
    this.prize ??= reward()
    this.prize.play({ feet: new THREE.Vector3(...h.feet), head: new THREE.Vector3(h.feet[0], h.feet[1] + h.tall, h.feet[2]) }, dabs, { size, lift })
    l.group.add(this.prize.group)
    this.on = p.id
  }
  update(dt: number) {
    if (!this.on || !this.prize) return
    if (this.prize.update(dt) && this.splats.live.has(this.on)) return
    this.prize.group.removeFromParent()
    this.on = undefined
  }
  dispose() {
    this.prize?.group.removeFromParent()
    this.prize?.dispose()
  }
}
