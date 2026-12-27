import type { Vec3 } from '../journey'
import { angle, between, eased, open } from './film'

/** The way of the camera along a scan: a smooth curve for the eye and one for what it looks at, metres east, up and south of the
 *  place. t runs from 0 to 1 at an even pace. Before and after that it goes straight on, so that the way to a scan and the way from
 *  it can run into the curve without a bend or a halt. Nothing here draws (tests/scroll.mjs). */
export interface Track {
  at: (t: number) => { eye: Vec3; look: Vec3 } & Partial<Glass>
  /** How much passes in the picture: 1 is as far as the thing looked at is away, or a turn of one radian. */
  long: number
  /** Radians it turns round what it looks at, all told. */
  round: number
  /** From how far it looks, at the most and at the least. */
  far: number
  near: number
  /** The share of the way at which each point is passed. */
  dots: number[]
  /** Only where the way looks at several things in turn: does it look at one of them here, or is it on its way to the next? */
  rests?: (t: number) => boolean
  /** Those things, and from how far the eye passes the nearest of them, looked at or not. */
  spots?: Vec3[]
  by?: number
}

/** What the camera does besides moving, see film.ts: upright angle of its lens in degrees, and how soft the picture is before and
 *  behind what it looks at, 0 to 1. fog: that of the low view itself, 0 to 1, see airOf() in five.ts. */
export interface Glass { lens: number; blur: number; fog?: number }

const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** The least distance between the eye and what it looks at. Closer than that a direction means nothing. */
const LEAST = 0.3

/** Can this be a path? Every point looks at something. */
export const sound = (eyes: Vec3[], looks: Vec3[]) => eyes.length > 1 && eyes.every((e, i) => apart(e, looks[i]) > LEAST)

// ---- several things to look at
/** Spots this near to each other are one thing. */
const SAME = 0.02
export const alike = (a: Vec3, b: Vec3) => a.every((v, k) => Math.abs(v - b[k]) < SAME)
/** The things a path looks at, in the order in which they come, each with the numbers of the points that look at it. */
export function things(looks: Vec3[]): { at: Vec3; dots: number[] }[] {
  const out: { at: Vec3; dots: number[] }[] = []
  looks.forEach((p, i) => { const had = out.find((q) => alike(q.at, p)); had ? had.dots.push(i) : out.push({ at: p, dots: [i] }) })
  return out
}
/** Seen from the way they lie further apart than this (as a share of the least distance): two things, and not one looked at a little higher. */
const WIDE = 0.35
const several = (eyes: Vec3[], looks: Vec3[]) => {
  const l = things(looks)
  const least = Math.min(...eyes.map((e, i) => apart(e, looks[i])))
  return l.length > 1 && l.some((a) => l.some((b) => apart(a.at, b.at) > WIDE * least)) ? l.length : 0
}
const around = (v: number) => Math.atan2(Math.sin(v), Math.cos(v))
/** The direction from what is looked at to the eye, as the numbers of a view. */
const seenFrom = (eye: Vec3, look: Vec3) => {
  const [x, y, z] = eye.map((v, k) => v - look[k])
  const dist = Math.max(1e-6, Math.hypot(x, y, z))
  return { az: Math.atan2(x, z), pitch: Math.asin(Math.min(1, Math.max(-1, y / dist))), dist }
}
/** From one thing to the next the head is turned: from the direction of the one to that of the other, both as they are seen from where the
 *  eye is at that moment. On a straight line from the one to the other the spot looked at could run right past the eye, and the picture
 *  would whirl round. From a point to the next that looks at the same thing nothing but that is looked at. */
