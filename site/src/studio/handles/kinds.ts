import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import { pathOf } from '../../world/setup'
import { hourOf } from '../../world/shift'
import { sunAtTime, sunVector } from '../../world/sun'
import { follow, toView } from '../../world/pose'
import type { Entry } from '../api'
import { written } from '../arrive'
import { lookFrom } from '../camera'
import { site } from '../frame'
import * as scan from '../move/scan'
import { now, tell } from '../state'
import type { Part } from './history'
import { type Ctx, V, circle, comes, danOf, deg, metres, onPath, onScreen, round, viewOf } from './look'
import { limit, type Group, facing, fit, join, pitchOf, rangeOf, room, setCome, sightOf, tilt, turnTo } from './table'

// How each setting looks in the scene, and how it is taken hold of. One entry for each line of table.ts that has a place in
// space. Everything in metres from the place. Another part of the studio brings its own kinds with add().

export interface Seg {
  pts: THREE.Vector3[]
  loop?: boolean
}
export type Icon = 'move' | 'turn' | 'up' | 'across' | 'along' | 'camera' | 'look' | 'sun' | 'person' | 'eye' | 'size'
export interface Ray {
  o: THREE.Vector3
  d: THREE.Vector3
}
export interface Drag {
  /** The place now, and what it was shown with when the drag began. */
  c: Ctx
  e0: Entry
  /** Where the hand points now and where it pointed at first, each from the camera of its time. */
  ray: Ray
  from: Ray
  /** Position on the picture, -1 to 1. */
  px: THREE.Vector2
}
export interface Grip {
  id: string
  at: THREE.Vector3
  icon: Icon
  name: string
  /** Stands beside it all the time, with its value. Else the name comes when one points at it. */
  word?: string
  /** Only there once somebody asked for more. */
  extra?: boolean
  drag: (d: Drag) => Part | undefined
}
export interface Press {
  id: string
  at: THREE.Vector3
  icon: Icon
  name: string
  go: () => void
}
export interface Kind {
  /** Of the line in table.ts. */
  key: string
  /** Where its name stands. Undefined: not in the scene now. */
  spot: (c: Ctx) => THREE.Vector3 | undefined
  /** e: what is in force, or the default for its ghost. */
  lines?: (c: Ctx, e: Entry) => Seg[]
  grips?: (c: Ctx) => Grip[]
  presses?: (c: Ctx) => Press[]
  /** Says nothing of its own at present: only seen when it is chosen. */
  idle?: (c: Ctx) => boolean
  tags?: (c: Ctx) => { at: THREE.Vector3; text: string }[]
}
const kinds = new Map<string, Kind>()
export const add = (...more: Kind[]) => { for (const k of more) kinds.set(k.key, k) }
export const kind = (key?: string) => (key ? kinds.get(key) : undefined)
/** What belongs to a whole group and not to one line. */
export const scenery = new Map<Group, (c: Ctx) => Seg[]>()

