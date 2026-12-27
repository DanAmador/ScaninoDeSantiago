import type { SplatMesh } from '@sparkjsdev/spark'
import * as THREE from 'three'
import type { PlaceNode } from '../../journey'
import { U } from '../../world/shared'
import { outside } from '../../world/ball'
import { floats, points } from '../../world/sight'
import { ground, here, live, site } from '../frame'
import { hides } from '../clean/live'
import { now } from '../state'
import { type Cloud, type V3, cast, crowd, touch, under, veil, wall as solid } from './cloud'

// What the hand is on: the points of the splat on screen, and the land around it. Everything in metres from the place.

interface Known {
  cloud: Cloud
  mesh: SplatMesh
}
let known: Known | undefined
let worker: Worker | undefined
let job = 0
let asked: { mesh: SplatMesh; list: object; n: number; at: number; /** The ball that cut it, in words. */ cut: string } | undefined
const V = (p: ArrayLike<number>) => new THREE.Vector3(p[0], p[1], p[2])

/** Once per frame. Another splat, or a streamed one that has grown clearer, is sorted anew; until then the old one counts,
 *  so that nothing changes under the hand. `calm`: nobody is moving, so there is time for it. */
export function follow(calm: boolean) {
  const l = live()
  const mesh = l?.ready && l.mesh
  if (!mesh || !mesh.parent) return
  const t = performance.now()
  const first = known?.mesh !== mesh
  if (asked?.mesh === mesh && (t - asked.at < 1500 || (!first && !calm))) return
  const p = points(mesh)
  if (!p || p.n < 50) return
  // What the sphere cuts away neither stops the hand nor carries it.
  const ball = site.stage!.splats.ball(l)
  const cut = ball?.w ? ball.toArray().map((v) => v.toFixed(3)).join() : ''
  if (asked?.mesh === mesh && asked.cut === cut && (!p.drawn || Math.abs(p.n / asked.n - 1) < 0.12)) return
  asked = { mesh, list: p.list, n: p.n, at: t, cut }
  let packed: Uint32Array
  let { n } = p
  if (p.drawn || cut) {
    packed = new Uint32Array(p.n * 4)
    const f = floats()
    n = 0
    for (let i = 0; i < p.n; i++) {
      const k = (p.drawn ? p.drawn[i] : i) * 4
      if (cut && outside(ball!, f[p.list[k + 1] & 65535], f[p.list[k + 1] >>> 16], f[p.list[k + 2] & 65535])) continue
      packed[n * 4] = p.list[k]
      packed[n * 4 + 1] = p.list[k + 1]
      packed[n * 4 + 2] = p.list[k + 2]
      packed[n * 4 + 3] = p.list[k + 3]
      n++
    }
    packed = packed.slice(0, n * 4)
  } else packed = p.list.slice(0, p.n * 4)
  const mine = ++job
  worker ??= new Worker(new URL('./cloud.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<{ job: number; cloud: Cloud }>) => {
    if (data.job !== job) return
    known = { cloud: data.cloud, mesh: asked!.mesh }
    // The first few picks are slow, until the browser has learned them.
    setTimeout(() => { for (let i = 0; i < 6; i++) spot(new THREE.Vector2(i / 10 - 0.3, -0.1)) }, 50)
  }
  const { foot } = l
  worker.postMessage({ job: mine, packed, n, enc: p.enc, up: foot.up.toArray(), core: { at: foot.origin.toArray(), radius: foot.unitRadius } }, [packed.buffer])
}
export const ready = () => !!known && known.mesh === live()?.mesh
export function forget() {
  known = asked = undefined
  job++
}

/** From the splat's own axes to metres from the place. */
function seat() {
  const m = known!.mesh
  m.updateMatrix()
  return m.matrix
}
/** Points that visitors do not get to see are not there for the hand either. */
function rules(p: PlaceNode) {
  const l = live()
  if (!l) return {}
  // The ball at once, while it is dragged; the sorted points follow a little later.
  const ball = site.stage!.splats.ball(l)
  const out = ball?.w ? (x: number, y: number, z: number) => outside(ball, x, y, z) : undefined
  if (now().raw) return out ? { keep: (x: number, y: number, z: number) => !out(x, y, z) } : {}
  const took = hides(l)
  const gone = took && out ? (x: number, y: number, z: number) => out(x, y, z) || took(x, y, z) : took ?? out
  const left = gone && { keep: (x: number, y: number, z: number) => !gone(x, y, z) }
  if (!l.foot.metric) return { ...left }
  const mask = l.fx.mask.value.image as { data?: Uint8Array; width: number }
  const cell = site.world?.info[p.splat?.url ?? '']?.patch?.cell
  const most = l.fx.bulk.value.y
  if (!mask.data || !cell || mask.width < 8) return { most, ...left }
  const n = mask.width
  const e = seat().elements
  const { data } = mask
  const keep = (x: number, y: number, z: number) => {
    const i = Math.floor((e[0] * x + e[4] * y + e[8] * z + e[12]) / cell + n / 2)
    const j = Math.floor((e[2] * x + e[6] * y + e[10] * z + e[14]) / cell + n / 2)
    return !gone?.(x, y, z) && i >= 0 && j >= 0 && i < n && j < n && data[(j * n + i) * 4 + 3] > 110
  }
  return { most, keep }
}

/** The land around the splat, in metres from the place. */
function land(p: PlaceNode, x: number, z: number) {
  const { terrain, splats } = site.stage!
  const E = ground.scale.x
  return ((terrain.height(p.x + x * E, p.z + z * E) - splats.base(p)) * U.uExag.value) / E
}
function onLand(p: PlaceNode, o: THREE.Vector3, d: THREE.Vector3) {
  if (now().raw) return
  const over = (t: number) => o.y + d.y * t - land(p, o.x + d.x * t, o.z + d.z * t)
  if (over(0) <= 0) return
  let was = 0
  for (let t = 1; t < 6000; t = t * 1.06 + 0.5) {
    if (over(t) > 0) {
      was = t
      continue
    }
    for (let i = 0; i < 14; i++) {
      const half = (was + t) / 2
      if (over(half) > 0) was = half
      else t = half
    }
    return t
  }
}

/** Direction and origin of what lies under a point of the picture (-1 to 1), in metres from the place. */
export function ray(x: number, y: number) {
  const { cam } = site
  const r = new THREE.Raycaster()
  r.setFromCamera(new THREE.Vector2(x, y), cam!)
  const back = ground.matrixWorld.clone().invert()
  const o = r.ray.origin.clone().applyMatrix4(back)
  return { o, d: r.ray.direction.clone().applyMatrix4(back.setPosition(0, 0, 0)).normalize() }
}
/** Metres before the eye in which nothing is drawn for the moment (path/front.ts). What is not there can not be pressed. */
export const front = { near: 0 }
/** Meanwhile points around the thing itself that are larger than this, in metres, are not drawn either: one that has its middle beside the
 *  eye would cover all of the picture. */
export const BLUR = [0.6, 1.4]
export const timing = { last: 0, worst: 0, n: 0 }
/** The spot of the splat that is seen here, or of the land beside it. undefined: only sky. */
export function spot(at: THREE.Vector2): THREE.Vector3 | undefined {
  const p = here()
  const { cam, gl } = site
  if (!p || !cam || !gl) return
  const begun = performance.now()
  const { o, d } = ray(at.x, at.y)
  let t: number | undefined
  if (known) {
    const H = gl.domElement.clientHeight
    const back = seat().clone().invert()
    const flat = back.clone().setPosition(0, 0, 0)
    const from = o.clone().applyMatrix4(back).toArray() as V3
    const { mid, size } = scope()
    t = touch(
      known.cloud,
      (dx, dy) => ({ o: from, d: (dx || dy ? ray(at.x + (dx * 2) / H / cam.aspect, at.y - (dy * 2) / H).d : d.clone()).applyMatrix4(flat).toArray() as V3 }),
      { near: Math.max(0.2, cam.near, front.near), // A small thing whose whole surroundings are looked at from far away can still be pressed.
        far: Math.max(size * 14, 2 * o.distanceTo(mid)), ...rules(p) },
    )
  }
  t ??= onLand(p, o, d)
  timing.last = performance.now() - begun
  timing.n++
  if (timing.n > 8) timing.worst = Math.max(timing.worst, timing.last)
  return t === undefined ? undefined : o.addScaledVector(d, t)
}
/** The first thing here, however small and lonely: for those who are after exactly that. undefined: nothing. */
export function speck(at: THREE.Vector2): THREE.Vector3 | undefined {
  const p = here()
  const { cam, gl } = site
  if (!p || !cam || !gl || !known) return
  const back = seat().clone().invert()
  const flat = back.clone().setPosition(0, 0, 0)
  // A thin puff is hardly ever met in its middle, so a little around it as well.
  for (const [r, n] of [[0, 1], [6, 6], [16, 8]]) {
    let best: THREE.Vector3 | undefined
    let near = Infinity
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const { o, d } = ray(at.x + (Math.cos(a) * r * 2) / gl.domElement.clientHeight / cam.aspect, at.y + (Math.sin(a) * r * 2) / gl.domElement.clientHeight)
      const t = cast(known.cloud, o.clone().applyMatrix4(back).toArray() as V3, d.clone().applyMatrix4(flat).toArray() as V3, { near: Math.max(0.2, cam.near, front.near), far: scope().size * 14, ...rules(p), loose: true })
      if (t !== undefined && t < near) [near, best] = [t, o.addScaledVector(d, t)]
    }
    if (best) return best
  }
}

