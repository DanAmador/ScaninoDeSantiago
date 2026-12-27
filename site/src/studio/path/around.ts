import * as THREE from 'three'
import { AMOUNT, quality } from '../../quality'
import { Plants } from '../../world/plants'
import { ballOf, fogOf, roundOf, said } from '../../world/setup'
import { U, near } from '../../world/shared'
import { eyes } from '../../world/trees'
import { type Stop, opened as open, smooth } from '../../world/way'
import { disc } from '../../world/wide'
import { live, site } from '../frame'
import type { Ctx } from '../handles/look'

// What stands around the scan in the small picture. In "Move freely" a phone scan is open further than on the walk: it shows trees and
// houses of its own where visitors see those of the map. So for the moment in which the small picture is sorted and drawn, the scan, its
// ground, the drawn trees, the houses and the fog are put as the walk has them, and right after that back again.

/** Where the camera of the small picture stands and looks, in metres of the world, and how far that is. on: where on the walk that is,
 *  close: how large it is in the picture, form: how much of it stands, see visit.ts. */
export interface View { eye: THREE.Vector3; look: THREE.Vector3; dist: number; on?: { stop: Stop; u: number }; close: number; form: number; /** The film view, as in rig.ts. */ film?: { half: number; blur: number; film: number; fog: number } }
type Back = () => void
type Live = NonNullable<ReturnType<typeof live>>

/** How far the scan has opened there, as in rig.ts, unfold(). */
export const opened = (c: Ctx, v: View) => open(v.on?.stop, v.on?.u ?? 0, v.dist / site.stage!.rig.full(c.p))
const reachOf = (l: Live, c: Ctx, v: View) => disc(l.wide!, l.piece.edge, opened(c, v), false)

/** The ball outside of which visitors get nothing of the scan, whatever "Everything" over the big picture says: the sphere that Dan chose,
 *  and for a drone scan also the worked-out one, as far as which its file for the site goes (compress.py). Nothing: as it is. */
function cutOf(c: Ctx) {
  const mine = c.own.scene?.sphere
  return mine || c.drone ? roundOf(c.e.scene) : undefined
}
/** Is this spot of the scan there for whoever walks by? Metres from the place. More of it opens only for somebody who looks closer, and here in the free
 *  view. It says yes where nothing is known. */
export function visible(c: Ctx, [x, y, z]: readonly number[]): boolean {
  const l = live()
  if (!l || l.place.id !== c.id) return true
  const ball = cutOf(c)
  if (ball && Math.hypot(x - ball.c[0], y - ball.c[1], z - ball.c[2]) > ball.r) return false
  if (!l.wide) return true
  const [a, b] = [x - l.piece.x, z - l.piece.z]
  const d = Math.hypot(a, b)
  if (d < l.piece.edge) return true
  return d < Math.max(l.wide.core(Math.atan2(a, b)), l.wide.r(Math.atan2(a, b)) * (1 - 0.5 * l.wide.soft))
}
/** What the points themselves are told. nearCut and the eye are set in second.ts. */
export function points(l: Live, c: Ctx, v: View): Back {
  const { wide, grow, dusk, tint, gap } = l.fx
  const was = [wide.value.clone(), grow.value, dusk.value, tint.value.clone(), gap.value.w] as const
  const own = cutOf(c)
  if (own) site.stage!.splats['wrap'](l, own)
  if (l.wide) {
    Object.assign(wide.value, { y: 0, z: l.wide.low, w: l.wide.aside * smooth(0, 0.6, v.close) })
    grow.value = reachOf(l, c, v) / l.piece.edge
  }
  dusk.value = 1 - 0.85 * v.close
  tint.value.copy(site.stage!.light.tint).lerp(new THREE.Vector3(1, 1, 1), 0.8 * v.close * near.dawn)
  return () => {
    if (own) site.stage!.splats['wrap'](l, ballOf(c.p.scene))
    wide.value.copy(was[0])
    grow.value = was[1]
    dusk.value = was[2]
    tint.value.copy(was[3])
    gap.value.w = was[4]
  }
}