// ---- geometry
const UP = new THREE.Vector3(0, 1, 0)
/** From which side the camera looks: grips on rings stand beside it, not behind the scan. Set when something is chosen. */
/** Something that moves along without the signs being drawn anew: the camera of the film. */
export const moving: { at?: THREE.Vector3 } = {}
export const side = { az: 0, far: Infinity }
const dir = (az: number, r = 1) => new THREE.Vector3(Math.sin(az) * r, 0, Math.cos(az) * r)
/** Where a ray meets the level at height y. Not beyond `far`, or a hand near the horizon would throw things out of the world. */
export function flat({ o, d }: Ray, y: number, far = 4000) {
  const t = (y - o.y) / d.y
  if (!(t > 0) || t > far) return
  return o.clone().addScaledVector(d, t)
}
/** How far along a line the ray comes nearest to it. */
export function along({ o, d }: Ray, a: THREE.Vector3, n: THREE.Vector3) {
  const w = a.clone().sub(o)
  const [b, p, q] = [n.dot(d), n.dot(w), d.dot(w)]
  const k = 1 - b * b
  return k < 1e-4 ? undefined : (b * q - p) / k
}
/** The one of these points that is nearest to the pointer on the picture. */
export function nearest(pts: THREE.Vector3[], px: THREE.Vector2) {
  const { cam } = site
  let best = -1
  let d = Infinity
  pts.forEach((p, i) => {
    const v = scan.world(p).project(cam!)
    if (v.z > 1) return
    const e = Math.hypot((v.x - px.x) * cam!.aspect, v.y - px.y)
    if (e < d) [d, best] = [e, i]
  })
  return best
}
/** Lies on the ground without following every bush: single peaks go, and what is left is evened out. */
const ring = (c: Ctx, x: number, z: number, r: number, n = 96): Seg => {
  const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; const [u, w] = [x + Math.sin(a) * r, z + Math.cos(a) * r]; return new THREE.Vector3(u, c.high(u, w), w) })
  const round_ = (h: number[], f: (l: number[]) => number, k: number) => h.map((_, i) => f(Array.from({ length: 2 * k + 1 }, (_, j) => h[(i + j - k + n) % n])))
  let h = round_(pts.map((p) => p.y), (l) => l.sort((a, b) => a - b)[l.length >> 1], 4)
  for (let i = 0; i < 3; i++) h = round_(h, (l) => l.reduce((a, b) => a + b) / l.length, 3)
  pts.forEach((p, i) => (p.y = h[i]))
  return { loop: true, pts }
}
const lifted = (c: Ctx, x: number, z: number) => new THREE.Vector3(x, c.high(x, z), z)
const arrow = (a: THREE.Vector3, b: THREE.Vector3, w: number): Seg[] => {
  const n = b.clone().sub(a).normalize()
  const s = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize().multiplyScalar(w * 0.6)
  const back = b.clone().addScaledVector(n, -w)
  return [{ pts: [a, b] }, { pts: [back.clone().add(s), b, back.clone().sub(s)] }]
}
/** A camera with a picture frame in front of it. */
export function camera(eye: THREE.Vector3, look: THREE.Vector3, s: number, tall: boolean): Seg[] {
  const f = look.clone().sub(eye).normalize()
  const r = new THREE.Vector3().crossVectors(f, UP).normalize()
  const u = new THREE.Vector3().crossVectors(r, f)
  const [w, h] = tall ? [0.42 * s, 0.9 * s] : [s, 0.62 * s]
  const m = eye.clone().addScaledVector(f, s * 1.3)
  const at = (x: number, y: number) => m.clone().addScaledVector(r, x * w).addScaledVector(u, y * h)
  const c = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
  return [{ pts: c, loop: true }, ...c.map((q) => ({ pts: [eye, q] })), { pts: [at(-0.35, 1.12), at(0, 1.5), at(0.35, 1.12)] }]
}
const cross = (p: THREE.Vector3, s: number): Seg[] => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => ({ pts: [p.clone().addScaledVector(V(a), -s), p.clone().addScaledVector(V(a), s)] }))
const figure = (p: THREE.Vector3, h: number, yaw = 0): Seg[] => {
  const s = dir(yaw + Math.PI / 2)
  const q = (x: number, y: number) => p.clone().addScaledVector(s, x * h).setY(p.y + y * h)
  return [{ pts: [q(-0.13, 0), q(0, 0.47), q(0.13, 0)] }, { pts: [q(0, 0.47), q(0, 0.82)] }, { pts: [q(-0.2, 0.5), q(0, 0.78), q(0.2, 0.5)] }, { loop: true, pts: Array.from({ length: 12 }, (_, i) => q(Math.sin(i * 0.5236) * 0.08, 0.91 + Math.cos(i * 0.5236) * 0.09)) }]
}
const shiftOf = (e: Entry) => { const { east = 0, south = 0, up = 0, turn = 0 } = e.scene?.shift ?? {}; return { east, south, up, turn } }
/** Where the middle of the scan lies, or lay, seen from where it is now. */
const middle = (c: Ctx, e: Entry) => { const [a, b] = [shiftOf(e), shiftOf(c.e)]; const p = new THREE.Vector3(a.east - b.east, 0, a.south - b.south); return p.setY(c.high(p.x, p.z)) }
/** How large the signs are drawn: like the place, but never larger than what is in the picture. */
const base = (c: Ctx) => { const { outer } = circle(c); return Math.min(c.size, outer, side.far * 0.5) }