function turning(eye: (t: number) => Vec3, ts: number[], looks: Vec3[]) {
  const M = 32
  const ways = looks.slice(1).map((b, i) => {
    const a = looks[i]
    if (alike(a, b)) return
    const [from, long] = [ts[i], ts[i + 1] - ts[i]]
    const off = Array.from({ length: M + 1 }, (_, k) => { const e = eye(from + (long * k) / M); return around(seenFrom(e, b).az - seenFrom(e, a).az) })
    for (let k = 1; k <= M; k++) off[k] = off[k - 1] + around(off[k] - off[k - 1])
    // The short way round, as it is half way. Where both are about as long, over what lies ahead: so one goes between two things and looks at one after the other.
    const mid = off[M / 2]
    let round = around(mid) - mid
    const [e, p, q] = [eye(from + long / 2), eye(from + long * 0.45), eye(from + long * 0.55)]
    const [x, z] = [q[0] - p[0], q[2] - p[2]]
    const ahead = (turn: number) => { const az = seenFrom(e, a).az + turn / 2; return -(Math.sin(az) * x + Math.cos(az) * z) / (Math.hypot(x, z) || 1) }
    const short = mid + round
    const other = short - Math.sign(short || 1) * 2 * Math.PI
    if (Math.abs(other) - Math.abs(short) < 1.2 && ahead(other) > ahead(short) + 0.3) round += other - short
    return off.map((v) => v + round)
  })
  return (t: number): Vec3 => {
    if (t <= 0) return looks[0]
    if (t >= 1) return looks[looks.length - 1]
    let i = 0
    while (i < ways.length - 1 && t > ts[i + 1]) i++
    const way = ways[i]
    if (!way) return looks[i]
    const u = (t - ts[i]) / (ts[i + 1] - ts[i])
    const w = u * u * (3 - 2 * u)
    const e = eye(t)
    const [a, b] = [seenFrom(e, looks[i]), seenFrom(e, looks[i + 1])]
    const k = Math.min(M - 1, Math.floor(u * M))
    const about = way[k] + (way[k + 1] - way[k]) * (u * M - k)
    const turn = about + around(b.az - a.az - about)
    const [az, pitch, dist] = [a.az + w * turn, a.pitch + w * (b.pitch - a.pitch), a.dist * (b.dist / a.dist) ** w]
    const c = Math.cos(pitch) * dist
    return [e[0] - Math.sin(az) * c, e[1] - Math.sin(pitch) * dist, e[2] - Math.cos(az) * c]
  }
}

/** turns: between two things the head is turned (turning()), and the eye goes from point to point without a loop. Else what is looked at
 *  slides along a curve of its own, as along a wall. */
