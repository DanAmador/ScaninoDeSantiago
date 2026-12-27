import * as THREE from 'three'
import type { PlaceNode, Vec3 } from '../journey'
import type { Pose } from '../world/rig'
import { lookFrom, seen, siteLens } from './camera'
import { ground, here, live, reach, site } from './frame'
import * as photos from './photos'
import { now, tell } from './state'

// Where the camera stood in each place, and a few places worth standing at.

const KEPT = 'camino-studio-stands'
/** visitor: the site's own camera, from the place. free: from and to, in metres from the place. */
type View = { camera: 'visitor'; pose: Pose } | { camera: 'free'; eye: Vec3; look: Vec3 }
const known: Record<string, View> = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT) ?? '{}') ?? {}
  } catch {
    return {}
  }
})()
export const last = (id: string): View | undefined => known[id]

/** What is on screen, if it is a view of its own and not on the way to one. */
function current(p: PlaceNode): View | undefined {
  const { camera } = now()
  const { rig } = site.stage!
  if (camera === 'free') {
    const s = seen()
    return s && { camera, eye: s.eye.toArray(), look: s.look.toArray() }
  }
  if (camera !== 'visitor' || rig['flight']) return
  return { camera, pose: { ...rig.pose, x: rig.pose.x - p.x, z: rig.pose.z - p.z } }
}
let saved = 0
/** Once per frame. Written down now and then, so that a reload finds the same view. */
export function remember(p: PlaceNode, stands: boolean) {
  const t = performance.now()
  if (!stands || t - saved < 400) return
  saved = t
  const v = current(p)
  if (!v || JSON.stringify(v) === JSON.stringify(known[p.id])) return
  known[p.id] = v
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(known))
  } catch {
    // Without it, only a reload loses it.
  }
}
/** Exactly the view it was, at once. The place has to be entered already. */
export function restore(p: PlaceNode, v: View) {
  if (v.camera === 'free') return lookFrom(v.eye, v.look)
  const { rig } = site.stage!
  photos.drop()
  rig['flight'] = undefined
  rig.pose = { ...v.pose, x: v.pose.x + p.x, z: v.pose.z + p.z }
  rig.goal = { ...rig.pose }
  tell({ camera: 'visitor' })
}

// ---- jumps
export type Jump = 'whole' | 'close' | 'edge' | 'trees'
export const JUMPS: [Jump, string][] = [['whole', 'From above'], ['close', 'Close up'], ['edge', 'The edge'], ['trees', 'Trees']]
/** Where the last jump led. */
let stood: { eye: THREE.Vector3; look: THREE.Vector3 } | undefined
let before: { id: string; view: View } | undefined
export const canReturn = () => before?.id === now().id