// ---- where it stands
add(
  {
    key: 'place',
    spot: (c) => lifted(c, 0, 0),
    lines: (c, e) => {
      const m = middle(c, e)
      const s = base(c) * 0.3
      return [0, 1, 2, 3].flatMap((k) => arrow(m, m.clone().add(dir((k * Math.PI) / 2, s)), s * 0.2))
    },
    grips: (c) => [{
      id: 'move', at: lifted(c, 0, 0), icon: 'move', name: 'Move the scan',
      drag: ({ c, ray, from }) => {
        const y = c.high(0, 0)
        const [a, b] = [flat(from, y), flat(ray, y)]
        const { east, south } = shiftOf(c.e)
        return a && b && { scene: { shift: { east: round(clamp(east + b.x - a.x, 300)), south: round(clamp(south + b.z - a.z, 300)) } } }
      },
    }],
  },
  {
    key: 'turn',
    spot: (c) => knob(c),
    lines: (c, e) => {
      const r = base(c) * 0.85
      const t = shiftOf(e).turn
      const k = knob(c, t)
      return [ring(c, 0, 0, r), { pts: [lifted(c, 0, 0), k] }, ...arrow(onPath(c, -r * 0.5), onPath(c, r * 0.5), r * 0.1), { pts: [lifted(c, 0, -r * 0.94), lifted(c, 0, -r * 1.06)] }]
    },
    tags: (c) => [{ at: lifted(c, 0, -base(c) * 0.97), text: 'N' }, { at: onPath(c, base(c) * 0.42), text: 'the path' }],
    grips: (c) => [{
      id: 'turn', at: knob(c), icon: 'turn', name: 'Turn the scan',
      drag: ({ c, ray }) => {
        const b = flat(ray, c.high(0, 0))
        if (!b || Math.hypot(b.x, b.z) < 0.2) return
        const t = Math.atan2(-b.x, -b.z)
        return { scene: { shift: { turn: Math.abs(t) < 0.012 ? null : round(t, 4) } } }
      },
    }],
  },
  {
    key: 'height',
    spot: (c) => lifted(c, 0, 0).add(new THREE.Vector3(0, base(c) * 0.4, 0)),
    lines: (c, e) => {
      const g = lifted(c, 0, 0)
      g.y += shiftOf(e).up - shiftOf(c.e).up
      const s = base(c)
      return [ring(c, 0, 0, s * 0.08, 24), ...arrow(g, g.clone().setY(g.y + s * 0.36), s * 0.05), { pts: [g.clone().add(new THREE.Vector3(-s * 0.08, 0, 0)), g.clone().add(new THREE.Vector3(s * 0.08, 0, 0))] }]
    },
    grips: (c) => [{
      id: 'up', at: lifted(c, 0, 0).add(new THREE.Vector3(0, base(c) * 0.4, 0)), icon: 'up', name: 'Higher or lower',
      drag: ({ c, ray, from }) => {
        const [a, b] = [along(from, new THREE.Vector3(), UP), along(ray, new THREE.Vector3(), UP)]
        return a === undefined || b === undefined ? undefined : { scene: { shift: { up: round(clamp(shiftOf(c.e).up + b - a, 100)) || null } } }
      },
    }],
  },
  { key: 'size', spot: (c) => figureAt(c).setY(figureAt(c).y + 1.9), lines: (c) => figure(figureAt(c), 1.75, side.az) },
)
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v))
const knob = (c: Ctx, t = shiftOf(c.e).turn) => lifted(c, -Math.sin(t) * base(c) * 0.85, -Math.cos(t) * base(c) * 0.85)
const figureAt = (c: Ctx) => { const p = dir(side.az + 1, Math.min(2.5, base(c) * 0.4)); return lifted(c, p.x, p.z) }

