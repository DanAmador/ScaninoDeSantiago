import type { Vec3 } from '../journey'
import { type Room, WALL, beyond, moved, roomOf } from './room'
import type { Setup } from './setup'
import { spun } from './shift'

// A house one looks into: how far its roof has lifted, how high each of its walls stands, how much of its ceiling is there, and from where one looks
// into it from above. Numbers only. All of it follows from where the eye is and from nothing else, no time and no memory: so it is the same forwards and
// backwards, and also for whoever explores. The page (house.ts, rooms.ts, splats.ts), the walk (way.ts) and the tests ask here.

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Metres that a wall keeps where one looks over it, how high the others stand meanwhile if the room does not say, and how thick the house is around the room. */
export const [LOW, CUT, THICK] = [0.3, 2.4, 0.35]
/** Metres that the roof rises while it dissolves. */
export const LIFT = 6
/** The roof is there from this many times the distance of the look from above on, and gone at that many. */
const ROOF = [2.1, 1.4]
/** The walls sink meanwhile, a little later. */
const SINK = [1.8, 1.25]
/** Metres over the ceiling from which on the walls begin to grow again under an eye that comes down, and below it at which they stand whole. */
const GROW = [2.5, -0.3]
/** A drawn wall rises behind an eye that has come over it: from this many metres behind it on, over this share of the narrow side of the room or at least so
 *  many metres. */
const OVER = { from: 0.2, share: 0.145, least: 0.7 }

/** Metres of the eye above the floor below which a room with a heart is there as a whole, and above which only that is. */
const HEART = [3.4, 6.4]

export interface State {
  /** 0: closed. 1: nothing of the roof is left. */
  roof: number
  /** Height of every wall of the outline, metres above the floor. */
  walls: number[]
  /** How much of the ceiling is there. It is only seen from below. */
  ceiling: number
  /** What the scan has above this height is left out, metres as in the room. */
  cut: number
  /** The room is whole around the eye: nothing outside of it can be seen. */
  full: boolean
  /** Metres from its walls to the eye, seen on the map: below zero over the room or in it. */
  out: number
  /** Metres round its heart up to which its points are shown, see room.ts. */
  grown: number
}

/** One may look into it from above. Not every room that opens from a little further off: only those that say so. */
export const overOf = (p: { room?: Room; scene?: Setup }) => { const r = roomOf(p); return r?.over ? r : undefined }

/** The studio takes the houses away where somebody works on a scan: there it is seen as if its room said nothing of a look from above. */
export const houses = { on: true }

/** Drawn walls, and the height up to which they go. */
const known = new WeakMap<Room, { walls: [number, number][]; sides: { at: [number, number]; out: [number, number] }[]; high: number; mid: [number, number]; /** Metres behind a wall at which it stands whole. */ past: number }>()
export function hull(r: Room) {
  let q = known.get(r)
  if (q) return q
  const walls = moved(r.outline, r.wall ?? WALL)
  const round = walls.reduce((s, [a, b], i) => { const [c, d] = walls[(i + 1) % walls.length]; return s + a * d - c * b }, 0) > 0 ? 1 : -1
  const [xs, zs] = [walls.map((w) => w[0]), walls.map((w) => w[1])]
  known.set(r, (q = {
    walls, high: r.top + 0.5 * (r.wall ?? WALL), mid: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2],
    past: Math.max(OVER.least, OVER.share * Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))),
    sides: walls.map((at, i) => { const [c, d] = walls[(i + 1) % walls.length], l = Math.hypot(c - at[0], d - at[1]) || 1; return { at, out: [((d - at[1]) / l) * round, (-(c - at[0]) / l) * round] } }),
  }))
  return q
}

/** eye: metres along the walls of the room (along() in room.ts). off: from how far one looks into it from above, 0: it is a room of a house that is open
 *  already (block.ts). There the walls grow only round an eye over the room itself, and those it comes over do so more slowly the higher it is.
 *  mine: how far it is this room that one comes to or leaves. Over any other the eye only passes. */
export function stateOf(r: Room, [x, y, z]: readonly number[], off: number, grow = GROW[0], mine = 1): State {
  const { walls, sides, high, mid, ...h } = hull(r)
  const far = off ? Math.hypot(x - mid[0], y - r.floor, z - mid[1]) / off : 0
  const tall = high - r.floor
  const out = beyond(walls, x, z)
  const past = off ? h.past : Math.max(h.past, 1.8, 0.5 * (y - r.top))
  const [sunk, up, near] = [smooth(SINK[0], SINK[1], far), mine * smooth(r.top + grow, r.top + GROW[1], y) * (off ? 1 : smooth(4, 0, out)), smooth(-past, -OVER.from, out)]
  // Once it is down between them they stand, however near it comes to one.
  const down = off ? 0 : mine * smooth(r.top + GROW[0], r.top + GROW[1], y) * smooth(0.5, -0.5, out)
  const stand = lerp(Math.min(r.cut ?? CUT, tall), tall, up)
  const heights = sides.map(({ at, out: n }, i) => {
    const low = (1 - down) * near * (r.low?.includes(i) ? 1 : smooth(-past, -OVER.from, (x - at[0]) * n[0] + (z - at[1]) * n[1]))
    return lerp(tall, lerp(stand, LOW, low), sunk)
  })
  const ceiling = smooth(0.6, 0.05, Math.max(out, y - high))
  return {
    roof: smooth(ROOF[0], ROOF[1], far), walls: heights, ceiling,
    // From below the ceiling everything is there again. Nothing is cut out of a closed house: there nobody sees it.
    cut: up >= 1 ? 1e3 : r.floor + stand + 0.5 * up,
    out, grown: r.heart ? 16 * smooth(r.floor + HEART[1], r.floor + HEART[0], y) ** 2 : 1e3,
    full: out < 0 && y < high && y > r.floor && ceiling >= 1 && heights.every((h) => h > tall - 0.02),
  }
}