export function track(eyes: Vec3[], looks: Vec3[], glass?: Glass[], turns = false): Track {
  const n = eyes.length - 1
  // Even in the picture, not in metres: near something the eye goes slower.
  const steps = Array.from({ length: n }, (_, i) => {
    const d = (apart(eyes[i], looks[i]) + apart(eyes[i + 1], looks[i + 1])) / 2
    const wider = glass ? Math.abs(open(glass[i].lens) - open(glass[i + 1].lens)) : 0
    if (turns) {
      const [a, b] = [seenFrom(eyes[i], looks[i]), seenFrom(eyes[i + 1], looks[i + 1])]
      return Math.max(1e-3, wider, apart(eyes[i], eyes[i + 1]) / Math.max(d, LEAST), Math.abs(around(b.az - a.az)), Math.abs(b.pitch - a.pitch), Math.abs(Math.log(a.dist / b.dist)))
    }
    return Math.max(1e-3, wider, Math.max(apart(eyes[i], eyes[i + 1]), apart(looks[i], looks[i + 1])) / Math.max(d, LEAST))
  })
  const long = steps.reduce((a, b) => a + b, 0)
  const ts = [0]
  for (const s of steps) ts.push(ts[ts.length - 1] + s / long)
  ts[n] = 1
  const curve = (pts: Vec3[]) => {
    const slope = (j: number, k: number) => (pts[j + 1][k] - pts[j][k]) / (ts[j + 1] - ts[j])
    // Speed at each point: that of the stretches on both sides, the shorter one counting more.
    const speed = pts.map((_, j) => [0, 1, 2].map((k) => {
      if (n === 1) return slope(0, k)
      // At the ends as on a bend that goes on.
      const mid = (i: number) => (slope(i - 1, k) * (ts[i + 1] - ts[i]) + slope(i, k) * (ts[i] - ts[i - 1])) / (ts[i + 1] - ts[i - 1])
      return j === 0 ? 1.5 * slope(0, k) - 0.5 * mid(1) : j === n ? 1.5 * slope(n - 1, k) - 0.5 * mid(n - 1) : mid(j)
    }) as Vec3)
    // A short piece on which the head turns far takes long: the speed of its neighbours would lead the eye out and back again in it.
    if (turns) speed.forEach((v, j) => {
      const most = 2 * Math.min(...[j - 1, j].filter((i) => i >= 0 && i < n).map((i) => apart(pts[i], pts[i + 1]) / (ts[i + 1] - ts[i])))
      const is = Math.hypot(...v)
      if (is > most) speed[j] = v.map((q) => (q * most) / is) as Vec3
    })
    return (t: number): Vec3 => {
      if (t <= 0) return pts[0].map((v, k) => v + speed[0][k] * t) as Vec3
      if (t >= 1) return pts[n].map((v, k) => v + speed[n][k] * (t - 1)) as Vec3
      let i = 0
      while (i < n - 1 && t > ts[i + 1]) i++
      const h = ts[i + 1] - ts[i]
      const u = (t - ts[i]) / h
      const [u2, u3] = [u * u, u * u * u]
      return [0, 1, 2].map((k) => pts[i][k] * (2 * u3 - 3 * u2 + 1) + speed[i][k] * h * (u3 - 2 * u2 + u) + pts[i + 1][k] * (3 * u2 - 2 * u3) + speed[i + 1][k] * h * (u3 - u2)) as Vec3
    }
  }
  const eye = curve(eyes)
  const look = turns ? turning(eye, ts, looks) : curve(looks)
  const [lens, blur, fog] = glass ? [eased(ts, glass.map((g) => open(g.lens))), eased(ts, glass.map((g) => g.blur)), eased(ts, glass.map((g) => g.fog ?? 0))] : []
  // A wide bend between two points is longer than the straight line, and the eye would hurry through its middle: so the pace is
  // measured along the curve itself, and t counts what passes in the picture.
  const N = (turns ? 48 : 24) * n
  const W = turns ? 8 : 4
  const seen = Array.from({ length: N + 1 }, (_, i) => ({ e: eye(i / N), l: look(i / N) }))
  const spots = turns ? things(looks).map((q) => q.at) : []
  let [far, near, round, by] = [0, Infinity, 0, Infinity]
  const pass = seen.map(({ e, l }, i) => {
    const d = apart(e, l)
    far = Math.max(far, d)
    near = Math.min(near, d)
    for (const p of spots) by = Math.min(by, apart(e, p))
    const [p, q] = [seen[Math.max(0, i - 1)], seen[Math.min(N, i + 1)]]
    if (i) round += Math.abs(turned(p, seen[i]))
    const wider = lens ? Math.abs(lens(Math.min(N, i + 1) / N) - lens(Math.max(0, i - 1) / N)) : 0
    // The eye and what it looks at may both move, against each other: then the head turns faster than either of them says.
    const head = turns ? swing(p, q) : 0
    return Math.max(1e-4, wider, head, Math.max(apart(p.e, q.e), apart(p.l, q.l)) / Math.max(d, LEAST)) * (N / (i && i < N ? 2 : 1))
  })
  // Close by one of several things the head turns quickly, and only for a moment: it goes slower already before that.
  const most = turns ? pass.map((_, i) => Math.max(...pass.slice(Math.max(0, i - W / 2), i + W / 2 + 1))) : pass
  // Evenly, or every point of the way could be felt.
  const even = most.map((_, i) => {
    let [sum, w] = [0, 0]
    for (let k = -W; k <= W; k++) if (most[i + k] !== undefined) [sum, w] = [sum + (W + 1 - Math.abs(k)) * most[i + k], w + W + 1 - Math.abs(k)]
    return sum / w
  })
  const sums = [0]
  for (let i = 1; i <= N; i++) sums.push(sums[i - 1] + (even[i - 1] + even[i]) / 2 / N)
  const all = sums[N]
  /** From the share of what passes to the share along the curve. */
  const at = (t: number) => {
    if (t <= 0) return (t * all) / even[0]
    if (t >= 1) return 1 + ((t - 1) * all) / even[N]
    const v = t * all
    let [lo, hi] = [0, N]
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (sums[m] <= v) lo = m
      else hi = m
    }
    const h = sums[hi] - sums[lo]
    const u = (v - sums[lo]) / h
    const [u2, u3] = [u * u, u * u * u]
    return (lo / N) * (2 * u3 - 3 * u2 + 1) + (h / even[lo]) * (u3 - 2 * u2 + u) + (hi / N) * (3 * u2 - 2 * u3) + (h / even[hi]) * (u3 - u2)
  }
  return { at: (t) => {
    const u = at(t)
    return { eye: eye(u), look: look(u), ...(lens && blur && fog && { lens: angle(lens(u)), blur: blur(u), fog: fog(u) }) }
  }, long: all, round, far, near, dots: ts.map((u) => {
    const i = Math.min(N - 1, Math.floor(u * N))
    return (sums[i] + (sums[i + 1] - sums[i]) * (u * N - i)) / all
  }), ...(turns && { spots, by, rests: (t: number) => {
    const u = at(t)
    let i = 0
    while (i < n - 1 && u > ts[i + 1]) i++
    const v = (u - ts[i]) / (ts[i + 1] - ts[i])
    return alike(looks[i], looks[i + 1]) || v < 0.12 || v > 0.88
  } }) }
}
/** How far the picture turns from one spot of the way to the next, in any direction. Looking steeply down it whirls round its own middle, though what it
 *  looks at hardly moves: that counts as well. */