// ---- how it is shown
const rim = (c: Ctx, r: number, turn: number) => { const [x, z] = circle(c).middle; const p = dir(side.az + turn, r); return lifted(c, x + p.x, z + p.z) }
add(
  {
    key: 'circle',
    spot: (c) => rim(c, circle(c).outer, 0.9),
    lines: (c, e) => { const k = circle(c, e); return [ring(c, ...k.middle, k.outer, 128)] },
    grips: (c) => [{
      id: 'edge', at: rim(c, circle(c).outer, 0.9), icon: 'across', name: 'Larger or smaller',
      drag: ({ c, ray }) => { const [x, z] = circle(c).middle; const p = rim(c, circle(c).outer, 0.9); const b = flat(ray, p.y); return b && { scene: { clean: { reach: round(Math.min(400, Math.max(c.drone ? 10 : 2, Math.hypot(b.x - x, b.z - z))), 1) } } } },
    }],
  },
  {
    key: 'soft',
    spot: (c) => rim(c, circle(c).inner, -0.9),
    lines: (c, e) => { const k = circle(c, e); return [ring(c, ...k.middle, k.inner, 128), ring(c, ...k.middle, k.outer, 128)] },
    grips: (c) => [{
      id: 'inner', at: rim(c, circle(c).inner, -0.9), icon: 'across', name: 'Where it begins to melt',
      drag: ({ c, ray }) => { const k = circle(c); const b = flat(ray, rim(c, k.inner, -0.9).y); return b && { scene: { clean: { soft: round(Math.min(0.9, Math.max(0, 1 - Math.hypot(b.x - k.middle[0], b.z - k.middle[1]) / k.outer)), 3) } } } },
    }],
  },
  {
    key: 'middle',
    spot: (c) => lifted(c, ...circle(c).middle),
    lines: (c, e) => { const k = circle(c, e); const m = lifted(c, ...k.middle); return [ring(c, ...k.middle, k.outer, 128), ...cross(m, base(c) * 0.06)] },
    grips: (c) => [{ id: 'middle', at: lifted(c, ...circle(c).middle), icon: 'move', name: 'Move the circle', drag: ({ c, ray }) => { const b = flat(ray, lifted(c, ...circle(c).middle).y); return b && { scene: { clean: { middle: [round(clamp(b.x, 400), 1), round(clamp(b.z, 400), 1)] } } } } }],
  },
  {
    key: 'largest',
    spot: (c) => ball(c).add(new THREE.Vector3(0, 0.6 * (c.e.scene?.clean?.largest ?? 3.6), 0)),
    lines: (c, e) => {
      const m = ball(c)
      const r = (e.scene?.clean?.largest ?? 3.6) / 2
      const turn = (f: (a: number) => number[]): Seg => ({ loop: true, pts: Array.from({ length: 40 }, (_, i) => V(f((i / 40) * Math.PI * 2)).multiplyScalar(r).add(m)) })
      return [turn((a) => [Math.cos(a), 0, Math.sin(a)]), turn((a) => [Math.cos(a), Math.sin(a), 0]), turn((a) => [0, Math.cos(a), Math.sin(a)])]
    },
    grips: (c) => { const m = ball(c); const r = (c.e.scene?.clean?.largest ?? 3.6) / 2; const n = dir(side.az + Math.PI / 2); return [{ id: 'ball', at: m.clone().addScaledVector(n, r), icon: 'across', name: 'Largest blur that stays', drag: ({ ray }) => { const t = along(ray, m, n); return t === undefined ? undefined : { scene: { clean: { largest: Math.abs(t) > 1.77 ? null : round(Math.max(0.3, Math.abs(t) * 2), 1) } } } } }] },
  },
)
const ball = (c: Ctx) => lifted(c, 0, 0).add(new THREE.Vector3(0, base(c) * 0.12 + 1.8, 0))

