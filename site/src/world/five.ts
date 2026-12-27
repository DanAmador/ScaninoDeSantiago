import * as THREE from 'three'
import type { Vec3 } from '../journey'
import type { Setup } from './setup'
import { spun, unspun } from './shift'
import { each } from './film'
import { type Glass, type Track as Way, from, laid } from './track'

// The five simple parts of a scan (docs/scene-settings.md): sphere, path, me, water, fog. Only numbers, nothing is drawn here.
// What was saved before there were such parts is read as if it had been said with them. All in metres east, up, south
// of the place, as the scan was measured: before somebody turned it or made it larger by hand (scene.shift).

export interface Sphere { c: Vec3; r: number }
/** The way of the camera along the scan while scrolling. look: one spot, or one for each point of the way. lens, blur, fog: the same, see film.ts. */
export interface Track { in: Vec3; via?: Vec3[]; out: Vec3; look?: Vec3 | Vec3[]; lens?: number | number[]; blur?: number | number[]; fog?: number | number[]; seconds?: number; metres?: number }
/** Where Dan was while recording. sure: 0 to 1. Never drawn for visitors. */
export interface Me { at: Vec3; from: 'recording' | 'seen' | 'guess'; sure: number }
/** The part that has a middle, a dot or a number of its own. */
export type Name = 'sphere' | 'path' | 'me' | 'water' | 'fog'
export const NAMES: Name[] = ['sphere', 'path', 'me', 'water', 'fog']

/** Is it said here, in the new words or in the old ones? */
export const said = (s: Setup | undefined, name: Name) =>
  !!s && (name === 'sphere' ? !!s.sphere || s.clean?.reach !== undefined || !!s.clean?.middle
  : name === 'path' ? !!s.path?.in || !!s.path?.keys || !!s.walk
  : name === 'me' ? !!s.me || !!s.dan
  : name === 'fog' ? s.fog !== undefined || s.look?.haze !== undefined
  : s.water !== undefined)

/** The sphere. usual: the one worked out from the size of the scan, for whatever is not said. Old values were chosen where the scan
 *  lies now, the parts count as it was measured (`shift`), so they are turned back. */
export function sphereOf(s: Setup | undefined, usual: Sphere): Sphere {
  if (s?.sphere) return s.sphere
  const { reach, middle } = s?.clean ?? {}
  const c = middle ? unspun([middle[0], 0, middle[1]], s?.shift) : usual.c
  return { c: [c[0], usual.c[1], c[2]], r: reach === undefined ? usual.r : reach / (s?.shift?.size ?? 1) }
}
export const fogOf = (s?: Setup) => Math.min(1, Math.max(0, s?.fog ?? s?.look?.haze ?? 0))
/** The fog a film view brings with it, 0 to 1. A fog that was said for the scan counts alone, also none at all. */
export const airOf = (s?: Setup) => (said(s, 'fog') || !s?.path?.in ? 0 : Math.max(0, ...(glassOf(s.path as Track) ?? []).map((g) => g.fog ?? 0)))
/** The old spot of the drawn figure was put there by hand. */
export const meOf = (s?: Setup): Me | undefined => s?.me ?? (s?.dan && { at: unspun(s.dan.at, s.shift), from: 'seen', sure: 1 })

const V = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2])
/** How far to both sides, and how much further away there, an old view of the walk is passed. pipeline/parts.py says the same. */
const [SWEEP, WIDER] = [0.5, 1.3]
/** The path. An old camera path keeps its ends and up to three views between them. An old view of the walk is the middle of one that
 *  leads past it, round the way the worked-out one goes (found). */
export function trackOf(s: Setup | undefined, found?: Track, usual: Vec3 = [0, 2, 0]): Track | undefined {
  const p = s?.path
  if (p?.in && p.out) return p as Track
  const back = (v: Vec3) => unspun(v, s?.shift)
  const k = p?.keys
  if (k && k.length > 1) {
    const n = Math.min(3, k.length - 2)
    const l = [k[0], ...Array.from({ length: n }, (_, i) => k[Math.round(((i + 1) * (k.length - 1)) / (n + 1))]), k[k.length - 1]]
    return { in: back(l[0].eye), via: l.slice(1, -1).map((q) => back(q.eye)), out: back(l[l.length - 1].eye), look: l.map((q) => back(q.look)), ...(p.seconds && { seconds: p.seconds }) }
  }
  const w = s?.walk
  if (w?.azimuth === undefined || !w.distance) return
  const mid = w.focus ?? spun(s?.sphere?.c ?? usual, s?.shift?.turn, s?.shift?.size)
  const at = (q: Vec3) => Math.atan2(q[0] - usual[0], q[2] - usual[2])
  const side = found && Math.sin(at(found.out) - at(found.in)) < 0 ? -1 : 1
  const eye = (k: number) => back(from(mid, w.azimuth! + k * SWEEP * side, w.pitch ?? 0.3, w.distance! * (k ? WIDER : 1)))
  return { in: eye(-1), via: [eye(0)], out: eye(1), look: back(mid) }
}

