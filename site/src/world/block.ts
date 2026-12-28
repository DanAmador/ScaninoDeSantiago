import type { BuildingNode, PlaceNode, Vec3 } from '../journey'
import { CUT, LOW, type State, framed, houses, hull, lerp, smooth, stateOf } from './inside'
import { type Room, along, beyond, roomOf } from './room'
import { spun, unspun } from './shift'

// A building with several rooms, drawn as one house: where its walls, its courts and its rooms are, how level its floor lies, how far it has opened for an eye,
// from where one looks into all of it from above, and how high one goes from room to room. Numbers only, as in inside.ts: everything follows from where
// the eye is. The page (hall.ts, rooms.ts, splats.ts), the walk (way.ts) and the tests ask here. How the rooms lie in it was made up (buildings.py).

type P2 = [number, number]
/** One of the rooms that the walk is at or goes between, and how far it is that one that one comes to or leaves. */
export interface Near { p: PlaceNode; k: number }
export interface Block {
  b: BuildingNode
  rooms: PlaceNode[]
  /** Its middle on the map. All that follows is metres from there, east and south. */
  x: number
  z: number
  /** Its outline, and the courts in it. */
  ring: P2[]
  courts: P2[][]
  /** Which way each side of the outline faces. */
  sides: { at: P2; out: P2 }[]
  /** Metres from the floor to the eaves. */
  eaves: number
  /** The middle of its rooms: from there one counts how far off an eye is. */
  mid: P2
  half: number
}
/** Metres that an outer wall stands while the house is open, and the wall round a court; how thick these walls are. */
export const [STAND, COURT, STRONG] = [3, 0.9, 0.55]
/** The roof is there from this many times the distance of the look from above on, and gone at that many; and so with the walls, a little later. */
const [ROOF, SINK] = [[2.2, 1.45], [1.9, 1.3]]
/** Metres over a ceiling from which on the walls of a room grow again under an eye that comes down into it. */
const GROW = 5
/** Metres of the eye above the floor on the way from room to room, at least; above the ceilings of both; and beside what it looks at then. */
export const CROSS = { high: 10.5, over: 4, off: 9.5 }

/** Metres in a room, as they lie on the map: east and south of its place, and up. */
export const onMap = (p: PlaceNode, r: Room, x: number, y: number, z: number): Vec3 => {
  const [c, s] = [Math.cos(r.turn), Math.sin(r.turn)]
  return spun([x * c - z * s, y, z * c + x * s], p.scene?.shift?.turn, p.scene?.shift?.size)
}
const known = new WeakMap<BuildingNode, Block | null>()
/** The building of several rooms that a scan is one of, where it is drawn as one. Not while the studio works on a scan. */
export const blockOf = (p?: PlaceNode) => (houses.on ? laidOf(p) : undefined)
/** The same for the ways, which are laid also while the studio works on a scan. */
export function laidOf(p?: PlaceNode): Block | undefined {
  const b = p?.of
  if (!b?.plan?.roof || !roomOf(p!)) return
  let k = known.get(b)
  if (k === undefined) known.set(b, (k = made(b)))
  return k ?? undefined
}
function made(b: BuildingNode): Block | null {
  const { x, z, half, roof } = b.plan!
  const rooms = b.rooms.filter((p) => roomOf(p))
  if (rooms.length < 2) return null
  const [ring, ...courts] = roof!.rings.map((r) => r.map(([a, c]): P2 => [a - x, c - z]))
  const round = ring.reduce((s, [a, c], i) => { const [d, e] = ring[(i + 1) % ring.length]; return s + a * e - d * c }, 0) > 0 ? 1 : -1
  const all = rooms.flatMap((p) => hull(roomOf(p)!).walls.map(([a, c]) => { const [u, , w] = onMap(p, roomOf(p)!, a, 0, c); return [p.x + u - x, p.z + w - z] }))
  const [xs, zs] = [0, 1].map((i) => all.map((q) => q[i]))
  return {
    b, rooms, x, z, ring, courts, half, eaves: b.eaves ?? 7.5, mid: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2],
    sides: ring.map((at, i) => { const [c, d] = ring[(i + 1) % ring.length], l = Math.hypot(c - at[0], d - at[1]) || 1; return { at, out: [((d - at[1]) / l) * round, (-(c - at[0]) / l) * round] } }),
  }
}
/** Metres from its outer walls, below zero inside. */
export const outOf = (k: Block, x: number, z: number) => (Math.abs(x - k.x) > k.half + 30 || Math.abs(z - k.z) > k.half + 30 ? 30 : beyond(k.ring, x - k.x, z - k.z))

/** One floor for all of it: half of the land under it lies higher, half lower. */
export function levelOf(k: Block, land: (x: number, z: number) => number) {
  const all: number[] = []
  for (let i = -k.half; i <= k.half; i += 7) for (let j = -k.half; j <= k.half; j += 7) if (beyond(k.ring, i, j) < 0) all.push(land(k.x + i, k.z + j))
  all.sort((a, b) => a - b)
  return all[all.length >> 1]
}
/** The place of a room lies so high that its floor is that of the house. Metres that Dan moved it up count on top. */
export const seated = (p: PlaceNode, level: number) => level - roomOf(p)!.floor * (p.scene?.shift?.size ?? 1) + (p.scene?.shift?.up ?? 0)
/** What the camera stays above: in the house its floor, next to it the land, and no step between them. */
export function footed(k: Block, x: number, z: number, land: number, level: number) {
  const s = 1 - smooth(0, 4, outOf(k, x, z))
  return s > 0 ? lerp(land, level, s) : land
}

