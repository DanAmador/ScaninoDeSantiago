import * as THREE from 'three'
import { coming } from '../../world/setup'
import { beyond, risen, shut } from '../../world/splats'
import { type Stop, type Way, most, smooth } from '../../world/way'
import { site } from '../frame'
import type { Ctx } from '../handles/look'
import { sphere, track } from '../handles/parts'
import { possible } from '../handles/run'
import { ride, stepBack } from '../handles/simple'
import { back } from '../move/body'
import { walked } from './around'

// One whole visit as one number: 0 to 1 is the way along the path, what lies before 0 the way in from the walk, what lies after 1 the
// way out. In and out are asked of the site's own walk (rig.ts), so they are what visitors get.

/** How long in and out take, as shares of the time along the path. */
const [IN, OUT] = [0.35, 0.28]
/** The walk is followed until it is this many times as far away as at the scan, but never further than so much scrolling. */
const [FAR, LONG] = [14, 5000]
export interface At {
  eye: THREE.Vector3
  look: THREE.Vector3
  /** How large the scan is in the picture, as the lens follows it, and how much of it has appeared. */
  close: number
  form: number
  /** Where on the walk that is, in scrolling, and the stop as it lies there: by that its surroundings open. */
  on?: { stop: Stop; u: number }
  /** The lens of the path, how soft it is around what is looked at, and the fog of a low view, where the path asks for it. */
  lens?: number
  blur?: number
  fog?: number
}
/** Where a visit begins and ends. A scan that the walk does not pass has only its path. */
export const ends = (): [number, number] => (possible() ? [-IN, 1 + OUT] : [0, 1])
/** Seconds for once along the path: as long as it says, else the longer the more there is to scroll. */
export const seconds = (c: Ctx) => track(c).seconds ?? Math.max(8, (([long, most]) => Math.min(most, long / 1000))(((v) => [v?.long ?? 9000, v?.track.rests ? 20 : 16])(site.stage?.rig.stopOf(c.p))))

interface Layout { of: Way; land: number; way: Way; cells: Map<number, [number, number]> }
const layouts: Partial<Record<'tall' | 'wide', Layout>> = {}
/** The walk as visitors have it, for as long as `f` takes: laid out for this shape of screen, and on the land as it lies there. Here in
 *  the free view a phone scan lends the land more of its ground, which can lie metres higher; so what the walk has found out about the
 *  land (its cells) is kept apart from that of the big picture. */