/** Degrees down that one looks from above, how far off a straight look over a side it may be turned towards the way that follows, and the share of the
 *  free picture that the room fills. */
const [DOWN, ASIDE, FILLS] = [(38 * Math.PI) / 180, 0.42, 0.8]
/** The free picture in shares of half its width and height, around what is looked at (rig.ts moves that): the words stand beside or below. */
const FREE = { wide: [0.7, 0.86], tall: [1, 0.62] }

/** The look into it from above, metres from the place: from the long side, on upright screens from the short one, that lies nearest to where the way along
 *  the scan begins, or ends (az). The lens is that of the page there, upright and in degrees. */
export function overView(p: { room?: Room; scene?: Setup }, az: number, aspect: number, lens: number) {
  const r = overOf(p)!
  const { walls, mid, sides } = hull(r)
  const { turn = 0, size = 1 } = p.scene?.shift ?? {}
  const at = (x: number, y: number, z: number): Vec3 => {
    const [c, s] = [Math.cos(r.turn), Math.sin(r.turn)]
    return spun([x * c - z * s, y, z * c + x * s], turn, size)
  }
  const look = at(mid[0], r.floor + 0.4, mid[1])
  /** What has to be in the picture: the whole house at the height of the floor, and the tops of the walls at the back. */
  const points = (sa: number, ca: number) => moved(walls, THICK).flatMap(([x, z], i) => {
    const seen = [sides[i], sides[(i + sides.length - 1) % sides.length]].some(({ out: [a, b] }) => { const [e, , s] = at(a, 0, b); return e * sa + s * ca > 0 })
    return [at(x, r.floor, z), at(x, r.floor + (seen ? LOW : r.cut ?? CUT), z)]
  })
  return framed(walls, points, look, az, aspect, lens, DOWN, FILLS, (x, z) => { const [a, , b] = at(x, 0, z); return Math.atan2(a, b) })
}
/** A look down on something so that all of it is in the free picture. outline: whose long side one looks over. points: what has to be seen, for a direction
 *  given by its sine and cosine. way: which direction an axis of the outline has on the map. */
export function framed(outline: readonly (readonly number[])[], points: Vec3[] | ((sin: number, cos: number) => Vec3[]), look: Vec3, az: number, aspect: number, lens: number, down: number, fills: number, way = (x: number, z: number) => Math.atan2(x, z)) {
  const tall = aspect < 0.8
  const [wide, deep] = [0, 1].map((k) => Math.max(...outline.map((w) => w[k])) - Math.min(...outline.map((w) => w[k])))
  // Nearly square: any side will do.
  const across = Math.max(wide, deep) / Math.min(wide, deep) < 1.15 ? undefined : wide > deep !== tall
  const ways = ([[0, 1], [0, -1], [1, 0], [-1, 0]] as const).filter(([x]) => across === undefined || across === !x).map(([x, z]) => way(x, z))
  const off = (a: number) => Math.atan2(Math.sin(az - a), Math.cos(az - a))
  const best = ways.reduce((a, b) => (Math.abs(off(b)) < Math.abs(off(a)) - 1e-6 ? b : a))
  const turned = best + clamp(off(best), -ASIDE, ASIDE)
  const [sa, ca, sp, cp] = [Math.sin(turned), Math.cos(turned), Math.sin(down), Math.cos(down)]
  const half = Math.tan((lens * Math.PI) / 360)
  const [w, h] = FREE[tall ? 'tall' : 'wide'].map((v) => v * fills)
  const seen = (typeof points === 'function' ? points(sa, ca) : points).map(([x, y, z]) => {
    const [a, b, c] = [x - look[0], y - look[1], z - look[2]]
    const near = a * sa + c * ca
    return { right: a * ca - c * sa, up: b * cp - near * sp, to: near * cp + b * sp }
  })
  const dist = Math.max(...seen.map((q) => q.to + Math.max(Math.abs(q.right) / (half * aspect * w), Math.abs(q.up) / (half * h))))
  return { look, az: turned, pitch: down, dist }
}
