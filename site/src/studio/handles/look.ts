import * as THREE from 'three'
import type { PlaceNode, SplatInfo, Vec3, World } from '../../journey'
import { hidings, plays } from '../../world/hidden'
import { REACH } from '../../world/seats'
import { COME, SOFT } from '../../world/setup'
import { pieceOf } from '../../world/shapes'
import { shownOf } from '../../world/wide'
import { type Footing, footing, risen } from '../../world/splats'
import type { Pose } from '../../world/rig'
import type { Entry } from '../api'
import { here, live, site } from '../frame'
import { clear } from '../move/move'
import * as scan from '../move/scan'
import { now } from '../state'
import { base, chosen, entry } from '../world'

/** Everything a handle or a line of the panel needs to know about the open place. Metres are counted from the place: east, up, south. */
export interface Ctx {
  id: string
  p: PlaceNode
  world: World
  /** As it is drawn, as it would be without anything chosen, and what was chosen. */
  e: Entry
  b: Entry
  own: Entry
  info?: SplatInfo
  foot: Footing
  drone: boolean
  size: number
  mid: THREE.Vector3
  /** Height of the ground at a spot. */
  high: (x: number, z: number) => number
}
export function ctx(): Ctx | undefined {
  const p = here()
  const { stage, world } = site
  if (!p || !stage || !world || !stage.splats) return
  const foot = stage.splats.foot(p)
  const { mid, size } = scan.scope()
  const own = chosen(p.id)
  return { id: p.id, p, world, e: entry(p.id), b: base(p.id), own, info: p.splat && world.info[p.splat.url], foot, drone: foot.metric, size: foot.radius || size, mid, high: (x, z) => { const h = scan.height(p, x, z); return Number.isFinite(h) ? h : 0 } }
}
/** Changes when the ground under the handles does. */
export const beat = () => {
  const p = here()
  if (!p || !site.stage) return ''
  const l = live()
  return `${p.id}|${now().way}|${scan.ready()}|${site.stage.splats.base(p).toFixed(1)}|${l && l.land > 0.98}|${now().raw}`
}

// ---- the circle
/** Where the scan ends if nobody chose it, and round which middle: a drone scan as far as it is good, a phone scan with the thing
 *  itself and a piece of ground around it. */
const usual = (c: Ctx, e = c.e) => {
  if (c.drone) return { edge: REACH[c.id] ?? (c.info?.radius ? c.foot.radius : 40), x: 0, z: 0 }
  const p = { ...c.p, view: e.view, scene: { ...e.scene, clean: undefined } }
  const piece = pieceOf(p, c.info)
  // Shown wider than its subject, it is not round: the circle has the mean size of what is seen closer, as the studio opens it. That is
  // the largest it ever is, so that a circle drawn wider always shows more.
  const wide = shownOf(p, c.info)
  return { ...piece, edge: wide?.broad ?? piece.edge, ...(wide && { walk: wide.mean }) }
}
/** How far a phone scan is shown on the walk as usual, if that is less than for whoever looks closer. */
export const onWalk = (c: Ctx, e = c.e) => {
  const { edge, walk } = usual(c, e) as { edge: number; walk?: number }
  return e.scene?.clean?.reach === undefined && walk !== undefined && walk < edge - 0.5 ? walk : undefined
}
export const edge = (c: Ctx) => usual(c).edge
export function circle(c: Ctx, e = c.e) {
  const by = usual(c, e)
  const { reach, soft = SOFT, middle = [by.x, by.z] } = e.scene?.clean ?? {}
  const outer = reach ?? by.edge
  return { outer, inner: outer * (1 - soft), soft, middle: (c.drone || e.scene?.sphere ? middle : [by.x, by.z]) as [number, number] }
}

// ---- views
/** Where a camera of the site stands, and what it looks at. */
export interface Eye {
  eye: THREE.Vector3
  look: THREE.Vector3
}
/** walk: on the walk the camera also stays as high as somebody's eyes (rig.ts). */
export function eyeFrom(p: PlaceNode, a: Pose, walk = false): Eye {
  const { splats, terrain } = site.stage!
  const base = splats.base(p)
  const land = (x: number, z: number) => terrain.height(x, z) - base
  const look = new THREE.Vector3(a.x - p.x, a.lift + land(a.x, a.z), a.z - p.z)
  const k = Math.cos(a.pitch)
  const eye = new THREE.Vector3(Math.sin(a.az) * k, Math.sin(a.pitch), Math.cos(a.az) * k).multiplyScalar(a.dist).add(look)
  eye.y = Math.max(eye.y, land(p.x + eye.x, p.z + eye.z) + Math.max(walk ? Math.min(1.9, 0.26 * a.dist) : 0, a.dist * 0.035))
  return { eye, look }
}
/** Runs with a camera of the site that has another shape of screen. */
export function onScreen<T>(tall: boolean, f: () => T): T {
  const { rig } = site.stage!
  const was = rig['aspect']
  // Shapes that count as the wanted one stay as they are.
  if (tall !== was < 0.8) rig['aspect'] = tall ? 0.46 : 1.6
  try {
    return f()
  } finally {
    rig['aspect'] = was
  }
}
/** first: where the walk comes down to, else the closer view. as: with these settings instead of those in force. */
export function viewOf(c: Ctx, first: boolean, tall: boolean, as?: Entry): Eye {
  const { rig } = site.stage!
  const node = as ? { ...c.p, view: as.view, scene: as.scene } : c.p
  return onScreen(tall, () => {
    const beside = rig.berth(node)
    if (first) return eyeFrom(c.p, beside, true)
    const foot = c.foot
    const was = foot.entry
    foot.entry = footing(node, c.info).entry
    // Whoever presses it on the walk goes nearer from where the walk stands.
    const pose = rig['at'](node, beside.az)
    foot.entry = was
    return eyeFrom(c.p, pose)
  })
}
/** How near and far, and how low and high one may go with these settings. The site decides, see rig.ts. */
export const bounds = (c: Ctx, e = c.e) => onScreen(site.cam!.aspect < 0.8, () => {
  const node = { ...c.p, view: e.view, scene: e.scene }
  const was = c.foot.entry
  c.foot.entry = footing(node, c.info).entry
  try {
    return site.stage!.rig.bounds(node)
  } finally {
    c.foot.entry = was
  }
})
/** Where Dan stands while the walk is here: chosen, or by itself. */
export function danOf(c: Ctx, e = c.e): { at: Vec3; yaw: number } {
  const p = { ...c.p, view: e.view, scene: e.scene }
  const { spot, seat } = site.stage!.rig.stopFor(p)
  // Where Dan can be found in the scan, that spot counts, and not the one of the figure (world/hidden.ts).
  if (plays(p)) return { at: hidings(p)[0].feet, yaw: e.scene?.dan?.yaw ?? spot.yaw }
  const [x, z] = [spot.x - c.p.x, spot.z - c.p.z]
  return { at: [x, seat ? seat.feet[1] : c.high(x, z), z], yaw: spot.yaw }
}