// ---- where one looks from
const sizeOf = (d: number) => Math.max(0.12, d * 0.045)
/** Writes a camera down as one of the four views. */
export function putView(c: Ctx, first: boolean, tall: boolean, eye: THREE.Vector3, look: THREE.Vector3): Part {
  const v = toView(eye, look)
  // On upright screens the site steps back by an eighth on its own, see rig.ts.
  const as = { azimuth: round(v.azimuth, 3), pitch: round(v.pitch, 3), distance: round(tall ? v.distance / 1.12 : v.distance), focus: v.focus.map((x) => round(x)) as Vec3 }
  if (first) {
    // The walk stays outside of what is shown: a view drawn nearer is kept as far off as visitors will stand.
    const { dist } = onScreen(tall, () => site.stage!.rig.berth({ ...c.p, view: c.e.view, scene: { ...c.e.scene, walk: { ...as, portrait: as } } }))
    as.distance = Math.max(as.distance, round(tall ? dist / 1.12 : dist))
  }
  return join(first ? { scene: { walk: tall ? { portrait: as } : as } } : { view: written(as, tall, c.e.view, c.b.view) }, fit(c, as))
}
/** Looks through one of the cameras, in the shape of its screen. */
export function through(c: Ctx, first: boolean, tall: boolean) {
  const v = viewOf(c, first, tall)
  if (tall !== (site.cam!.aspect < 0.8) && !matchMedia('(max-width: 800px)').matches) tell({ shape: tall ? 'phone' : 'wide' })
  lookFrom(v.eye.toArray(), v.look.toArray())
}
const cameraKind = (key: string, first: boolean, tall: boolean): Kind => ({
  key,
  // Until one is chosen for phones it lies behind the one for computers, only further off.
  idle: (c) => first && tall && !c.e.scene?.walk?.portrait,
  spot: (c) => { const v = viewOf(c, first, tall); return v.eye.clone().add(new THREE.Vector3(0, sizeOf(v.eye.distanceTo(v.look)) * (first ? 1.9 : 1.2), 0)) },
  lines: (c, e) => { const v = viewOf(c, first, tall, e === c.e ? undefined : e); const d = v.eye.distanceTo(v.look); return [...camera(v.eye, v.look, sizeOf(d), tall), { pts: [v.eye, v.look] }, ...cross(v.look, d * 0.02)] },
  presses: (c) => [{ id: 'through', at: viewOf(c, first, tall).eye, icon: 'eye', name: 'Look through', go: () => through(c, first, tall) }],
  grips: (c) => {
    const { eye, look } = viewOf(c, first, tall)
    const s = sizeOf(eye.distanceTo(look))
    const [low, high] = room(c, first, tall)
    const may = (e: THREE.Vector3) => { const v = toView(e, look); return v.pitch >= low - 0.01 && v.pitch <= high + 0.01 && v.distance > 0.3 }
    const over = new THREE.Vector3(0, s * 2.6, 0)
    const beside = new THREE.Vector3().crossVectors(look.clone().sub(eye), UP).normalize().multiplyScalar(s * 2.4)
    return [
      { id: 'eye', at: eye.clone().add(beside), icon: 'move', name: 'Move the camera', drag: ({ ray }) => { const b = flat(ray, eye.y); if (!b) return; b.sub(beside); return may(b) ? putView(c, first, tall, b, look) : undefined } },
      { id: 'high', at: eye.clone().add(over), icon: 'up', name: 'Camera higher or lower', extra: true, drag: ({ ray }) => { const t = along(ray, eye.clone().add(over), UP); if (t === undefined) return; const b = eye.clone().setY(eye.y + t); return may(b) ? putView(c, first, tall, b, look) : undefined } },
      { id: 'look', at: look, icon: 'look', name: 'What it looks at', extra: true, drag: ({ ray }) => { const b = flat(ray, look.y); if (!b || b.distanceTo(eye) < 0.3) return; const v = toView(eye, b); return v.pitch > low - 0.01 && v.pitch < high + 0.01 ? putView(c, first, tall, eye, b) : undefined } },
    ]
  },
})
const focus = (c: Ctx) => { const v = viewOf(c, false, false); return { ...v, d: v.eye.distanceTo(v.look), az: Math.atan2(v.eye.x - v.look.x, v.eye.z - v.look.z) } }
const arc = (n: number, f: (t: number) => THREE.Vector3): THREE.Vector3[] => Array.from({ length: n + 1 }, (_, i) => f(i / n))
add(
  cameraKind('arrive', true, false), cameraKind('arrivePhone', true, true), cameraKind('closer', false, false), cameraKind('closerPhone', false, true),
  {
    key: 'around',
    spot: (c) => { const f = focus(c); const y = c.e.scene?.limits?.yaw?.[0] ?? f.az; return f.look.clone().add(dir(y, f.d * 0.55)) },
    lines: (c, e) => {
      const f = focus(c)
      const [m, h] = e.scene?.limits?.yaw ?? [f.az, Math.PI]
      const r = f.d * 0.55
      const at = (a: number) => f.look.clone().add(dir(a, r))
      const all = h > Math.PI - 0.01
      return [{ pts: arc(80, (t) => at(m - h + 2 * h * t)) }, ...(all ? [] : [{ pts: [at(m - h), f.look, at(m + h)] }])]
    },
    grips: (c) => {
      const f = focus(c)
      const [m, h] = c.e.scene?.limits?.yaw ?? [facing(c), Math.PI]
      const show = Math.min(h, Math.PI - 0.12)
      return [-1, 1].map((k): Grip => ({
        id: k < 0 ? 'left' : 'right', at: f.look.clone().add(dir(m + k * show, f.d * 0.55)), icon: 'turn', name: k < 0 ? 'So far to one side' : 'So far to the other side', word: h > Math.PI - 0.06 ? 'Pull to limit' : `${deg(h)}°`,
        drag: ({ ray }) => {
          const b = flat(ray, f.look.y)
          if (!b) return
          const a = Math.atan2(b.x - f.look.x, b.z - f.look.z) - m
          const half = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))
          return turnTo(c, m, half)
        },
      }))
    },
  },
  {
    key: 'tilt',
    spot: (c) => rise(c, pitchOf(c.e)[1]),
    lines: (c, e) => { const [a, b] = pitchOf(e); const { look } = focus(c); return [{ pts: arc(40, (t) => rise(c, a + (b - a) * t)) }, { pts: [rise(c, a), look, rise(c, b)] }] },
    grips: (c) => [0, 1].map((k): Grip => ({
      id: k ? 'top' : 'low', at: rise(c, pitchOf(c.e)[k]), icon: 'up', name: k ? 'Highest' : 'Lowest', word: `${k ? 'Highest' : 'Lowest'}, ${tilt(deg(pitchOf(c.e)[k]))}`,
      drag: ({ c, ray }) => {
        const { look, az } = focus(c)
        const n = dir(az + 0.5 + Math.PI / 2)
        const t = look.clone().sub(ray.o).dot(n) / ray.d.dot(n)
        if (!(t > 0)) return
        const v = ray.o.clone().addScaledVector(ray.d, t).sub(look)
        const p = Math.atan2(v.y, v.dot(dir(az + 0.5)))
        return limit(c, 'pitch', k, Math.min(1.48, Math.max(-1.4, p)))
      },
    })),
  },
  {
    key: 'range',
    spot: (c) => onLine(c, rangeOf(c, c.e)[1]),
    lines: (c, e) => { const [a, b] = rangeOf(c, e); const { look, az } = focus(c); const s = dir(az + Math.PI / 2, b * 0.03); return [{ pts: [look, onLine(c, b)] }, ...[a, b].map((v) => ({ pts: [onLine(c, v).add(s), onLine(c, v).sub(s)] }))] },
    grips: (c) => [0, 1].map((k): Grip => ({
      id: k ? 'far' : 'near', at: onLine(c, rangeOf(c, c.e)[k]), icon: 'along', name: k ? 'Farthest' : 'Nearest', word: `${k ? 'Farthest' : 'Nearest'} ${metres(rangeOf(c, c.e)[k])}`,
      drag: ({ c, ray }) => {
        const { look, eye } = focus(c)
        const t = along(ray, look, eye.clone().sub(look).normalize())
        if (t === undefined || t <= 0) return
        return limit(c, 'distance', k, Math.min(5000, Math.max(0.1, t)))
      },
    })),
  },
  {
    key: 'path',
    spot: (c) => { const p = pathOf(c.e.scene); return p && V(p.keys[0].eye) },
    lines: (_, e) => { const p = pathOf(e.scene); return p ? [{ pts: arc(96, (t) => follow(p.keys, t).eye) }, ...p.keys.flatMap((k) => camera(V(k.eye), V(k.look), sizeOf(V(k.eye).distanceTo(V(k.look))) * 0.6, false))] : [] },
    grips: (c) => { const p = pathOf(c.e.scene); return p ? p.keys.map((k, i): Grip => ({ id: 'view' + i, at: V(k.eye), icon: 'camera', name: `View ${i + 1}`, drag: ({ ray }) => { const b = flat(ray, k.eye[1]); return b && b.distanceTo(V(k.look)) > 0.3 ? { scene: { path: { ...p, keys: p.keys.map((q, j) => (j === i ? { ...q, eye: b.toArray().map((x) => round(x)) as Vec3 } : q)) } } } : undefined } })) : [] },
  },
)
const rise = (c: Ctx, p: number) => { const f = focus(c); return f.look.clone().add(dir(f.az + 0.5, f.d * 0.5 * Math.cos(p))).add(new THREE.Vector3(0, f.d * 0.5 * Math.sin(p), 0)) }
const onLine = (c: Ctx, d: number) => { const { look, eye } = focus(c); return look.clone().add(eye.clone().sub(look).setLength(d)) }