// ---- the drawn trees: a second table of them, because which ones stand is worked out for one eye
let trees: Plants | undefined
let of = ''
/** One of the walk at this place has not been planted to its end yet. */
export const growing = () => !!trees?.['job']
/** Has to be called in every frame in which the small picture is there: planting takes a few of them. */
export function grow(c: Ctx, v: View): boolean {
  const { scenery, splats, origin, terrain } = site.stage!
  const l = live()
  const big = scenery.plants
  if (!l?.wide || !big) return false
  if (of !== (of = quality()) || !trees) {
    trees?.dispose()
    trees = new Plants(big.ground, AMOUNT[quality()].rings)
    splats.group.add(trees.group)
  }
  trees.ground = big.ground
  const before = growing()
  const from = trees['from']
  const { uOrg, uEye, uFoc } = eyes
  const was = [uOrg.value.clone(), uEye.value.clone(), uFoc.value.clone()]
  const patch = terrain['patches'].get(c.id)
  const ground = land(c)
  const [grown, high] = [l.grown, patch?.to]
  // Where they may stand depends on how far the scan is open.
  l.grown = 0
  if (patch && ground) patch.to = ground.getAttribute('aH').array as Float32Array
  try {
    trees.update(origin, v.eye, { x: v.look.x + origin.x, z: v.look.z + origin.z, az: Math.atan2(v.eye.x - v.look.x, v.eye.z - v.look.z) }, true)
  } finally {
    l.grown = grown
    if (patch) patch.to = high!
    uOrg.value.copy(was[0])
    uEye.value.copy(was[1])
    uFoc.value.copy(was[2])
    trees.group.visible = false
  }
  // Other trees stand there now, so the picture has to be drawn again.
  return (before || from !== trees['from']) && !growing()
}

// ---- the land: on the walk it follows the ground of the scan less far
let shape: { key: string; geo: THREE.BufferGeometry } | undefined
const OWN = ['aH', 'aG', 'aGC'] as const
function drop() {
  if (!shape) return
  // The other lists belong to the land itself: thrown away with this one, they would be missing there.
  for (const k of Object.keys(shape.geo.attributes)) if (!OWN.includes(k as 'aH')) shape.geo.deleteAttribute(k)
  shape.geo.setIndex(null)
  shape.geo.dispose()
  shape = undefined
}
function land(c: Ctx): THREE.BufferGeometry | undefined {
  const { terrain } = site.stage!
  const p = terrain['patches'].get(c.id)
  const walk = p?.reach?.[0]
  if (!p || !walk || p.weight === walk) return
  const key = `${p.mesh.uuid}|${terrain.version}|${terrain.baseOf(c.id)}`
  if (shape?.key === key) return shape.geo
  drop()
  const { geometry } = p.mesh
  const geo = new THREE.BufferGeometry()
  for (const [k, a] of Object.entries(geometry.attributes)) geo.setAttribute(k, OWN.includes(k as 'aH') ? (a as THREE.BufferAttribute).clone() : a)
  geo.setIndex(geometry.index)
  geo.boundingSphere = geometry.boundingSphere
  const was = p.weight
  p.mesh.geometry = geo
  p.weight = walk
  try {
    terrain['shape'](p)
  } finally {
    p.mesh.geometry = geometry
    p.weight = was
  }
  shape = { key, geo }
  return geo
}

/** The land has the heights of the walk for as long as `f` takes. */
export function walked<T>(c: Ctx, f: () => T): T {
  const p = site.stage!.terrain['patches'].get(c.id)
  const ground = land(c)
  if (!p || !ground) return f()
  const was = p.to
  p.to = ground.getAttribute('aH').array as Float32Array
  try {
    return f()
  } finally {
    p.to = was
  }
}

// ---- the houses that make room
let plot: { of: object; edge: number; spots: ReturnType<typeof spotsOf> } | undefined
function spotsOf(l: Live) {
  const { splats } = site.stage!
  const [grown, had] = [l.grown, l.plot]
  l.grown = 0
  l.plot = undefined
  try {
    return splats['plotOf'](l, l.wide!)
  } finally {
    l.grown = grown
    l.plot = had
  }
}
function houses(l: Live, c: Ctx, v: View): Back {
  const { towns, splats, origin } = site.stage!
  const { uAside, uAsides } = towns['aside']
  const [gone, n] = [towns['gone'], uAsides.value]
  const was = uAside.value.slice(0, n).map((q) => q.clone())
  const mine = splats.grounds.map((g) => {
    // Before anything of the scan stands, the drawn house is still there.
    if (g.x === c.p.x + l.piece.x && g.z === c.p.z + l.piece.z && v.form <= 0.1) return { ...g, on: 0 }
    if (!l.wide || !l.rim || !g.spots || g.spots !== l.plot?.spots) return g
    if (!plot || plot.of !== l.rim || plot.edge !== l.piece.edge) plot = { of: l.rim, edge: l.piece.edge, spots: spotsOf(l) }
    return { ...g, spots: plot.spots, open: opened(c, v) }
  })
  towns['gone'] = new Map()
  try {
    towns.part(mine, { x: v.eye.x + origin.x, y: v.eye.y, z: v.eye.z + origin.z }, { x: v.look.x + origin.x, y: v.look.y + 0.3, z: v.look.z + origin.z }, v.dist)
    let k = 0
    for (const [h, g] of towns['gone']) uAside.value[k++].set(h.x - origin.x, h.z - origin.z, g.want)
    uAsides.value = k
  } finally {
    towns['gone'] = gone
  }
  return () => {
    was.forEach((q, i) => uAside.value[i].copy(q))
    uAsides.value = n
  }
}