// ---- the path
/** A spot of the path, `ds` metres past where the walk stops. */
export function onPath(c: Ctx, ds: number) {
  const q = c.world.route.at(c.p.pass + ds)
  const [x, z] = [q.x - c.p.x, q.z - c.p.z]
  return new THREE.Vector3(x, c.high(x, z), z)
}
/** The farthest a mark of the way in and out may lie, in metres. The server says the same. */
export const MOST = 5000
let known: { key: string; from: number; whole: number; gone: number } | undefined
/** Metres of path at which it appears, stands whole and is gone. When nobody chose them, what the walk does by itself. */
export function comes(c: Ctx, e = c.e) {
  // In a visit there are no metres of path to count, so what was chosen has no effect there, see splats.ts.
  const own = c.p.visit ? undefined : e.scene?.come
  if (own?.from !== undefined || own?.whole !== undefined || own?.gone !== undefined) return { ...COME, ...own, chosen: true }
  const { rig } = site.stage!
  const { way } = rig
  const full = rig.full(c.p)
  const key = `${c.id}|${c.p.s}|${full}|${way.aspect}`
  if (known?.key !== key) {
    const up = (ds: number) => {
      const a = way.look(way.of(Math.min(c.world.route.length, Math.max(0, c.p.s + ds)))).pose
      return risen(full, a.dist, Math.hypot(c.p.x - a.x, c.p.z - a.z))
    }
    // No further than the path goes, and than can be written down.
    const first = (dir: number) => {
      let ds = Math.min(MOST, Math.floor((dir < 0 ? Math.min(c.p.s, c.world.route.length) : Math.max(0, c.world.route.length - c.p.s)) / 10) * 10)
      while (ds > 0 && up(dir * ds) <= 0.01) ds -= 10
      return Math.max(ds, 10)
    }
    const from = first(-1)
    let whole = 0
    // The first place stands where the path begins.
    while (whole + 10 < from && whole < 3000 && up(-whole - 10) >= 0.99) whole += 10
    known = { key, from, whole, gone: first(1) }
  }
  return { ...known, chosen: false }
}

export const V = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2])
export const round = (v: number, n = 2) => Math.round(v * 10 ** n) / 10 ** n
const WIND = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
/** A direction from the place, as a word. x is east, z south. */
export const wind = (x: number, z: number) => WIND[((Math.round(Math.atan2(x, -z) / (Math.PI / 4)) % 8) + 8) % 8]
export const metres = (v: number) => { const a = Math.abs(v); return a < 10 ? `${v.toFixed(1)} m` : a < 1000 ? `${Math.round(v)} m` : `${(v / 1000).toFixed(1)} km` }
export const deg = (r: number) => Math.round((r * 180) / Math.PI)
export const rad = (d: number) => round((d * Math.PI) / 180, 4)

/** The strip of versions. It is on the page before the page knows whether it is to be seen: until then it does not count. */
export const strip = () => (document.body.dataset.comparing === 'true' ? document.querySelector('.compare .reel')?.getBoundingClientRect() : undefined)
/** How much of the picture lies under the panel (on phones) or the bar below, in pixels. */
export function floor() {
  const strip_ = strip()
  return Math.max(matchMedia('(max-width: 800px)').matches ? innerHeight * 0.45 + 62 : 70, strip_?.height ? innerHeight - strip_.top + 6 : 0)
}
/** Where the camera looks, as a spot of the picture, -1 to 1 (on phones that is above its middle), and what lies there: the scan, else
 *  the land. */
export function centre() {
  const { cam } = site
  if (!cam) return new THREE.Vector2()
  const p = cam.getWorldDirection(new THREE.Vector3()).add(cam.position).project(cam)
  return new THREE.Vector2(p.x, p.y)
}
export const ahead = () => scan.spot(centre())
/** What lies in the middle of the part of the picture one sees. */
export const middle = () => { const { up } = clear(); return up ? new THREE.Vector2(0, up) : centre() }
export const amid = () => scan.spot(middle())