// ---- the way in and out
const STEP = 8
let track: { key: string; s0: number; pts: THREE.Vector3[] } | undefined
/** The path near the place as points, and the metres of path of the first. */
export function way(c: Ctx) {
  const { route } = c.world
  const n = comes(c)
  const s0 = Math.max(0, c.p.s - Math.min(5000, n.from + 300))
  const s1 = Math.min(route.length, c.p.s + Math.min(5000, n.gone + 300))
  const key = `${c.id}|${c.p.x}|${c.p.z}|${c.p.s}|${Math.round(s0 / 50)}|${Math.round(s1 / 50)}|${scan.ready()}`
  if (track?.key !== key) track = { key, s0, pts: Array.from({ length: Math.ceil((s1 - s0) / STEP) }, (_, i) => onPath(c, s0 + i * STEP - c.p.s)) }
  return track
}
/** A post beside the path, with a bar over it. */
const post = (c: Ctx, ds: number): Seg[] => {
  const [a, b] = [onPath(c, ds - 2), onPath(c, ds + 2)]
  const m = onPath(c, ds)
  const h = c.size * 0.22
  const s = b.sub(a).setY(0).normalize().cross(UP).multiplyScalar(h * 0.4)
  const top = m.clone().setY(m.y + h)
  return [{ pts: [m, top] }, { pts: [m.clone().add(s), m.clone().sub(s)] }]
}
const topOf = (c: Ctx, ds: number) => { const m = onPath(c, ds); return m.setY(m.y + c.size * 0.22) }
const mark = (key: 'from' | 'whole' | 'gone', name: string): Kind => {
  const ds = (c: Ctx, e = c.e) => (key === 'gone' ? 1 : -1) * comes(c, e)[key]
  return {
    key, spot: (c) => topOf(c, ds(c)), lines: (c, e) => post(c, ds(c, e)),
    grips: (c) => [{ id: 'along', at: topOf(c, ds(c)), icon: 'along', name, drag: ({ c, px }) => { const t = reachable(c); const i = nearest(t.pts, px); return i < 0 ? undefined : setCome(c, key, (key === 'gone' ? 1 : -1) * (t.s0 + i * STEP - c.p.s)) } }],
  }
}
/** The path with more to both sides, so that a mark can be drawn out. Not made anew while it is. */
let wide: typeof track
const reachable = (c: Ctx) => {
  const key = `${c.id}|${c.p.x}|${c.p.z}`
  if (wide?.key !== key) {
    const s0 = Math.max(0, c.p.s - 3200)
    const n = Math.floor((Math.min(c.world.route.length, c.p.s + 3200) - s0) / STEP)
    wide = { key, s0, pts: Array.from({ length: n }, (_, i) => { const p = onPath(c, s0 + i * STEP - c.p.s); return p.setY(p.y + c.size * 0.22) }) }
  }
  return wide
}
add(
  mark('from', 'Where it begins to appear'), mark('whole', 'Where it stands whole'), mark('gone', 'Where it is gone'),
  {
    key: 'stop', spot: (c) => topOf(c, 0),
    lines: (c, e) => { const d = (e.scene?.come?.stop ?? 0) - (c.e.scene?.come?.stop ?? 0); const p = onPath(c, d); return [...figure(p, Math.max(1.75, c.size * 0.12), side.az), { pts: [p, lifted(c, 0, 0)] }] },
    grips: (c) => [{ id: 'along', at: topOf(c, 0), icon: 'along', name: 'Where the walker stops', drag: ({ c, px }) => { const t = reachable(c); const i = nearest(t.pts, px); if (i < 0) return; const v = Math.round(t.s0 + i * STEP - (c.p.s - (c.e.scene?.come?.stop ?? 0))); return { scene: { come: { stop: Math.abs(v) < STEP ? null : clamp(v, 3000) } } } } }],
  },
)
scenery.set('way', (c) => [{ pts: way(c).pts }])

