import type { Vec3 } from '../journey'
import { type Me, type Sphere, type Track, glassOf, looks, points, trackOf } from './five'
import { spun } from './shift'
import type { Glass } from './track'
import type { Water } from './water/settings'

/** How a place is shown: places[].scene in journey.json, chosen in the studio. A missing value means the usual picture.
 *  Points are metres east, up and south of the place, like view.focus. Angles are radians, except fov. */
export interface Setup {
  /** The simple parts, see five.ts. What is shown and what free exploring stays around; where Dan was; fog, 0 to 1. The fourth is
   *  `path` below, the fifth `water`. They win over the older settings that say the same. */
  sphere?: Sphere
  me?: Me
  fog?: number
  /** The scan against the map, on top of what was measured: metres east, south and up, radians round its middle (as azimuth
   *  counts), and for phone scans a factor of size. See shift.ts. */
  shift?: { east?: number; south?: number; up?: number; turn?: number; size?: number }
  /** On the walk: metres of path from the place at which it begins to appear, stands whole, and is gone again. seconds: the least
   *  time it takes, else as fast as one walks. stop: metres further along the path (negative: earlier) where the walk stops for it. */
  come?: { from?: number; whole?: number; gone?: number; style?: 'wave' | 'fade'; seconds?: number; stop?: number }
  /** The view the walk comes down to, beside the scan. Without it: from its best side, as far off as its size asks for. The walk
   *  never goes within what is shown of the scan, so a view chosen nearer than that is seen from its edge. */
  walk?: Stand & { portrait?: Stand }
  /** Where Dan stands while the walk is here, metres from the place as it lies now. See seats.ts. */
  dan?: { at: Vec3; yaw?: number }
  /** Can Dan be found here, see hidden.ts? Then `dan` is the spot to press, and the figure of the walk stays away from it. false
   *  leaves the place out of the game, true puts one in. Without it, the list in hidden.ts decides. */
  find?: boolean
  /** Other words than those of the journey. text is kept, not shown yet. */
  about?: { name?: string; text?: string }
  /** Which settings the owner has looked at. For the studio only: build_journey.py leaves it out. */
  checked?: string[]
  /** covered: a roof but open sides. Drawn like outdoor. */
  setting?: 'outdoor' | 'indoor' | 'covered'
  /** The building it was made in. For the studio only: the journey has it beside the scene (Place.inside). */
  inside?: string
  move?: 'orbit' | 'path'
  look?: {
    /** In stops: 1 is twice as bright. */
    exposure?: number
    /** -1 bluer to 1 yellower */
    warmth?: number
    /** Neutral 1, like contrast. */
    saturation?: number
    contrast?: number
    /** Soft fog, 0 to 1, and how many metres one sees in it. Without the second it goes with the viewing distance. */
    haze?: number
    sight?: number
    /** The hour whose light falls on it, by the clocks there, 0 to 24. Without it, when it was filmed. */
    hour?: number
    /** Kept, not drawn yet. */
    vignette?: number
  }
  clean?: {
    /** Metres from the middle beyond which nothing of the scan is shown. For a phone scan it takes the place of stand.wide, see wide.ts. */
    reach?: number
    /** The middle of that circle, metres east and south of the place, and how soft its edge is: share of its radius. The middle for drone scans only. */
    middle?: [number, number]
    soft?: number
    /** The sphere of this place cuts, see ball.ts: Dan chose it. Written down beside reach, never saved. The camera goes by reach and middle. */
    ball?: boolean
    haze?: number
    /** Metres. Points larger than this are hidden. */
    largest?: number
    /** What cleans the scan up, see studio/clean/cut.js. Never in journey.json: pipeline/compress.py takes these points out of the
     *  file for good, so visitors pay nothing for it. loose: how strictly floaters are looked for, 0 to 1. */
    shapes?: Shape[]
    loose?: number
  }
  limits?: {
    /** middle, half */
    yaw?: [number, number]
    /** low, high */
    pitch?: [number, number]
    /** near, far, in metres */
    distance?: [number, number]
  }
  /** The way of the camera along the scan while scrolling: from `in` past up to eight points to `out`, looking at one point, or at one
   *  for each. seconds: how long the walk takes for it by itself, or metres: of scrolling. Without both, as long as the way is.
   *  Older ones have `keys` instead and count with move: 'path'; they are scrolled along in the same way. See track.ts. */
  path?: Partial<Track> & { loop?: 'none' | 'repeat' | 'pingpong'; keys?: Key[] }
  /** Water drawn anew over what the scan holds of it. An empty list: none, whatever data/water.json says. */
  water?: Water[]
  /** Kept, not drawn yet. */
  notes?: { at: Vec3; title: string; text?: string; view?: { azimuth?: number; pitch?: number; distance?: number; focus?: Vec3; turn?: number } }[]
}
/** A shape that takes points away, or keeps only those in it. Metres from the place, as the scan was measured: without `shift`. */
export interface Shape {
  kind: 'ball' | 'box' | 'cylinder' | 'plane'
  at: Vec3
  /** Half of what it measures along its own axes. A plane has none. */
  size?: Vec3
  /** Radians: round the upright, leaning south, leaning west. */
  turn?: Vec3
  keep?: boolean
  off?: boolean
}
/** Where a camera stands, in the numbers of a view. */
export interface Stand {
  azimuth?: number
  pitch?: number
  distance?: number
  focus?: Vec3
}
/** One view of a camera path. */
export interface Key {
  /** Share of the run, 0 to 1, always rising. */
  t: number
  eye: Vec3
  look: Vec3
  /** Upright angle in degrees. Kept, not used yet. */
  fov?: number
}