/** Everything around the points, while the small picture is drawn. */
export function surroundings(l: Live, c: Ctx, v: View): Back {
  const { terrain, scenery, splats, origin, rig } = site.stage!
  const { scene } = c.p
  const back: Back[] = [houses(l, c, v)]
  const keep = <T extends object, K extends keyof T>(o: T, k: K, to: T[K]) => { const was = o[k]; o[k] = to; back.push(() => (o[k] = was)) }
  // In a room the land and the sky are put away for whoever explores. On the walk they are there.
  keep(U.uRoom, 'value', 0)
  keep(U.uDist, 'value', v.dist)
  const tint = terrain.tint.value.clone()
  terrain.tint.value.copy(site.stage!.light.tint).lerp(new THREE.Vector3(1, 1, 1), 0.8 * v.close * near.dawn)
  back.push(() => terrain.tint.value.copy(tint))
  const murk = U.uMurk.value.clone()
  const soft = splats.fog && scene?.setting !== 'indoor' ? fogOf(scene) : 0
  // The same sums as in splats.ts, update(), for this distance.
  const deep = Math.max(v.dist, rig.full(c.p), 20)
  if (soft > 0) { const [a, b] = scene?.look?.sight ? [0.27 * scene.look.sight, 0.73 * scene.look.sight] : [0.75 * deep, 2 * deep]; U.uMurk.value.set(soft, a, b) }
  // The fog of a low view, as there. What was chosen for the scan counts alone.
  if (v.film?.fog && splats.fog && scene?.setting !== 'indoor' && !said(scene, 'fog')) U.uMurk.value.set(v.film.fog * v.form, v.dist + v.film.half, 1.6 * Math.max(1.5 * l.piece.edge, l.wide?.mean ?? 0))
  back.push(() => U.uMurk.value.copy(murk))
  const ball = !l.wide && !ballOf(scene) && cutOf(c)
  // What the ball takes from the points does not stay on the land either. Its rim is a wide one, see terrain.ts.
  if (ball) {
    const at = (r: number) => terrain.spread(c.id, c.p.x + ball.c[0], c.p.z + ball.c[2], r)
    at(Math.sqrt(Math.max(0, ball.r ** 2 - (ball.c[1] - c.high(ball.c[0], ball.c[2])) ** 2)) / 0.92)
    back.push(() => at(0))
  }
  if (l.wide) {
    const to = reachOf(l, c, v)
    const [x, z] = [c.p.x + l.piece.x, c.p.z + l.piece.z]
    const now_ = l.fx.grow.value * l.piece.edge
    terrain.spread(c.id, x, z, to)
    back.push(() => terrain.spread(c.id, x, z, now_))
    const geo = land(c)
    const mesh = terrain['patches'].get(c.id)?.mesh
    if (geo && mesh) keep(mesh, 'geometry', geo as typeof mesh.geometry)
    const verge = scenery.verge
    if (verge) keep(verge['disc'] as unknown as { value: number }, 'value', Math.max(to, 0.01))
    const { uOrg, uEye, uFoc, uShy } = eyes
    const was = [uOrg, uEye, uFoc, uShy].map((u) => u.value.clone())
    back.push(() => [uOrg, uEye, uFoc, uShy].forEach((u, i) => (u.value as THREE.Vector4).copy(was[i] as THREE.Vector4)))
    uOrg.value.set(origin.x, 0, origin.z)
    uEye.value.copy(v.eye)
    uFoc.value.copy(v.look)
    uShy.value.w = l.wide.wood * opened(c, v)
    const big = scenery.plants
    if (trees && big && trees.stats.plants) {
      keep(trees.group, 'visible', v.dist < 1700)
      keep(big.group, 'visible', false)
    }
  }
  return () => { for (const f of back.reverse()) f() }
}
export function clear() {
  trees?.dispose()
  trees = undefined
  plot = undefined
  drop()
}
