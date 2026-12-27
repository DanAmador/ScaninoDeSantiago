import type { PlaceNode, SplatInfo, Vec3 } from '../journey'
import { ballOf, takes } from './setup'
import { measured } from './shapes'
import { spun } from './shift'
import { smooth } from './way'

// A phone scan holds more than its subject: ground, bushes and trees around it. Two radii say what becomes of it. `stand.edge` is the
// subject with a piece of ground; the camera of the walk stays outside of that. `stand.wide` is how far the scan is shown.

/** places[].stand.wide. Metres are those of the scan as it was measured; scene.shift turns and enlarges them with it. */
export interface Wide {
  /** Metres from the subject up to which the scan is shown on the walk. A list: one for each direction, evenly round, the first to
   *  the south, then turning east, as azimuth counts. In between they run into each other. Without it, but with close (a room):
   *  only the subject on the walk. */
  r?: number | number[]
  /** The same for whoever looks closer, and stands in it. Without it 1.5 times as far. */
  close?: number | number[]
  /** Share of the radius over which the rim breaks up. */
  soft?: number
  /** Metres above its ground from which on nothing is shown. Without it stand.top for the subject, and `over` around it. */
  top?: number
  /** The same for what stands around the subject, if that is another height: a statue under a low branch, with houses behind it. Without
   *  it as `top`, or else 12 m, and more beside something tall. */
  over?: number
  /** Metres up to which the ground of the subject always stays: stand.edge. Less, or a list by direction as in r, takes away a blur that
   *  stands inside of that; r and close may then be as small. The camera keeps to stand.edge all the same. */
  core?: number | number[]
  /** 0 to 1: how far light and colour of the surroundings are brought to those of the subject's own ground. */
  even?: number
  /** 0 to 1: how far what stands between the camera and the subject steps aside. */
  aside?: number
  /** Metres between which points count as too large to be more than a blur. In rooms 3 and 6: a wall is made of large ones. */
  blur?: [number, number]
  /** 0 to 1: how strictly pale pieces of sky are taken away. 0 in rooms. */
  sky?: number
  /** 0 to 1: how far the drawn trees behind it step back into the shade, or two kinds of wood lie over each other. */
  wood?: number
}
/** What bubble.mjs measured of the surroundings: its patch lies round the middle of the subject. */
export interface Around {
  n: number
  cell: number
  /** Metres east and south of the place. */
  at: [number, number]
  /** Colour of the subject's ground against that of the surroundings. */
  tone: [number, number, number]
  url?: string
}

