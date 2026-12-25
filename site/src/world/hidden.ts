import * as THREE from 'three'
import type { PlaceNode, Vec3 } from '../journey'
import { SEATS, seen } from './seats'
import { spun } from './shift'

/** The game: Dan is somewhere in the scans of their own drone. Whoever presses on them there has found them.
 *
 *  Feet in the axes of the scan, metres east, north and up, and how tall Dan is there, sitting or standing: from _work/me/me.json.
 *  Only spots that were measured from the photos, and where somebody can be made out in the finished scan from a view that visitors
 *  can reach (tests/find.mjs, "views", takes the pictures to judge that by). Some scans hold them twice: both count, as one place. */
interface Spot {
  scan: Vec3
  tall: number
}
export const HIDDEN: Record<string, Spot[]> = {
  // Leaning on the wall by the square. Dan also sat on the stone post beside it, but that did not stay in the scan.
  'drone-0001': [{ scan: [1.38, 15.93, -46.39], tall: 1.82 }],
  'drone-0009': [{ scan: [0.24, 12.46, -10.76], tall: 1.7 }],
  'drone-0062': [{ scan: [25.71, -2.19, -36.64], tall: 1.34 }],
  'drone-0090': [{ scan: [4.96, 46.8, -41.21], tall: 1.2 }],
  'drone-0095': [{ scan: [55.95, -0.88, -66.43], tall: 1.77 }],
  'drone-0097': [{ scan: [-78.77, 0.53, -56.91], tall: 1.17 }],
}
// Looked at and left out: 0071 (Tui) shows only a blur there, 0092 (Fisterra) and 0098 (Muxia) end before that spot.

/** Metres east, up and south of the place, as the scan stands now. */
export interface Hiding {
  feet: Vec3
  tall: number
}

/** The owner put this place into the game or took it out (scene.find); otherwise the list above decides.
 *  Never a phone scan: Dan held the phone, and is in none of them. */
export const plays = (p: PlaceNode) => p.id.startsWith('drone') && !!p.splat && (p.scene?.find ?? !!HIDDEN[p.id]) && hidings(p).length > 0

/** Where Dan can be found here. A spot chosen in the studio (scene.dan) stands for all others. */
export function hidings(p: PlaceNode): Hiding[] {
  const known = HIDDEN[p.id] ?? []
  const own = p.scene?.dan
  if (own) return [{ feet: own.at, tall: known[0]?.tall ?? 1.75 }]
  const t = p.transform
  // Splats from before the photos were lined up anew have other axes. For two of them the spot was read from the splat itself.
  if (p.fitted?.lineup !== 2 || !t) {
    const was = SEATS[p.id] && known.length ? seen(p) : undefined
    return was ? [{ feet: was.feet, tall: was.sits ? 1.3 : 1.75 }] : []
  }
  const { turn = 0, size = 1 } = p.scene?.shift ?? {}
  const q = new THREE.Quaternion(...(t.rotation ?? [0, 0, 0, 1])).normalize()
  return known.map(({ scan, tall }) => ({
    feet: spun(new THREE.Vector3(...scan).multiplyScalar(t.scale ?? 1).applyQuaternion(q).add(new THREE.Vector3(...(t.offset ?? [0, 0, 0]))).toArray(), turn, size),
    tall: tall * size,
  }))
}

// ---- what somebody has found, in this browser and nowhere else
const KEY = 'camino-found'
const read = (): string[] => {
  try {
    const l: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
let met = read()
/** How many places are found out of how many. One that has left the game since does not count. */
export function tally(places: PlaceNode[]) {
  const all = places.filter(plays)
  return { found: all.filter((p) => met.includes(p.id)).length, of: all.length }
}
export const foundAt = (id: string) => met.includes(id)
export function keep(id: string) {
  // Another window may have found more in the meantime.
  met = [...new Set([...met, ...read(), id])]
  try {
    localStorage.setItem(KEY, JSON.stringify(met))
  } catch {
    // Private windows may keep nothing. Then it is known until the page is closed.
  }
}