// ---- mood
const eyeRing = (c: Ctx, r: number): Seg => { const { eye } = viewOf(c, false, false); return ring(c, eye.x, eye.z, r, 128) }
const sight = (c: Ctx, e: Entry) => { const s = sightOf(c, e); return [eyeRing(c, s), eyeRing(c, s * 0.27)] }
const sightAt = (c: Ctx) => { const { eye, look } = viewOf(c, false, false); const n = look.clone().sub(eye).setY(0).normalize().multiplyScalar(sightOf(c, c.e)); return lifted(c, eye.x + n.x, eye.z + n.z) }
/** The sun over the place in the course of its day. */
const RADIUS = 1.15
const SUN = 15 * 6e4
let day: { key: string; at: number[]; pts: THREE.Vector3[] } | undefined
const sunAt = (c: Ctx, ms: number) => V(sunVector(sunAtTime(ms, c.p.position[1], c.p.position[0]))).multiplyScalar(base(c) * RADIUS).add(lifted(c, 0, 0))
function sky(c: Ctx) {
  const key = `${c.id}|${base(c)}|${scan.ready()}`
  if (day?.key !== key) {
    const from = c.p.when - hourOf(c.p) * 36e5
    const at = Array.from({ length: 97 }, (_, i) => from + i * SUN).filter((t) => sunAtTime(t, c.p.position[1], c.p.position[0]).elevation > -1)
    day = { key, at, pts: at.map((t) => sunAt(c, t)) }
  }
  return day
}
add(
  { key: 'sight', spot: sightAt, lines: sight, grips: (c) => [{ id: 'far', at: sightAt(c), icon: 'across', name: 'How far one sees', drag: ({ c, ray }) => { const { eye } = viewOf(c, false, false); const b = flat(ray, sightAt(c).y); return b && { scene: { look: { sight: Math.round(Math.min(5000, Math.max(10, Math.hypot(b.x - eye.x, b.z - eye.z)))) } } } } }] },
  { key: 'fog', spot: () => undefined, lines: sight },
  {
    key: 'sun', spot: (c) => sunAt(c, c.p.lit ?? c.p.when),
    lines: (c, e) => {
      const at = sunAt(c, e.scene?.look?.hour === undefined ? c.p.when : c.p.when + (e.scene.look.hour - hourOf(c.p)) * 36e5)
      const m = lifted(c, 0, 0)
      const r = base(c) * 0.05
      return [{ pts: sky(c).pts }, ...arrow(at, at.clone().lerp(m, 0.75), r * 2), ...[UP, new THREE.Vector3(1, 0, 0)].map((n) => ({ loop: true, pts: arc(20, (t) => new THREE.Vector3(0, Math.sin(t * 6.2832) * r, Math.cos(t * 6.2832) * r).applyAxisAngle(UP, n === UP ? 0 : 1.57).add(at)).slice(0, 20) }))]
    },
    grips: (c) => [{ id: 'sun', at: sunAt(c, c.p.lit ?? c.p.when), icon: 'sun', name: 'The hour of the light', drag: ({ c, px }) => { const { at, pts } = sky(c); const i = nearest(pts, px); return i < 0 ? undefined : { scene: { look: { hour: round((((hourOf(c.p) + (at[i] - c.p.when) / 36e5) % 24) + 24) % 24) } } } } }],
  },
)