const TURN = Math.PI * 2
/** Radius of a list in one direction. */
export function ringAt(r: number | number[], a: number) {
  if (typeof r === 'number') return r
  const u = ((((a / TURN) % 1) + 1) % 1) * r.length
  const i = Math.floor(u) % r.length
  const f = u - Math.floor(u)
  return r[i] + (r[(i + 1) % r.length] - r[i]) * f * f * (3 - 2 * f)
}
export interface Shown {
  /** Metres from the middle of the subject, for a direction: on the walk, and for whoever looks closer. */
  r: (a: number) => number
  close: (a: number) => number
  /** Up to here the ground of the subject stays, whatever was measured. */
  core: (a: number) => number
  /** The largest and the mean of r, and of close. */
  most: number
  mean: number
  far: number
  broad: number
  soft: number
  /** Metres above the ground: on the walk, and closer. A room shown as its subject alone keeps the lower one of stand.top there. */
  low: number
  top: number
  /** The subject of a room without its ceiling: as low as this while only the subject is shown, see open. */
  alone: number
  /** What stands around the subject. */
  over: number
  even: number
  aside: number
  blur: [number, number]
  sky: number
  wood: number
}
export const TOP = 12
/** How far a phone scan is shown, if that is further than its subject. "Show only up to" of the studio wins over everything measured. */
export function shownOf(p: PlaceNode, info?: SplatInfo): Shown | undefined {
  if (!info?.around || !p.transform || p.transformCertain !== false) return
  const ball = ballOf(p.scene)
  if (ball) return within(p, info, ball)
  const { wide = {}, top, end, tall = 0 } = p.stand ?? {}
  const { turn = 0, size = 1 } = p.scene?.shift ?? {}
  const chosen = p.scene?.clean?.reach
  const edge = measured(p, info).edge * size
  if (chosen !== undefined ? chosen <= edge : !(wide.r || wide.close)) return
  // A chosen sphere may have another middle than the subject: how far its edge is from there, in each direction.
  const mid = p.scene?.clean?.middle
  const focus = spun(measured(p, info).focus, turn, size)
  const [dx, dz] = mid ? [mid[0] - focus[0], mid[1] - focus[2]] : [0, 0]
  const round = (a: number) => {
    const along = dx * Math.sin(a) + dz * Math.cos(a)
    return along + Math.sqrt(Math.max(0, along ** 2 + chosen! ** 2 - dx ** 2 - dz ** 2))
  }
  // No further than its ground was measured, with room for the land to come up to it.
  const { n, cell } = info.around
  const limit = n * cell * size * 0.5 * 0.86
  const core = wide.core === undefined || chosen !== undefined ? () => edge : (a: number) => Math.min(edge, ringAt(wide.core!, a - turn) * size)
  const ring = (r: number | number[], k: number) => (a: number) => Math.min(limit, Math.max(core(a), ringAt(r, a - turn) * k))
  const r = chosen === undefined ? ring(wide.r ?? 0, size) : (a: number) => Math.min(limit, Math.max(core(a), round(a)))
  // For somebody closer it never shrinks.
  const more = chosen === undefined && (wide.close !== undefined ? ring(wide.close, size) : ring(wide.r!, 1.5 * size))
  const close = more ? (a: number) => Math.max(r(a), more(a)) : r
  const all = (f: (a: number) => number) => Array.from({ length: 64 }, (_, i) => f((i / 64) * TURN))
  const [walk, near] = [all(r), all(close)]
  const high = Math.max(TOP, 1.5 * tall)
  const indoor = p.scene?.setting === 'indoor'
  const low = (end?.[1] ?? (chosen === undefined && !wide.r ? top ?? wide.top ?? high : wide.top ?? top ?? high)) * size
  return {
    r, close, core, most: Math.max(...walk), mean: walk.reduce((a, b) => a + b) / 64, far: Math.max(...near), broad: near.reduce((a, b) => a + b) / 64,
    soft: p.scene?.clean?.soft ?? wide.soft ?? 0.3, top: (end?.[1] ?? wide.top ?? top ?? high) * size, low, alone: indoor && !end ? Math.min(low, (top ?? (tall ? 1.3 * tall : high)) * size) : low, over: (wide.over ?? wide.top ?? high) * size,
    even: wide.even ?? 0.5, aside: wide.aside ?? 1, blur: wide.blur ?? (indoor ? [3, 6] : [0.6, 1.4]), sky: wide.sky ?? (indoor ? 0 : 0.8), wood: wide.wood ?? 0.5,
  }
}

/** The ball of the sphere cuts the points by itself, see ball.ts. So all is as without it: how far a scan is good was measured for each
 *  direction, and beyond that there are blurs and bare ground. Only a ball that Dan made larger than the furthest of that shows more, with
 *  room for the rim to break up outside of it. */
function within(p: PlaceNode, info: SplatInfo, { c, r }: { c: Vec3; r: number }): Shown | undefined {
  const { reach: _r, middle: _m, ball: _b, ...clean } = p.scene!.clean!
  const without = (reach?: number, middle?: [number, number]) => shownOf({ ...p, scene: { ...p.scene, clean: { ...clean, reach, middle } } }, info)
  const plain = without()
  const { edge, focus } = measured(p, info)
  const { turn, size = 1 } = p.scene?.shift ?? {}
  const [x, , z] = spun(focus, turn, size)
  const [dx, dz] = [c[0] - x, c[2] - z]
  if (takes(p.scene) || Math.hypot(dx, dz) + r <= 1.05 * edge * size) return plain
  const more = without(r * 1.6, [c[0], c[2]])
  if (!plain || !more) return plain ?? more
  const all = (f: (a: number) => number) => Array.from({ length: 64 }, (_, i) => f((i / 64) * TURN))
  const further = (own: (a: number) => number) => (a: number) => {
    const along = dx * Math.sin(a) + dz * Math.cos(a)
    const to = along + Math.sqrt(Math.max(0, along ** 2 + r ** 2 - dx ** 2 - dz ** 2))
    return own(a) + Math.max(0, more.r(a) - own(a)) * smooth(plain.most, 1.3 * plain.most, to)
  }
  const [to, close] = [further(plain.r), further(plain.close)]
  const [walk, near] = [all(to), all(close)]
  return { ...plain, r: to, close, most: Math.max(...walk), mean: walk.reduce((a, b) => a + b) / 64, far: Math.max(...near), broad: near.reduce((a, b) => a + b) / 64 }
}

