import type { Vec3 } from '../journey'
import type { Setup } from './setup'

// The room an indoor scan was made in: how far it is shown, and where its walls are drawn. Numbers only. The page (rooms.ts, splats.ts), the
// step that makes the light files (scripts/shown-room.mjs) and the tests all ask here.

/** places[].room, written by pipeline/rooms.py. Metres of the place as the scan was measured: before scene.shift. */
export interface Room {
  /** 3 to 8 corners, east and south, after a turn to the left by `turn`, so that most walls lie straight. */
  outline: [number, number][]
  turn: number
  /** Heights of floor and ceiling. cut: how high the walls stand while somebody looks in from above (inside.ts). */
  floor: number
  top: number
  cut?: number
  /** Points larger than this are blurs and are not drawn. */
  blur: number
  /** The drawn walls stand so far behind the outline, or window niches and shelves would lie behind them. Without it WALL. */
  wall?: number
  /** Metres before the eye that stay free: benches and pillars there are smears. */
  clear?: number
  /** The same only for whoever comes or goes, further off than any of the way along the scan. */
  away?: number
  /** Soft colours of its walls, floor and ceiling, one square beside the other, see rooms.py. */
  colours: string
  /** What is in it as seen from straight above, up to 38 kB, see above.py. Only for the rooms of a building with several. */
  above?: string
  /** true: a house of its own stands around it, and the walk looks into it from above before it goes in (inside.ts). false: it opens only for whoever is
   *  almost in it, for rooms that are torn seen from outside. low: which walls are low for the look from above, without it those towards the eye. */
  over?: boolean
  low?: number[]
  /** West, north, east and south end of what is worth seeing from above, in the axes of the outline: for a room whose rest is a smear from there. While one looks
   *  in from above only that much of its points is shown, and only that much of the picture on its floor. Below that the rest comes, from there outwards. */
  heart?: [number, number, number, number]
}
export const WALL = 0.6

/** Did somebody choose by hand how far the scan is shown? */
const cutBack = (p: { scene?: Setup }) => !!p.scene?.clean?.ball || p.scene?.clean?.reach !== undefined
/** Its room, as long as nobody chose by hand how far the scan is shown: a circle or a ball of Dan's own wins, and then all is as without a room.
 *  shown() in pipeline/compress.py says the same. In a building with several rooms the walls stay all the same, or the whole house would fall apart: there
 *  only the points of the scan end where Dan said (inRoom() in splats.ts). */
export const roomOf = (p: { room?: Room; scene?: Setup; of?: { rooms: unknown[]; plan?: { roof?: unknown } } }) =>
  (p.room && p.scene?.setting === 'indoor' && (!cutBack(p) || (p.of?.plan?.roof && p.of.rooms.length > 1)) ? p.room : undefined)

/** Metres of the place as it was measured, as metres along the walls of the room. */
export const along = ({ turn }: Pick<Room, 'turn'>, [x, y, z]: readonly number[]): Vec3 => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  return [x * c + z * s, y, z * c - x * s]
}
/** Metres from the outline: above zero outside of it, below inside. */
export function beyond(outline: readonly (readonly number[])[], x: number, z: number) {
  let [least, inside] = [Infinity, false]
  for (let i = 0, n = outline.length; i < n; i++) {
    const [[a, b], [c, d]] = [outline[i], outline[(i + 1) % n]]
    const [ex, ez, wx, wz] = [c - a, d - b, x - a, z - b]
    const t = Math.min(1, Math.max(0, (wx * ex + wz * ez) / (ex * ex + ez * ez || 1)))
    least = Math.min(least, (wx - ex * t) ** 2 + (wz - ez * t) ** 2)
    if (b > z !== d > z && x < (ex * (z - b)) / ez + a) inside = !inside
  }
  return Math.sqrt(least) * (inside ? -1 : 1)
}
/** The outline, every wall moved outwards. */
export function moved(outline: readonly (readonly number[])[], by: number): [number, number][] {
  const n = outline.length
  const round = outline.reduce((s, [a, b], i) => { const [c, d] = outline[(i + 1) % n]; return s + a * d - c * b }, 0) > 0 ? 1 : -1
  const edge = (i: number) => {
    const [[a, b], [c, d]] = [outline[(i + n) % n], outline[(i + 1 + n) % n]]
    const l = Math.hypot(c - a, d - b) || 1
    return [((d - b) / l) * round, (-(c - a) / l) * round]
  }
  return outline.map(([x, z], i) => {
    const [p, q] = [edge(i - 1), edge(i)]
    const k = by / Math.max(0.2, 1 + p[0] * q[0] + p[1] * q[1])
    return [x + (p[0] + q[0]) * k, z + (p[1] + q[1]) * k]
  })
}
/** Can a point be seen in the room? at: see along(). big: its largest side in metres. */
export const holds = (r: Room, [x, y, z]: readonly number[], big: number) => {
  const wall = r.wall ?? WALL
  return big < r.blur && y > r.floor - 0.5 && y < r.top + wall && beyond(r.outline, x, z) < wall
}
/** Metres one can go back from a spot in the room, in a direction, and still stand in it: `free` before its walls, and never beyond them. The way
 *  along the scan may come nearer to a wall than that, so `from` far enough it is always allowed. */
export function back(r: Room, at: readonly number[], dir: readonly number[], free = 0.25) {
  const [a, d] = [along(r, at), along(r, dir)]
  const inside = (t: number, by: number) => { const y = a[1] + d[1] * t; return y < r.top - by && beyond(r.outline, a[0] + d[0] * t, a[2] + d[2] * t) < -by }
  // Something that is looked at may hang on the wall, or lie a little behind it.
  let from = 0
  while (from < 3 && !inside(from, free)) from += 0.05
  if (from >= 3) return Infinity
  let to = from
  while (to < 60 && inside(to + 0.1, free)) to += 0.1
  let [lo, hi] = [to, to + 0.1]
  for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (inside(m, free)) lo = m; else hi = m }
  return lo
}