/** Where the place is and how large, for the limits of the camera and for "Whole". */
export function scope() {
  const p = here()!
  const foot = site.stage!.splats.foot(p)
  const reach = now().raw ? undefined : p.scene?.clean?.reach
  const size = Math.min(foot.radius, reach ?? Infinity)
  const mid = reach ? new THREE.Vector3() : foot.origin.clone().multiplyScalar(foot.scale).applyQuaternion(foot.rotation).add(foot.offset)
  const g = height(p, mid.x, mid.z)
  mid.y = (Number.isFinite(g) ? g : 0) + size * 0.08
  return { mid, size }
}
/** The ground at a spot: of the splat, and of the land where that is drawn. */
export function height(p: PlaceNode, x: number, z: number) {
  let h = now().raw ? -Infinity : land(p, x, z)
  if (known) {
    const m = seat()
    const q = new THREE.Vector3(x, 0, z).applyMatrix4(m.clone().invert())
    const g = under(known.cloud, q.toArray() as V3)
    if (g !== undefined) h = Math.max(h, (g - q.dot(V(known.cloud.up))) * m.getMaxScaleOnAxis())
  }
  return h
}
export function floor(at: THREE.Vector3) {
  const p = here()
  if (!p || !site.stage) return -Infinity
  const { size } = scope_()
  return height(p, at.x, at.z) + Math.min(1.6, Math.max(0.15, size * 0.01))
}
/** scope() once per frame is enough. */
let kept: ReturnType<typeof scope> | undefined
export const fresh = () => void (kept = undefined)
export const scope_ = () => (kept ??= scope())

