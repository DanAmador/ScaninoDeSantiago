import type { Shape } from '../../world/setup'
import type { Place } from '../../journey'
import { type Judged, type Points, axes, judge, limit, read, sift } from './cut.js'

// Reads the file of a scan a second time, away from the page, and counts on every single point of it: what the page draws may
// be a coarser picture. The same numbers come out of the build step for visitors.

export type Ask = { job: number; url: string; transform: Place['transform'] } & (
  | { what: 'count'; shapes: Shape[]; loose: number }
  | { what: 'score' }
  /** Which points go, one number for each. For the test against the graphics card. */
  | { what: 'gone'; shapes: Shape[]; loose: number }
  /** What floats at this spot, metres from the place. turn: the axes it is measured along. */
  | { what: 'group'; at: [number, number, number]; turn?: [number, number, number] }
)
export interface Count {
  /** Points of the file, and how many of them go. */
  n: number
  all: number
  /** For each shape of the list. */
  each: number[]
  loose: number
  /** Of those: lonely, large, far. */
  why: [number, number, number]
  /** There is sky or land far behind, which is left alone. */
  backdrop: boolean
}
interface Known { points: Points; judged?: Judged }
const known = new Map<string, Promise<Known>>()
/** The last two are kept: one more would be a hundred megabytes on a phone. */
function get(url: string) {
  let k = known.get(url)
  if (!k) {
    k = fetch(url).then(async (r) => {
      if (!r.ok || !r.body) throw new Error(`${r.status}`)
      const b = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
      return { points: read(b) }
    })
    k.catch(() => known.delete(url))
    known.set(url, k)
    if (known.size > 2) known.delete(known.keys().next().value!)
  }
  return k
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  const say = (answer: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage({ job: data.job, answer }, move)
  try {
    const k = await get(data.url)
    if (data.what === 'count') {
      if (data.loose > 0) k.judged ??= judge(k.points)
      const { gone: _, ...rest } = sift(k.points, data.shapes, data.transform, data.loose, data.loose > 0 ? k.judged!.score : undefined)
      const why: Count['why'] = [0, 0, 0]
      if (data.loose > 0) {
        const { score, why: rule } = k.judged!
        const from = limit(data.loose)
        for (let i = 0; i < score.length; i++) if (score[i] >= from) why[rule[i]]++
      }
      return say({ ...rest, n: k.points.n, why, backdrop: !!k.judged?.backdrop } satisfies Count)
    }
    k.judged ??= judge(k.points)
    if (data.what === 'gone') return say(sift(k.points, data.shapes, data.transform, data.loose, k.judged.score).gone)
    if (data.what === 'score') {
      const s = k.judged.score.slice()
      return say(s, [s.buffer])
    }
    // Into the file's own axes, look there, and measure what was found in metres again.
    const { transform: t } = data
    const back = place(t)
    const p = back.to(data.at)
    const g = k.judged.group(p)
    if (!g) return say(undefined)
    const a = axes(data.turn)
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const [x, y, z, s] of g.points) {
      const q = back.from([x, y, z])
      a.forEach((v, i) => {
        const d = v[0] * q[0] + v[1] * q[1] + v[2] * q[2]
        lo[i] = Math.min(lo[i], d - s * back.scale)
        hi[i] = Math.max(hi[i], d + s * back.scale)
      })
    }
    const mid = lo.map((v, i) => (v + hi[i]) / 2)
    const edge = g.cell * back.scale * 0.5
    say({ at: [0, 1, 2].map((c) => a[0][c] * mid[0] + a[1][c] * mid[1] + a[2][c] * mid[2]), size: lo.map((v, i) => (hi[i] - v) / 2 + edge) })
  } catch (e) {
    say({ error: String(e) })
  }
}

/** From the file's axes to metres from the place, and back. */
function place(t: Place['transform']) {
  const { scale = 1, rotation: [x, y, z, w] = [0, 0, 0, 1], offset = [0, 0, 0] } = t ?? {}
  const spin = (v: number[], s: number) => {
    const [a, b, c] = [x * s, y * s, z * s]
    const u = [2 * (b * v[2] - c * v[1]), 2 * (c * v[0] - a * v[2]), 2 * (a * v[1] - b * v[0])]
    return [v[0] + w * u[0] + b * u[2] - c * u[1], v[1] + w * u[1] + c * u[0] - a * u[2], v[2] + w * u[2] + a * u[1] - b * u[0]]
  }
  return { scale, from: (v: number[]) => spin(v, 1).map((q, i) => q * scale + offset[i]), to: (v: number[]) => spin(v.map((q, i) => (q - offset[i]) / scale), -1) }
}
