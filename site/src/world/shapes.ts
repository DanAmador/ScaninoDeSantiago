import type { PlaceNode, SplatInfo, Vec3 } from '../journey'
import { REACH } from './seats'
import { ballOf, roundOf } from './setup'
import { spun } from './shift'
import { type Shape, clamp } from './way'

const metric = (p: PlaceNode) => !!p.transform && p.transformCertain !== false

/** What was measured of a scan, in metres, as it was measured: before anybody turned it or made it larger. */
export function measured(p: PlaceNode, info?: SplatInfo): Shape {
  const own = p.stand ?? {}
  const more = { az: own.azimuth, dist: own.distance, side: own.side, dan: own.dan }
  if (metric(p)) {
    const edge = own.edge ?? REACH[p.id] ?? (info?.radius ?? 60) * 0.9
    return { ...more, across: own.across ?? edge * 1.25, tall: own.tall ?? info?.top ?? 15, edge, focus: own.focus ?? [0, 4, 0], pitch: own.pitch ?? 0.38 }
  }
  const scale = p.transform?.scale ?? 1.4
  // Somebody chose from where it is best seen. That view is about one and a half times as wide as the thing itself.
  const seen = clamp(p.view?.distance ?? 6, 2.6, 16)
  const top = info ? (info.ground - info.top) * scale : 2
  const tall = own.tall ?? clamp(top, 0.3 * seen, 0.62 * seen)
  const across = own.across ?? 0.72 * seen
  const focus = own.focus ?? [p.view?.focus?.[0] ?? 0, tall * 0.42, p.view?.focus?.[2] ?? 0]
  return { ...more, across, tall, edge: own.edge ?? Math.max(0.62 * seen, across * 0.6), focus, az: own.azimuth ?? p.view?.azimuth, pitch: own.pitch ?? 0.24 }
}

/** The same as it stands on the map now: turned, larger, and cut off where the owner wants it to end. */
function standing(p: PlaceNode, info?: SplatInfo): Shape {
  const q = measured(p, info)
  const { shift, clean } = p.scene ?? {}
  if (shift?.turn || shift?.size) {
    const { turn = 0, size = 1 } = shift
    for (const k of ['across', 'tall', 'edge'] as const) q[k] *= size
    if (q.dist) q.dist *= size
    if (q.dan) q.dan = [q.dan[0] * size, q.dan[1] * size]
    if (q.az !== undefined) q.az += turn
    q.focus = spun(q.focus, turn, size)
  }
  if (clean?.reach) {
    // A phone scan may be shown further out than its subject, see wide.ts. The camera then goes by the subject all the same.
    if (info?.around && !metric(p) && clean.reach > q.edge) return q
    q.edge = clean.reach
    // What is wider than what is left of it cannot be seen. A drone scan fills the picture as one that ends there by itself does.
    q.across = Math.min(q.across, (metric(p) ? 1.25 : 2) * clean.reach)
  }
  // Only drone scans can be cut round another middle, and phone scans once they have a sphere.
  if (clean?.middle && (metric(p) || p.scene?.sphere)) q.focus = [clean.middle[0], q.focus[1], clean.middle[1]]
  return q
}

/** How large a scan is, in metres, for whoever walks past it: from places[].stand where that was given, otherwise from what
 *  was measured in the scan (splat-info.json) and from where it is best seen. What the owner chose lies on top. */
export function shapeOf(p: PlaceNode, info?: SplatInfo, upright = false): Shape {
  const q = standing(p, info)
  const { walk, limits } = p.scene ?? {}
  const view = upright && p.view?.portrait ? { ...p.view, ...p.view.portrait } : p.view
  // Whoever has chosen a spot for Dan wants to see them there.
  const { alone } = p.stand ?? {}
  q.alone = !p.scene?.dan && (alone === 'all' || (alone === 'tall' && upright))
  q.drift = view?.turn
  q.yaw = limits?.yaw
  const from = q.focus
  if (walk) {
    // The very view of the walk was chosen.
    const v = upright ? { ...walk, ...walk.portrait } : walk
    q.az = v.azimuth ?? q.az
    q.pitch = clamp(v.pitch ?? q.pitch, 0.03, 1.4)
    q.focus = v.focus ?? q.focus
    // Upright screens show a narrow strip. One chosen for them is kept, one for computers is only the least.
    q.dist = v.distance ? v.distance * (upright ? 1.12 : 1) : q.dist
    q.exact = !!v.distance && (!upright || !!walk.portrait)
  } else if (view?.fixed) {
    // Only the closer view was: the walk comes down in the same direction, from half as far again.
    q.az = view.azimuth ?? q.az
    q.pitch = view.pitch === undefined ? q.pitch : clamp(view.pitch, 0.14, 0.9)
    q.focus = view.focus ?? q.focus
    q.dist = view.distance ? view.distance * 1.47 : q.dist
  }
  // Looking elsewhere, the camera stays outside of what is shown all the same.
  q.edge += Math.hypot(q.focus[0] - from[0], q.focus[2] - from[2])
  return q
}

/** The part of a scan that is left standing in the map: middle on the ground and radius, in metres. */
export function pieceOf(p: PlaceNode, info?: SplatInfo) {
  // A phone scan keeps its own measures under the ball of its sphere, which cuts it by itself: its ground stays the same.
  const { reach: _r, middle: _m, ...clean } = p.scene?.clean ?? {}
  const q = ballOf(p.scene) && !metric(p) ? { ...p, scene: { ...p.scene, clean } } : p
  // Chosen views move the camera, not what stands there.
  const { edge, focus } = standing(q, info)
  return { edge, x: focus[0], z: focus[2] }
}

/** What is shown of a scan and what exploring stays around, metres from the place: the sphere that was chosen, or one round what stands
 *  there now. */
export function sphereOf(p: PlaceNode, info?: SplatInfo): { c: Vec3; r: number } {
  const own = roundOf(p.scene)
  if (own) return own
  const { edge, focus, tall } = standing(p, info)
  return { c: focus, r: Math.max(edge, 0.6 * tall) }
}

/** Heights in metres between which a phone scan is shown, the height from which on pale points are sky, and the gap in front of it, as large as it stands now. */
export function gaps(p: PlaceNode) {
  const { end, floor = -1e6, front = 0 } = p.stand ?? {}
  const [sift, top] = end ?? [1e6, p.stand?.top ?? 1e6]
  const k = p.scene?.shift?.size ?? 1
  return { top: top * k, sift: sift * k, floor: floor * k, front: front * k }
}