/** All points of the way, in order. */
export const points = (t: Track): Vec3[] => [t.in, ...(t.via ?? []), t.out]
/** What each of them looks at. */
export function looks(t: Track, mid: Vec3): Vec3[] {
  const n = points(t).length
  const l = t.look ?? mid
  return Array.isArray(l[0]) ? Array.from({ length: n }, (_, i) => (l as Vec3[])[Math.min(i, l.length - 1)]) : Array.from({ length: n }, () => l as Vec3)
}
/** Lens and blur at each of them. Nothing, where the path says nothing of either. */
export const glassOf = (t: Track): Glass[] | undefined => each(t, points(t).length)
const known = new WeakMap<Track, Map<string, Way | undefined>>()
function wayAlong(t: Track, mid: Vec3, back = 1): Way | undefined {
  let ways = known.get(t)
  if (!ways) known.set(t, (ways = new Map()))
  const key = back + (t.look ? '' : mid.join())
  if (!ways.has(key)) ways.set(key, laid(points(t), looks(t, mid), back, glassOf(t)))
  return ways.get(key)
}
/** The camera after this share of the way, 0 to 1. The same movement as on the walk: both come from laid() in track.ts.
 *  mid: the middle of the sphere. back: see stepBack(). */
export function ride(t: Track, share: number, mid: Vec3, back = 1): { eye: THREE.Vector3; look: THREE.Vector3 } & Partial<Glass> {
  const q = wayAlong(t, mid, back)?.at(Math.min(1, Math.max(0, share)))
  if (q) return { ...q, eye: V(q.eye), look: V(q.look) }
  // It leads through what it looks at, and the walk does not go it. For the studio, which still has to show it: straight from point to point.
  const [l, to] = [points(t), looks(t, mid)]
  const u = Math.min(1, Math.max(0, share)) * (l.length - 1)
  const i = Math.min(l.length - 2, Math.floor(u))
  return { eye: V(l[i]).lerp(V(l[i + 1]), u - i), look: V(to[i]).lerp(V(to[i + 1]), u - i) }
}
/** Is it a way that the walk can go? */
export const leads = (t: Track, mid: Vec3) => !!wayAlong(t, mid)
/** At which share of the way each point is passed: also where the way crosses itself, or comes by the same spot twice. */
export function sharesOf(t: Track, mid: Vec3, back = 1): number[] {
  const n = points(t).length
  const l = wayAlong(t, mid, back)?.dots
  return !l ? points(t).map((_, i) => i / (n - 1)) : l.length === n ? l : [0, 1]
}

/** Dan's own settings win over the worked-out ones, also when they were said in the old words: then the worked-out part goes. */
export function yields(base: Setup | undefined, own: Setup | undefined): Setup | undefined {
  if (!base || !own) return base
  const out = { ...base }
  if (said(own, 'sphere') && !own.sphere) delete out.sphere
  if (said(own, 'path') && !own.path?.in && out.path) {
    const { in: _, via: _v, out: _o, look: _l, lens: _e, blur: _b, fog: _f, metres: _m, ...rest } = out.path
    if (Object.keys(rest).length > 1) out.path = rest
    else delete out.path
  }
  if (said(own, 'me') && !own.me) delete out.me
  if (said(own, 'fog') && own.fog === undefined) delete out.fog
  return out
}
/** Where the scan ends when Dan has chosen the sphere: said in the old words too, as pipeline/parts.py does for visitors. A sphere that
 *  was only worked out cuts nothing, unless somebody wants to see what it would keep: then it cuts, and the camera does not go by it.
 *  only: the switch over the picture of the studio, see world.ts. false: nothing is cut. */
export function cut(s: Setup | undefined, own: Setup | undefined, only?: boolean): Setup | undefined {
  if (only === false && s?.clean?.ball) {
    const { reach: _r, middle: _m, ball: _b, ...clean } = s.clean
    return { ...s, clean }
  }
  if (!s?.sphere || only === false) return s
  if (!own?.sphere) return only ? { ...s, clean: { ...s.clean, ball: true } } : s
  const { turn, size = 1 } = s.shift ?? {}
  const [x, , z] = spun(s.sphere.c, turn, size)
  return { ...s, clean: { ...s.clean, reach: s.sphere.r * size, middle: [x, z], ball: true } }
}