// ---- about
add(
  { key: 'name', spot: (c) => lifted(c, 0, 0).add(new THREE.Vector3(0, base(c) * 0.45, 0)), lines: (c) => [{ pts: [lifted(c, 0, 0), lifted(c, 0, 0).add(new THREE.Vector3(0, base(c) * 0.45, 0))] }] },
  {
    key: 'dan',
    spot: (c) => { const d = danOf(c); return V(d.at).add(new THREE.Vector3(0, 2.1, 0)) },
    lines: (c, e) => { const d = danOf(c, e); const p = V(d.at); return [...figure(p, 1.75, d.yaw), ...arrow(p, p.clone().add(dir(d.yaw, 3)), 0.6), { loop: true, pts: arc(24, (t) => p.clone().add(dir(t * 6.2832, 0.7))).slice(0, 24) }] },
    grips: (c) => {
      const d = danOf(c)
      const p = V(d.at)
      return [
        { id: 'feet', at: p, icon: 'person', name: 'Where Dan stood', drag: ({ px }) => { const b = scan.spot(px); return b && b.distanceTo(p) < c.size * 4 ? { scene: { dan: { at: b.toArray().map((x) => round(x)) as Vec3 } } } : undefined } },
        { id: 'face', at: p.clone().add(dir(d.yaw, 3)), icon: 'turn', name: 'Where Dan looks', drag: ({ ray }) => { const b = flat(ray, p.y); return b && { scene: { dan: { at: d.at.map((x) => round(x)) as Vec3, yaw: round(Math.atan2(b.x - p.x, b.z - p.z), 2) } } } } },
      ]
    },
  },
)
/** Photos have their own frames, see photos.ts. */
export const frames = () => tell({ frames: !now().frames })