/** The land round a scan makes room for it only where the ball of its sphere meets the ground. at: the middle of the subject. */
export function narrowed(s: Shown, at: { x: number; z: number }, { c, r }: { c: Vec3; r: number }): Shown {
  const [dx, dz] = [c[0] - at.x, c[2] - at.z]
  const wide = Math.max(0, r ** 2 - c[1] ** 2)
  const round = (a: number) => {
    const along = dx * Math.sin(a) + dz * Math.cos(a)
    return Math.max(0, along + Math.sqrt(Math.max(0, along ** 2 + wide - dx ** 2 - dz ** 2)))
  }
  const [to, close] = [(a: number) => Math.min(s.r(a), round(a)), (a: number) => Math.min(s.close(a), round(a))]
  const mean = (f: (a: number) => number) => Array.from({ length: 64 }, (_, i) => f((i / 64) * TURN)).reduce((a, b) => a + b) / 64
  return { ...s, r: to, close, mean: mean(to), broad: mean(close) }
}

/** Metres from the middle of the subject to which a scan is shown while its surroundings come (open: 0 to 1) or go again. */
export const disc = (s: Shown, edge: number, open: number, closer: boolean) => (open > 0.999 ? 1e4 : edge + (1.25 * (closer ? s.far : s.most) - edge) * open)

const noise = (x: number, z: number) => {
  const h = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v) }
  const [i, j] = [Math.floor(x), Math.floor(z)]
  const [f, g] = [smooth(0, 1, x - i), smooth(0, 1, z - j)]
  return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g
}
/** The patch of the surroundings, as large as the scan stands now, with its cover ending at the rim, which is ragged like the border
 *  of a meadow. walk and close: the same ground with either cover. */
export function rimmed(raw: Uint8Array, { n, cell, tone }: Pick<Around, 'n' | 'cell' | 'tone'>, s: Shown, size: number, edge: number) {
  const walk = raw.slice()
  const from = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const to = new DataView(walk.buffer)
  const gain = tone.map((v) => v ** s.even)
  const step = cell * size
  const near = new Uint8Array(n * n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const [x, z] = [(i + 0.5 - n / 2) * step, (j + 0.5 - n / 2) * step]
      const [d, a] = [Math.hypot(x, z), Math.atan2(x, z)]
      const core = s.core(a)
      const cover = (r: number) => {
        const wave = 1 + 0.22 * (noise((x / r) * 3.1 + 7, (z / r) * 3.1 + 3) - 0.5) + 0.16 * (noise((x / r) * 9 + 1, (z / r) * 9 + 5) - 0.5)
        // The ground of the subject itself always stays.
        return Math.max(smooth(core, core * 0.8, d), (raw[k * 4 + 3] / 255) * smooth(1, 1 - s.soft, d / (r * wave)))
      }
      near[k] = Math.round(255 * cover(s.close(a)))
      walk[k * 4 + 3] = Math.round(255 * cover(s.r(a)))
      const far = smooth(edge * 0.9, edge * 1.8, d)
      for (let c = 0; c < 3; c++) walk[k * 4 + c] = Math.min(255, raw[k * 4 + c] * (1 + (gain[c] - 1) * far))
      to.setInt16((n * n * 2 + k) * 2, Math.round(from.getInt16((n * n * 2 + k) * 2, true) * size), true)
    }
  const close = walk.slice()
  for (let k = 0; k < n * n; k++) close[k * 4 + 3] = near[k]
  return { walk, close, gain: gain as [number, number, number], cell: step }
}