/** Colours as seen on screen, so one stop is less than a doubling of the number. x: factor, y: warmth, z: colour, w: contrast.
 *  graded() below is the same formula: scripts/check-studio.mjs compares the two. */
export const GRADED = /* glsl */ `
vec3 graded(vec3 c, vec4 g) {
  if (g == vec4(1.0, 0.0, 1.0, 1.0)) return c;
  c *= g.x * vec3(1.0 + 0.18 * g.y, 1.0, 1.0 - 0.18 * g.y);
  c = mix(vec3(dot(c, vec3(0.30, 0.55, 0.15))), c, g.z);
  return max((c - 0.5) * g.w + 0.5, 0.0);
}
`
export type Grade = [number, number, number, number]
export const gradeOf = (s?: Setup): Grade => [2 ** ((s?.look?.exposure ?? 0) / 2.2), s?.look?.warmth ?? 0, s?.look?.saturation ?? 1, s?.look?.contrast ?? 1]
export function graded([r, g, b]: Vec3, [x, y, z, w]: Grade): Vec3 {
  if (x === 1 && y === 0 && z === 1 && w === 1) return [r, g, b]
  const c = [r * x * (1 + 0.18 * y), g * x, b * x * (1 - 0.18 * y)]
  const lum = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15
  return c.map((v) => Math.max((lum + (v - lum) * z - 0.5) * w + 0.5, 0)) as Vec3
}

/** Sizes in metres between which large points of a drone scan fade out. */
export const largest = (s?: Setup): [number, number] => (s?.clean?.largest ? [s.clean.largest * (1.6 / 3.6), s.clean.largest] : [1.6, 3.6])

/** Lowest and highest angle at which somebody looking closely can stand, where nobody chose other ones (limits.pitch). */
export const PITCH: [number, number] = [0.04, 1.35]
/** Share of the shown circle over which it fades out. */
export const SOFT = 0.15
/** Metres of path with which a scan comes and goes, where only some of the numbers were chosen. */
export const COME = { from: 400, whole: 0, gone: 400 }
/** How far a scan has risen, `ds` metres past the place on the path. Undefined: the walk decides as usual. */
export function coming(s: Setup | undefined, ds: number) {
  const c = s?.come
  if (c?.from === undefined && c?.whole === undefined && c?.gone === undefined) return
  const { from, whole, gone } = { ...COME, ...c }
  // It goes in the same way as it came.
  const [out, full] = ds < 0 ? [from, whole] : [gone, (gone * whole) / Math.max(from, 1)]
  return Math.min(1, Math.max(0, (out - Math.abs(ds)) / Math.max(out - full, 1)))
}

/** The older kind of camera path, given as views. */
export const pathOf = (s?: Setup) => (s?.move === 'path' && s.path?.keys && s.path.keys.length > 1 ? { seconds: 12, ...s.path, keys: s.path.keys } : undefined)
const point = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
/** The sphere of this place as it lies now, turned and made larger with it. It cuts nothing by itself: whoever writes down a sphere
 *  that Dan chose says so in `clean` as well (parts.py, five.ts). */
export function roundOf(s?: Setup) {
  const q = s?.sphere
  return q && point(q.c) && q.r > 0 ? { c: moved(q.c, s), r: q.r * (s!.shift?.size ?? 1) } : undefined
}
/** The ball outside of which nothing of the scan is drawn, metres from the place as it lies now. */
export const ballOf = (s?: Setup) => (s?.clean?.ball ? roundOf(s) : undefined)
/** That ball was only worked out, and the switch of the studio lays it on: then it takes away from what is shown and never adds to it. */
export const takes = (s?: Setup) => !!ballOf(s) && s?.clean?.reach === undefined
/** The parts are written down as the scan was measured, before somebody turned it or made it larger by hand. */
const moved = (v: Vec3, s?: Setup) => (s?.shift?.turn || s?.shift?.size ? spun(v, s.shift.turn, s.shift.size) : v)
/** The way of the camera along this place as it lies now: chosen as a path, or in one of the older ways. */
export function wayOf(s?: Setup): { eyes: Vec3[]; looks?: Vec3[]; glass?: Glass[]; seconds?: number; metres?: number } | undefined {
  const t = trackOf(s)
  if (!t || !points(t).every(point)) return
  const to = t.look && looks(t, t.in)
  return { eyes: points(t).map((v) => moved(v, s)), looks: to?.every(point) ? to.map((v) => moved(v, s)) : undefined, glass: glassOf(t), seconds: t.seconds, metres: t.metres }
}
export { fogOf, said } from './five'
