import * as THREE from 'three'
import type { PlaceNode, Vec3 } from '../journey'
import { spun } from './shift'

/** Where Dan was when his drone saw him, read from its own pictures (_work/me/me.json) and put into the frame of the scan
 *  that is published. Every other place gets a spot beside what was scanned, see way.ts. */
export interface Seat {
  /** Metres east, up and south of the place. */
  feet: Vec3
  /** The way he looked. */
  yaw: number
  sits: boolean
  /** His drone goes up from here. */
  drone?: boolean
  /** Metres around him that belong to him in the scan, pack included. */
  size: number
}
/** scan: his feet in the axes of the scan itself (from _work/me/me.json), for every splat of the photos as they are lined up now. With it
 *  he follows any new seat, middle or training by himself. feet and from are for the first splats, whose photos were lined up otherwise:
 *  metres from the place, and where the place lay when that was read. Which of the two a splat is, build_journey.py says (fitted.lineup). */
export const SEATS: Record<string, Seat & { from: [number, number]; scan: Vec3 }> = {
  // Leaning on the wall by the cathedral's square (0001, the later clips). Read from the published scan itself.
  'drone-0001': { feet: [-2.45, 4.1, -4.25], yaw: 1.57, sits: false, drone: true, size: 1.2, from: [-8.6118348, 41.1427588], scan: [1.38, 15.93, -46.39] },
  // The stone bench by the wall in Lanhelas (0062).
  'drone-0062': { feet: [25.77, 0.42, -3.95], yaw: -2.11, sits: true, drone: true, size: 1.1, from: [-8.790442, 41.9075095], scan: [25.71, -2.19, -36.64] },
}
/** Metres around a place in which its scan is good enough to stand in the map. Beyond it land and town are better. */
export const REACH: Record<string, number> = { 'drone-0001': 80, 'drone-0062': 50 }

/** Where the drone saw him, with the scan as it lies now. */
export function seen(p: PlaceNode): Seat | undefined {
  const s = SEATS[p.id]
  if (!s) return
  const t = p.transform
  if (p.fitted?.lineup === 2 && t) {
    const at = new THREE.Vector3(...s.scan).multiplyScalar(t.scale ?? 1).applyQuaternion(new THREE.Quaternion(...(t.rotation ?? [0, 0, 0, 1])).normalize()).add(new THREE.Vector3(...(t.offset ?? [0, 0, 0])))
    const { turn = 0, size = 1 } = p.scene?.shift ?? {}
    return { ...s, feet: spun(at.toArray(), turn, size), yaw: s.yaw + turn }
  }
  const [lon, lat] = s.from
  const [x, z] = [(lon - p.position[0]) * 111320 * Math.cos((lat * Math.PI) / 180), (p.position[1] - lat) * 111195]
  const { turn = 0 } = p.scene?.shift ?? {}
  return { ...s, feet: spun([s.feet[0] + x, s.feet[1], s.feet[2] + z], turn), yaw: s.yaw + turn }
}
/** Where he stands on the walk: a spot chosen in the studio (scene.dan), or where the drone saw him. */
export function seatOf(p: PlaceNode): Seat | undefined {
  const was = seen(p)
  const own = p.scene?.dan
  if (!own) return was
  const there = !!was && Math.hypot(own.at[0] - was.feet[0], own.at[2] - was.feet[2]) < 1.5
  return { feet: own.at, yaw: own.yaw ?? (there ? was.yaw : Math.atan2(-own.at[0], -own.at[2])), sits: there && was.sits, drone: !!was, size: was?.size ?? 0 }
}