/** Is a wall between two spots? The ground itself does not count: floor() looks after that. The same spot twice: is it in one? */
export function wall(a: THREE.Vector3, b: THREE.Vector3) {
  const p = here()
  if (!known || !p) return false
  const { cloud } = known
  const m = seat()
  const back = m.clone().invert()
  const s = m.getMaxScaleOnAxis()
  const inside = (v: THREE.Vector3) => {
    const q = v.clone().applyMatrix4(back)
    if (!solid(cloud, q.toArray() as V3)) return false
    const g = under(cloud, q.toArray() as V3)
    return g === undefined || q.dot(V(cloud.up)) - g > cloud.box.size * 1.3
  }
  const long = a.distanceTo(b)
  if (long < 1e-9) return inside(b)
  // Whoever stands in one already may always go on.
  if (inside(a)) return false
  const n = Math.min(60, Math.ceil(long / (cloud.box.size * s * 0.5)))
  for (let i = 1; i <= n; i++) if (inside(a.clone().lerp(b, i / n))) return true
  return false
}
/** How much of what is at `to` is hidden from `from`, 0 to 1, by what stands between them: more than `near` metres before the eye, and no
 *  nearer than `room` to the spot itself. */
export function hidden(from: THREE.Vector3, to: THREE.Vector3, room: number, near = 0) {
  const p = here()
  const l = live()
  const long = from.distanceTo(to)
  if (!known || !p || !l || long - room <= near) return 0
  const m = seat()
  const back = m.clone().invert()
  const d = to.clone().sub(from).divideScalar(long).applyMatrix4(back.clone().setPosition(0, 0, 0))
  let { most, keep } = rules(p) as { most?: number; keep?: (x: number, y: number, z: number) => boolean }
  if (!l.wide && !l.foot.metric) {
    // Of a small one only the middle is drawn, and its large points small, see splats.ts.
    const [{ origin, up, unitRadius }, own] = [l.foot, keep]
    const edge = 0.9 * unitRadius * l.fx.crop.value
    const rel = new THREE.Vector3()
    keep = (x, y, z) => {
      const high = rel.set(x, y, z).sub(origin).dot(up)
      return Math.max(rel.addScaledVector(up, -high).length(), 0.45 * high) < edge && (!own || own(x, y, z))
    }
    most = 0.2 * unitRadius
  }
  // Blurs around a phone scan are not drawn, see splats.ts.
  const big = l.wide ? Math.min(l.wide.blur[1], near ? BLUR[1] : Infinity) / m.getMaxScaleOnAxis() : most
  return veil(known.cloud, from.clone().applyMatrix4(back).toArray() as V3, d.toArray() as V3, { near: 0.001, far: long - room, most: big, keep, free: near / m.getMaxScaleOnAxis() })
}
/** How much stands right around a spot, the ground left out: 1 is where it begins to be only a blur. */
export function tight(v: THREE.Vector3) {
  const p = here()
  if (!known || !p) return 0
  const { cloud } = known
  const q = v.clone().applyMatrix4(seat().clone().invert())
  const g = under(cloud, q.toArray() as V3)
  const { size, solid: much } = cloud.box
  const high = g === undefined ? Infinity : q.dot(V(cloud.up)) - g
  let n = 0
  // The little boxes around it, layer by layer, down to just above the ground.
  for (let k = -1; k <= 1; k++) if (high + k * size > size * 1.6) n += Math.max(0, crowd(cloud, q.clone().addScaledVector(V(cloud.up), k * size).toArray() as V3, 1, 0))
  return n / (much * 1.5)
}
export const crowdAt = (v: THREE.Vector3) => (known ? crowd(known.cloud, v.clone().applyMatrix4(seat().clone().invert()).toArray() as V3) : -1)
/** For tests: from metres of the place to the drawn world, and the way back. */
export const world = (v: THREE.Vector3) => ground.localToWorld(v.clone())
export const toPlace = () => ground.matrixWorld.clone().invert()