function laid<T>(c: Ctx, tall: boolean, f: () => T): T {
  const { rig, terrain } = site.stage!
  const [aspect, way, cells] = [rig['aspect'], rig.way, rig['cells']]
  const k = tall ? 'tall' : 'wide'
  return walked(c, () => {
    try {
      if (tall !== aspect < 0.8) rig['aspect'] = tall ? 0.46 : 1.6
      let had = layouts[k]
      if (had?.of !== way) {
        rig['cells'] = new Map()
        had = layouts[k] = { of: way, land: terrain.version, way: rig['aspect'] === aspect ? way : rig['plan'](), cells: rig['cells'] }
      } else if (had.land !== terrain.version) {
        had.land = terrain.version
        had.cells = new Map()
      }
      Object.assign(rig, { way: had.way, cells: had.cells })
      return f()
    } finally {
      Object.assign(rig, { aspect, way, cells })
    }
  })
}
let known: { way: Way; id: string; spans: [number, number] } | undefined
/** How much scrolling before and after belongs to it. */
function spans(c: Ctx): [number, number] {
  const { rig } = site.stage!
  if (known?.way === rig.way && known.id === c.id) return known.spans
  const v = rig.stopOf(c.p)!
  const i = rig.way.stops.indexOf(v)
  const [low, high] = [rig.way.stops[i - 1]?.u1 ?? 0, rig.way.stops[i + 1]?.u0 ?? rig.way.end]
  const far = (dir: 1 | -1, room: number) => {
    let d = 0
    while (d + 200 < Math.min(room, LONG) && rig.way.look(dir < 0 ? v.u0 - d : v.u1 + d).pose.dist < Math.max(FAR * v.full, 150)) d += 200
    return Math.max(d, Math.min(room * 0.9, 200))
  }
  known = { way: rig.way, id: c.id, spans: [far(-1, v.u0 - low), far(1, high - v.u1)] }
  return known.spans
}
/** The eye stays above the ground as in rig.ts, update(): on the walk as high as somebody's eyes, on a chosen path it may go lower. */
function above(c: Ctx, eye: THREE.Vector3, look: THREE.Vector3, free: number) {
  const { rig, splats, terrain } = site.stage!
  const over = rig['least'](eye.distanceTo(look), free)
  eye.y = most(eye.y, terrain.height(c.p.x + eye.x, c.p.z + eye.z) - splats.base(c.p) + over, 0.5 * over)
}
/** On the walk, this much scrolling before its first step at the scan or after its last. */
function past(c: Ctx, side: 0 | 1, share: number): At {
  const { rig, splats, terrain } = site.stage!
  const v = rig.stopOf(c.p)!
  const u = side ? v.u1 + spans(c)[1] * share : v.u0 - spans(c)[0] * share
  const m = rig.picture(u)
  const { x, z, lift, dist, az, pitch, lens, blur, fog } = m.pose
  const look = new THREE.Vector3(x - c.p.x, terrain.height(x, z) - splats.base(c.p) + lift, z - c.p.z)
  const eye = look.clone().addScaledVector(back(az, pitch), dist)
  above(c, eye, look, m.by?.chosen ? m.near : 0)
  // Under way the horizon is in the picture, see rig.ts.
  look.y += dist * 0.05 * (1 - m.close)
  const up = coming(c.p.scene, m.s - c.p.s) ?? risen(v.full, dist, Math.hypot(c.p.x - x, c.p.z - z))
  // A room or an alley stands only for whoever is almost inside, see splats.ts.
  const inside = shut(c.p) ? 1 - smooth(Math.log(1.18), Math.log(1.65), Math.log(Math.hypot(dist, 1.5 * beyond(c.p, x, z)) / v.full)) : 1
  return { eye, look, close: m.close, form: Math.min(up, inside), on: { stop: v, u }, lens, blur, fog }
}
function along(c: Ctx, t: number, tall: boolean): At {
  const { eye, look, lens, blur, fog } = ride(track(c), t, sphere(c).c, stepBack(tall, c.e.scene?.setting))
  const { rig } = site.stage!
  const v = rig.stopOf(c.p)
  const u = v ? v.u0 + t * v.long : 0
  // Where the land would be in the way the walk looks from steeper above, all along as much as is needed somewhere near.
  const more = v ? rig['steep'](u) : 0
  if (more > 1e-4) {
    const off = eye.clone().sub(look)
    const dist = off.length()
    eye.copy(look).addScaledVector(back(Math.atan2(off.x, off.z), Math.asin(off.y / dist) + more), dist)
  }
  above(c, eye, look, !v || v.chosen ? 1 : 0)
  return { eye, look, close: 1, form: 1, on: v && { stop: v, u }, lens, blur, fog }
}
/** Where the camera of a visitor is at this moment of the visit, on such a screen: metres from the place. */
export function stand(c: Ctx, t: number, tall: boolean): At {
  return laid(c, tall, () => {
    if ((t >= 0 && t <= 1) || !possible()) return along(c, Math.min(1, Math.max(0, t)), tall)
    const side = t < 0 ? 0 : 1
    const share = side ? (t - 1) / OUT : -t / IN
    const [at, edge, end] = [past(c, side, share), past(c, side, 0), along(c, side, tall)]
    // The walk comes to rest a little beside the first dot: both ends meet without a jump.
    const k = Math.max(0, 1 - share * 4) ** 2
    at.eye.addScaledVector(end.eye.sub(edge.eye), k)
    at.look.addScaledVector(end.look.sub(edge.look), k)
    return at
  })
}
const numbers = new WeakMap<Way, number>()
let count = 0
/** Another layout of the walk, or land of another shape. */
const keyOf = () => { const { rig: { way }, terrain } = site.stage!; if (!numbers.has(way)) numbers.set(way, ++count); return `${numbers.get(way)}|${terrain.version}` }
let lines: { key: string; id: string; pts: THREE.Vector3[][] } | undefined
/** The last piece of the way in and the first of the way out, as lines. Worked out once for each layout of the walk and each shape of the land. `same`: while something is dragged the old ones do. */
export function tails(c: Ctx, same = false): THREE.Vector3[][] {
  if (!possible()) return []
  const key = keyOf()
  if (lines?.id === c.id && (same || lines.key === key)) return lines.pts
  lines = { key, id: c.id, pts: [0, 1].map((side) => {
    // Only as far as it belongs to this scan: beyond that the line would lead out of the picture.
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 40; i++) {
      const { eye, look } = stand(c, side ? 1 + OUT * (i / 40) : -IN * (i / 40), site.cam!.aspect < 0.8)
      if (i > 2 && eye.distanceTo(look) > 2.2 * pts[0].distanceTo(look)) break
      pts.push(eye)
    }
    return pts
  }) }
  return lines.pts
}