/** From how far one looks into all of it from above: the rig knows the shape of the screen, and says it here. */
export interface BlockState { roof: number; /** Heights of the outer walls, metres above the floor. The land beside them may lie higher: they are never below that. */ walls: number[]; court: number; /** How far the walls have sunk. */ sunk: number }
/** eye: metres east and south of the middle, and above the floor. off: from how far one looks into it. */
export function openOf(k: Block, [x, y, z]: readonly number[], off: number): BlockState {
  const far = Math.hypot(x - k.mid[0], y, z - k.mid[1]) / off
  const sunk = smooth(SINK[0], SINK[1], far)
  return {
    roof: smooth(ROOF[0], ROOF[1], far), sunk, court: lerp(k.eaves, COURT, sunk),
    walls: k.sides.map(({ at, out: n }) => lerp(k.eaves, lerp(STAND, LOW, smooth(-5, 3, (x - at[0]) * n[0] + (z - at[1]) * n[1])), sunk)),
  }
}
/** The same for one of its rooms. Its walls are never higher than they are cut, except round an eye that comes down between them. mine: how far it is the
 *  room that one comes to or leaves, see Moment.rooms in way.ts. high: how high the eye goes on the way along its scan. */
export function roomState(r: Room, eye: readonly number[], open: BlockState, mine = 1, high = 0): State {
  const s = stateOf(r, eye, 0, GROW, mine), stand = Math.min(r.cut ?? CUT, r.top - r.floor)
  // What hangs under a ceiling is torn seen from above, and an eye that rises would go right through it: it is gone well before the eye gets there, and there
  // again only as low as the way along the scan goes.
  const from = Math.max(0.45 * r.top, high + 0.1)
  const near = smooth(from, Math.max(from + 0.25, Math.min(r.top - 0.1, r.top - 0.22 * (r.top - r.floor))), eye[1])
  return { ...s, roof: open.roof, cut: near <= 0 ? s.cut : Math.min(s.cut, lerp(r.top + 0.6, r.floor + stand, near)) }
}

/** How far down one looks into all of it from above, and the share of the free picture that its rooms fill. */
const [DOWN, FILLS] = [(43 * Math.PI) / 180, { wide: 1.04, tall: 0.94 }]
/** The look into all of it from above: its rooms fill the picture. az: where the way along the scan begins, or ends. */
export function blockView(k: Block, p: PlaceNode, az: number, aspect: number, lens: number) {
  const corners = k.rooms.flatMap((q) => hull(roomOf(q)!).walls.map(([a, c]) => { const [u, , w] = onMap(q, roomOf(q)!, a, 0, c); return [q.x + u - k.x, q.z + w - k.z] as P2 }))
  const [xs, zs] = [0, 1].map((i) => corners.map((q) => q[i]))
  const box: P2[] = [[Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)], [Math.min(...xs), Math.max(...zs)]]
  const all = corners.flatMap(([a, c]): Vec3[] => [[a, 0, c], [a, CUT, c]])
  const look: Vec3 = [k.mid[0], 0.4, k.mid[1]]
  const from = () => framed(box, all, look, az, aspect, lens, DOWN, FILLS[aspect < 0.8 ? 'tall' : 'wide'])
  let v = from()
  // What is nearer takes more room: so one looks at a spot from which all of it reaches as far up as down, and as far to the left as to the right.
  for (let i = 0; i < 12; i++) {
    const [s, c, sp, cp] = [Math.sin(v.az), Math.cos(v.az), Math.sin(DOWN), Math.cos(DOWN)]
    const seen = all.map(([x, y, z]) => { const [a, b, d] = [x - look[0], y - look[1], z - look[2]], near = a * s + d * c, to = v.dist - near * cp - b * sp; return [(a * c - d * s) / to, (b * cp - near * sp) / to] })
    const [right, up] = [0, 1].map((n) => (Math.min(...seen.map((q) => q[n])) + Math.max(...seen.map((q) => q[n]))) / 2)
    look[0] += v.dist * (right * c - (up / sp) * s)
    look[2] += v.dist * (-right * s - (up / sp) * c)
    v = from()
  }
  return { ...v, look: [k.x + v.look[0] - p.x, v.look[1] + roomOf(p)!.floor, k.z + v.look[2] - p.z] as Vec3 }
}

/** On the way through the house: how far the points of one of its rooms are there. fx, fz, dist: what one looks at, and from how far. rooms: the one that the
 *  walk is at, or the two it goes between, see Moment.rooms: never another, or what one sees would hang on what has been loaded before. */
export function near(k: Block, p: PlaceNode, fx: number, fz: number, dist: number, off: number, rooms: readonly Near[]) {
  if (!rooms.some((q) => q.p === p)) return 0
  const r = roomOf(p)!
  const [x, , z] = along(r, unspun([fx - p.x, 0, fz - p.z], p.scene?.shift))
  const gap = Math.max(0, beyond(hull(r).walls, x, z))
  const here = (1 - smooth(1.5, 6, gap)) * (1 - smooth(0.6, 0.9, dist / off))
  // The first is there already while one looks into all of the house before it, and the roof has only begun to lift; and so is the last.
  const ends = p === k.rooms[0] || p === k.rooms[k.rooms.length - 1]
  return ends ? Math.max(here, smooth(0.3, 0.7, dist / off) * (1 - smooth(1.5, 1.9, dist / off))) : here
}