const swing = (p: { e: Vec3; l: Vec3 }, q: { e: Vec3; l: Vec3 }) => {
  const [a, b] = [p, q].map(({ e, l }) => {
    const { az, pitch } = seenFrom(e, l)
    const [s, c, t, u] = [Math.sin(az), Math.cos(az), Math.sin(pitch), Math.cos(pitch)]
    // To the right, up, and back from what is looked at.
    return [c, 0, -s, -t * s, u, -t * c, u * s, t, u * c]
  })
  return 2 * Math.asin(Math.min(1, Math.hypot(...a.map((v, k) => v - b[k])) / Math.sqrt(8)))
}
/** How far the direction to the eye turns from one spot of the way to the next. */
const turned = (p: { e: Vec3; l: Vec3 }, q: { e: Vec3; l: Vec3 }) => {
  const [a, b] = [p, q].map(({ e, l }) => Math.atan2(e[0] - l[0], e[2] - l[2]))
  return Math.atan2(Math.sin(b - a), Math.cos(b - a))
}

/** Where a camera stands that looks at a point from a distance: the numbers of a view, see pose.ts. */
export const from = (look: Vec3, az: number, pitch: number, dist: number): Vec3 => {
  const c = Math.cos(pitch) * dist
  return [look[0] + Math.sin(az) * c, look[1] + Math.sin(pitch) * dist, look[2] + Math.cos(az) * c]
}

/** Never through what it looks at, now or at another moment. */
const clear = (way: Track) => (Math.min(way.near, way.by ?? Infinity) > 0.15 ? way : undefined)
/** The one movement through the points of a path (docs/scene-settings.md): the walk goes along it, and the studio draws and plays it.
 *  back: 1, or further away by this share, for upright screens. Nothing, if it leads nowhere. */
export function laid(eyes: Vec3[], looks: Vec3[], back = 1, glass?: Glass[]): Track | undefined {
  const far = back === 1 ? eyes : eyes.map((e, i) => e.map((v, k) => looks[i][k] + (v - looks[i][k]) * back) as Vec3)
  if (!sound(far, looks)) return
  const ends = Math.min(...far.map((e, i) => apart(e, looks[i])))
  // Points that share what they look at: it goes from thing to thing. A spot of its own for each point is a look that slides along, as past
  // a wall, unless it would come too near to the eye.
  const n = several(far, looks)
  if (n && n < looks.length) return clear(track(far, looks, glass, true))
  const way = track(far, looks, glass)
  if (n && way.near < 0.5 * ends) return clear(track(far, looks, glass, true))
  if (far.length > 2 || way.near >= 0.4 * ends) return clear(way)
  // Straight from one side to the other it would lead through what it looks at: round it instead.
  const [a, b] = far.map((e, i) => {
    const [x, y, z] = e.map((v, k) => v - looks[i][k])
    const dist = Math.hypot(x, y, z)
    return { az: Math.atan2(x, z), pitch: Math.asin(y / dist), dist }
  })
  const look = looks[0].map((v, k) => (v + looks[1][k]) / 2) as Vec3
  const round = Math.atan2(Math.sin(b.az - a.az), Math.cos(b.az - a.az)) / 2
  return track([far[0], from(look, a.az + round, (a.pitch + b.pitch) / 2, (a.dist + b.dist) / 2), far[1]], [looks[0], look, looks[1]], glass && [glass[0], { lens: between(glass[0].lens, glass[1].lens, 0.5), blur: (glass[0].blur + glass[1].blur) / 2, fog: ((glass[0].fog ?? 0) + (glass[1].fog ?? 0)) / 2 }, glass[1]])
}
/** An upright screen shows a narrow strip: this much further away. In a room there is a wall behind. */
export const stepBack = (upright: boolean, setting?: string) => (upright && setting !== 'indoor' ? 1.12 : 1)
