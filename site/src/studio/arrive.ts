import type { Place, Vec3 } from '../journey'
import { type Key, PITCH } from '../world/setup'

/** Where a camera stands and what it looks at, in metres east, up and south of the place. high: metres above the land. */
export interface Seen {
  eye: Vec3
  look: Vec3
  high: number
}
export interface Aim {
  azimuth: number
  pitch: number
  distance: number
  focus: Vec3
}
/** The least height of the public camera above the land, as a share of the distance (rig.ts). */
const FLOOR = 0.035
/** On upright screens the site steps back by this much on its own. */
const STEP = 1.12

const round = (v: number, n = 3) => Math.round(v * 10 ** n) / 10 ** n
export const aim = ({ eye, look }: Pick<Seen, 'eye' | 'look'>): Aim => {
  const [x, y, z] = [eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]]
  const distance = Math.max(0.1, Math.hypot(x, y, z))
  return { azimuth: Math.atan2(x, z), pitch: Math.asin(Math.min(1, Math.max(-1, y / distance))), distance, focus: look }
}

type View = Place['view']
/** A closer view as it is kept. The place's own phone view belongs to its old direction: as long as nobody chose one for phones,
 *  theirs follows this one, as many times further away as it was before. now: the view it has at present, usual: by itself. */
export function written(as: Aim, upright: boolean, now?: View, usual?: View): NonNullable<View> {
  if (upright) return { portrait: { fixed: true, ...as } }
  const follows = usual?.portrait && !now?.portrait?.fixed
  const further = usual?.portrait?.distance && usual.distance ? usual.portrait.distance / usual.distance : 1
  return { fixed: true, ...as, ...(follows && { portrait: { ...as, distance: round(as.distance * further, 2) } }) }
}
/** Turns what is on screen into an arrival view. The site never goes lower than its limits, so the view is
 *  brought to something it can show: `off` says that the picture will differ a little.
 *  now: the view it has at present, usual: the one it has by itself. */
export function arrival(seen: Seen, limits: [number, number] | undefined, upright: boolean, now?: View, usual?: View): { view: NonNullable<Place['view']>; off: boolean } {
  const a = aim(seen)
  const [low, top] = limits ?? PITCH
  const pitch = Math.min(top, Math.max(low, a.pitch))
  let off = Math.abs(pitch - a.pitch) > 0.01
  let { distance, focus } = a
  // Too low for the distance: look at a nearer point on the same line. The picture stays the same.
  const most = Math.max(seen.high, 0) / FLOOR
  if (most < distance) {
    const nearer = Math.max(most, distance / 5)
    off ||= nearer > most * 1.02
    const k = nearer / distance
    focus = seen.eye.map((v, i) => v + (seen.look[i] - v) * k) as Vec3
    distance = nearer
  }
  const as = { azimuth: round(a.azimuth), pitch: round(pitch), distance: round(upright ? distance / STEP : distance, 2), focus: focus.map((v) => round(v, 2)) as Vec3 }
  return { view: written(as, upright, now, usual), off }
}

/** Spreads the views of a path evenly over its time. */
export const spread = (keys: Pick<Key, 'eye' | 'look'>[]): Key[] => keys.map((k, i) => ({ ...k, t: keys.length > 1 ? round(i / (keys.length - 1), 4) : 0 }))