/** The ground of the open place, cell by cell: colour and how much of it is there. The height comes from the scan. */
function cells() {
  const l = live()
  const image = l?.fx.mask.value.image as { data: Uint8Array; width: number } | undefined
  const patch = l && site.world!.info[l.place.splat?.url ?? '']?.patch
  if (!image || !patch || image.width !== patch.n) return
  const { width: n } = image
  // Only what its sphere leaves, or the views would look at nothing.
  const data = l.plan ?? image.data
  const at = (i: number) => new THREE.Vector3(((i % n) + 0.5 - n / 2) * patch.cell, 0, (Math.floor(i / n) + 0.5 - n / 2) * patch.cell)
  return { data, n, at }
}
/** Height of the scan at a spot, looking down on it. */
function top(at: THREE.Vector3) {
  const from = ground.localToWorld(at.clone().setY(400))
  const d = reach(new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0)), 1)
  return d === undefined ? 0 : 400 - d / ground.scale.y
}
/** Not inside a hill or a tree: higher until nothing stands between the eye and what it looks at. */
function open(eye: THREE.Vector3, look: THREE.Vector3) {
  const r = 7
  eye.y = Math.max(eye.y, 9 + Math.max(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([x, z]) => top(eye.clone().add(new THREE.Vector3(x, 0, z))))))
  for (let k = 0; k < 5; k++) {
    const a = ground.localToWorld(eye.clone())
    const b = ground.localToWorld(look.clone())
    const far = a.distanceTo(b)
    const d = reach(new THREE.Raycaster(a, b.sub(a).normalize()), 0.5)
    if (d === undefined || d > far * 0.75) break
    eye.y += far * 0.12
  }
  return eye
}
export function jump(to: Jump) {
  const p = here()
  const s = seen()
  if (!p || !s || !site.cam) return
  const was = current(p)
  // From one of these views to the next, the view of one's own stays the one to come back to.
  if (was && !(before?.id === p.id && stood && s.eye.distanceTo(stood.eye) < 0.5 && s.look.distanceTo(stood.look) < 0.5)) before = { id: p.id, view: was }
  go(p, to, s)
  const t = seen()
  stood = t && { eye: t.eye.clone(), look: t.look.clone() }
}
function go(p: PlaceNode, to: Jump, s: NonNullable<ReturnType<typeof seen>>) {
  if (!site.cam) return
  const focus = new THREE.Vector3(...(p.view?.focus ?? [0, 5, 0]))
  // From the side the camera is on now, so that one knows where one is.
  const side = s.eye.clone().sub(s.look).setY(0)
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1)
  side.normalize()
  const half = THREE.MathUtils.degToRad(siteLens() / 2)
  const wide = Math.min(1, site.cam.aspect)
  const g = cells()
  if (to === 'whole') {
    const r = Math.min(256, p.scene?.clean?.reach ?? 256)
    const d = (r * 1.15) / Math.tan(half) / wide
    return lookFrom(focus.clone().addScaledVector(side, d * 0.72).add(new THREE.Vector3(0, d * 0.7, 0)).toArray(), focus.toArray())
  }
  if (to === 'close') {
    const far = Math.max(26, (p.view?.distance ?? 80) * 0.45)
    const look = focus.clone()
    look.y = Math.max(top(look), focus.y - 10)
    return lookFrom(open(look.clone().addScaledVector(side, far).add(new THREE.Vector3(0, far * 0.55, 0)), look).toArray(), look.toArray())
  }
  if (!g) return
  let look: THREE.Vector3 | undefined
  if (to === 'edge') {
    // Outwards from the middle, away from the eye, to the last ground that is there.
    for (let r = 20; r < 250; r += 4) {
      const q = focus.clone().addScaledVector(side, -r)
      const i = Math.floor(q.z / (512 / g.n) + g.n / 2) * g.n + Math.floor(q.x / (512 / g.n) + g.n / 2)
      if (g.data[i * 4 + 3] > 128) look = q
    }
  } else {
    // Where the most green lies together, not too far out.
    let best = 0
    for (let z = 3; z < g.n - 3; z++)
      for (let x = 3; x < g.n - 3; x++) {
        const c = z * g.n + x
        const q = g.at(c)
        const far = Math.hypot(q.x - focus.x, q.z - focus.z)
        if (far > 100 || g.data[c * 4 + 3] < 200) continue
        let green = 0
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++) {
            const i = (c + b * g.n + a) * 4
            // Trees are green and dark; meadows are green and light.
            green += Math.max(0, g.data[i + 1] - Math.max(g.data[i], g.data[i + 2])) * (1 - g.data[i + 1] / 400)
          }
        green *= 1 - far / 300
        if (green > best) {
          best = green
          look = q
        }
      }
  }
  if (!look) return
  look.y = top(look)
  // Trees from the side and from further away, so that trunks and the ground below them are in the picture.
  const [far, high] = to === 'edge' ? [105, 0.65] : [120, 0.38]
  lookFrom(open(look.clone().addScaledVector(side, far).add(new THREE.Vector3(0, far * high, 0)), look).toArray(), look.toArray())
}
/** Back to where one stood before the last jump. */
export function giveBack() {
  const p = here()
  if (!p || before?.id !== p.id) return
  const { view } = before
  before = undefined
  restore(p, view)
}
