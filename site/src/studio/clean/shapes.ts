import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import type { Shape } from '../../world/setup'
import type { Entry } from '../api'
import { ndc, site } from '../frame'
import * as scan from '../move/scan'
import { now, first as presses } from '../state'
import { type Part, change } from '../handles/history'
import { type Grip, type Seg, add as addKind, along, flat, side } from '../handles/kinds'
import { type Ctx, V, ctx, metres, round } from '../handles/look'
import { choose } from '../handles/store'
import '../handles/stage'
import { type Dial, add as addItem } from '../handles/table'
import { MOST, axes } from './cut.js'
import { ask, seeking, useClean } from './live'

// The clean-up shapes as settings like all others: one line in the panel and one handle in the scene for each place in the list.

const shapesIn = (e: Entry): Shape[] => e.scene?.clean?.shapes ?? []
export const put = (shapes: Shape[]): Part => ({ scene: { clean: { shapes: shapes.length ? shapes : null } } }) as Part
export const swap = (c: Ctx, i: number, part: Partial<Shape>): Part => put(shapesIn(c.e).map((s, k) => (k === i ? tidy({ ...s, ...part }) : s)))
const tidy = (s: Shape): Shape => {
  const turn = s.turn?.map((v) => round(v, 4)) as Vec3 | undefined
  return {
    kind: s.kind, at: s.at.map((v) => round(v, 3)) as Vec3,
    ...(s.kind !== 'plane' && { size: s.size!.map((v) => round(Math.min(2000, Math.max(0.02, v)), 3)) as Vec3 }),
    ...(turn?.some((v) => v) && s.kind !== 'ball' && { turn }), ...(s.keep && { keep: true }), ...(s.off && { off: true }),
  }
}
export const NAMES: Record<Shape['kind'], string> = { ball: 'Ball', box: 'Box', cylinder: 'Cylinder', plane: 'Level' }
export const nameOf = (s: Shape, i: number) => `${NAMES[s.kind]} ${i + 1}`
export const does = (s: Shape) => (s.kind === 'plane' ? (s.keep ? 'removes what is above' : 'removes what is below') : s.keep ? 'keeps only what is inside' : 'removes what is inside')

// ---- where it is drawn. The list counts as the scan was measured; the scan may have been turned and made larger by hand since.
interface Drawn {
  at: THREE.Vector3
  size: THREE.Vector3
  /** Its own three axes, upright one second. */
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
  k: number
  turn: number
}
const shiftOf = (c: Ctx, e = c.e) => (c.p.transform ? { t: e.scene?.shift?.turn ?? 0, k: e.scene?.shift?.size ?? 1 } : { t: 0, k: 1 })
const UP = new THREE.Vector3(0, 1, 0)
function drawnOf(c: Ctx, s: Shape): Drawn {
  const { t, k } = shiftOf(c)
  const [x, y, z] = axes(s.turn).map((a) => V(a).applyAxisAngle(UP, t))
  return { at: V(s.at).applyAxisAngle(UP, t).multiplyScalar(k), size: V(s.size ?? [1, 1, 1]).multiplyScalar(k), x, y, z, k, turn: t }
}
const backTo = (c: Ctx, at: THREE.Vector3): Vec3 => { const { t, k } = shiftOf(c); return at.clone().divideScalar(k).applyAxisAngle(UP, -t).toArray() }
/** How large signs without a size of their own are drawn. */
const reach = (c: Ctx) => Math.min(c.size, side.far * 0.5)

const ringOf = (m: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, n = 64): Seg => ({ loop: true, pts: Array.from({ length: n }, (_, i) => m.clone().addScaledVector(a, Math.cos((i / n) * 2 * Math.PI)).addScaledVector(b, Math.sin((i / n) * 2 * Math.PI))) })
function linesOf(c: Ctx, s: Shape): Seg[] {
  const { at, size, x, y, z } = drawnOf(c, s)
  const [a, b, d] = [x.clone().multiplyScalar(size.x), y.clone().multiplyScalar(size.y), z.clone().multiplyScalar(size.z)]
  const p = (u: number, v: number, w: number) => at.clone().addScaledVector(a, u).addScaledVector(b, v).addScaledVector(d, w)
  if (s.kind === 'ball') return [ringOf(at, a, d), ringOf(at, a, b), ringOf(at, b, d)]
  if (s.kind === 'cylinder') return [ringOf(p(0, 1, 0), a, d), ringOf(p(0, -1, 0), a, d), ...[0, 1, 2, 3].map((k) => { const [u, w] = [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)]; return { pts: [p(u, -1, w), p(u, 1, w)] } })]
  if (s.kind === 'box') return [...[-1, 1].map((v) => ({ loop: true, pts: [p(-1, v, -1), p(1, v, -1), p(1, v, 1), p(-1, v, 1)] })), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, w]) => ({ pts: [p(u, -1, w), p(u, 1, w)] }))]
  // A level: a square with lines across, and strokes towards the side that goes.
  const r = reach(c) * 0.5
  const q = (u: number, w: number, v = 0) => at.clone().addScaledVector(x, u * r).addScaledVector(z, w * r).addScaledVector(y, v * r)
  const to = s.keep ? 0.12 : -0.12
  return [
    { loop: true, pts: [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)] },
    ...[-0.5, 0, 0.5].flatMap((v) => [{ pts: [q(v, -1), q(v, 1)] }, { pts: [q(-1, v), q(1, v)] }]),
    ...[-1, 0, 1].flatMap((u) => [-1, 0, 1].map((w) => ({ pts: [q(u, w), q(u, w, to)] }))),
  ]
}

// ---- taking hold
/** The way the camera looks from, along the ground. */
const here_ = () => new THREE.Vector3(Math.sin(side.az), 0, Math.cos(side.az))
/** Round an axis, whichever of its two ends is on the side of the camera. */
const facing = (v: THREE.Vector3, to: THREE.Vector3) => (v.dot(to) < 0 ? -1 : 1)
/** Turn and lean of a shape whose upright axis shall point there. */
function lean(turn: number, up: THREE.Vector3): Vec3 {
  const d = up.clone().applyAxisAngle(UP, -turn).normalize()
  // Nearly upright is meant to be upright.
  if (d.y > 0.9985) return [turn, 0, 0]
  return [turn, Math.atan2(d.z, d.y), Math.asin(THREE.MathUtils.clamp(-d.x, -1, 1))]
}
function gripsOf(c: Ctx, i: number, s: Shape): Grip[] {
  const { at, size, x, y, z, k } = drawnOf(c, s)
  const e = shapesIn
  const set = (d: { c: Ctx }, part: Partial<Shape>) => swap(d.c, i, part)
  /** Moves along a line by as much as the hand does. */
  const by = (from: { o: THREE.Vector3; d: THREE.Vector3 }, ray: { o: THREE.Vector3; d: THREE.Vector3 }, a: THREE.Vector3, n: THREE.Vector3) => { const [p, q] = [along(from, a, n), along(ray, a, n)]; return p === undefined || q === undefined ? undefined : q - p }
  const out: Grip[] = []
  if (s.kind !== 'plane') out.push({
    id: 'move', at, icon: 'move', name: 'Move it',
    // Along the level it lies on. Seen from low down that level runs away from the hand, so then it moves upright, facing the camera.
    drag: (d) => {
      const s0 = V(e(d.e0)[i]?.at ?? s.at)
      const was = drawnOf(d.c, { ...s, at: s0.toArray() }).at
      const n = Math.abs(d.ray.d.y) > 0.3 ? UP : d.from.d.clone().setY(0).normalize()
      const on = (r: typeof d.ray) => { const t = was.clone().sub(r.o).dot(n) / r.d.dot(n); return t > 0 && t < 6000 ? r.o.clone().addScaledVector(r.d, t) : undefined }
      const [p, q] = [on(d.from), on(d.ray)]
      return p && q && set(d, { at: backTo(d.c, was.add(q).sub(p)) })
    },
  })
  const top = at.clone().addScaledVector(s.kind === 'plane' ? y : UP, s.kind === 'plane' ? 0 : Math.max(size.x, size.y, size.z) * 1.25)
  out.push({
    id: 'up', at: top, icon: 'up', name: 'Higher or lower',
    drag: (d) => {
      const was = drawnOf(d.c, e(d.e0)[i] ?? s)
      const n = s.kind === 'plane' ? was.y : UP
      const m = by(d.from, d.ray, was.at, n)
      return m === undefined ? undefined : set(d, { at: backTo(d.c, was.at.addScaledVector(n, m)) })
    },
  })
  if (s.kind === 'ball') {
    const f = here_().applyAxisAngle(UP, Math.PI / 2)
    out.push({
      id: 'size', at: at.clone().addScaledVector(f, size.x), icon: 'across', name: 'Larger or smaller',
      drag: (d) => { const m = along(d.ray, at, f); return m === undefined ? undefined : set(d, { size: [0, 0, 0].map(() => Math.max(0.03, Math.abs(m)) / k) as Vec3 }) },
    })
  }
  if (s.kind === 'cylinder') {
    const f = here_().applyAxisAngle(UP, Math.PI / 2).projectOnPlane(y).normalize()
    out.push({ id: 'size', at: at.clone().addScaledVector(f, size.x), icon: 'across', name: 'Wider or narrower', drag: (d) => { const m = along(d.ray, at, f); return m === undefined ? undefined : set(d, { size: [Math.max(0.03, Math.abs(m)) / k, s.size![1], Math.max(0.03, Math.abs(m)) / k] }) } })
  }
  // One side of a box or cylinder goes with the hand, the other one stays.
  const wall = (id: string, n: THREE.Vector3, axis: 0 | 1 | 2, name: string) => out.push({
    id, at: at.clone().addScaledVector(n, size.getComponent(axis)), icon: 'across', name,
    drag: (d) => {
      const old = e(d.e0)[i] ?? s
      const was = drawnOf(d.c, old)
      const m = by(d.from, d.ray, was.at, n)
      if (m === undefined) return
      const h = was.size.getComponent(axis)
      const half = Math.max(0.03, h + m / 2)
      const next = [...old.size!] as Vec3
      next[axis] = half / k
      return set(d, { size: next, at: backTo(d.c, was.at.addScaledVector(n, half - h)) })
    },
  })
  const f = here_()
  if (s.kind === 'cylinder' || s.kind === 'box') wall('top', y, 1, 'Taller or lower')
  if (s.kind === 'box') {
    wall('x', x.clone().multiplyScalar(facing(x, f)), 0, 'Wider or narrower')
    wall('z', z.clone().multiplyScalar(facing(z, f)), 2, 'Deeper or shallower')
    const r = Math.hypot(size.x, size.z) * 1.12
    const corner = Math.atan2(size.x * facing(x, f), size.z * facing(z, f))
    const arm = x.clone().multiplyScalar(Math.sin(corner)).addScaledVector(z, Math.cos(corner))
    out.push({
      id: 'turn', at: at.clone().addScaledVector(arm, r), icon: 'turn', name: 'Turn it',
      drag: (d) => {
        const old = e(d.e0)[i] ?? s
        const y0 = at.y + arm.y * r
        const [p, q] = [flat(d.from, y0), flat(d.ray, y0)]
        if (!p || !q) return
        const a = Math.atan2(q.x - at.x, q.z - at.z) - Math.atan2(p.x - at.x, p.z - at.z)
        const [t = 0, u = 0, v = 0] = old.turn ?? []
        return set(d, { turn: [Math.atan2(Math.sin(t + a), Math.cos(t + a)), u, v] })
      },
    })
  }
  if (s.kind !== 'ball') {
    const long = s.kind === 'plane' ? reach(c) * 0.35 : size.y * 1.35 + Math.max(size.x, size.z) * 0.25
    out.push({
      id: 'lean', at: at.clone().addScaledVector(y, long), icon: 'look', name: 'Lean it',
      // Its upright axis points at the hand, on a ball around its middle.
      drag: (d) => {
        const { o, d: n } = d.ray
        const mid = o.clone().addScaledVector(n, at.clone().sub(o).dot(n)).sub(at)
        const deep = Math.sqrt(Math.max(0, long * long - mid.lengthSq()))
        // Of the two spots where the hand meets that ball, the one nearer to where the axis points now.
        const p = mid.clone().addScaledVector(n, (n.dot(y) < 0 ? -1 : 1) * deep)
        p.y = Math.max(p.y, 0.05 * long)
        return set(d, { turn: lean(s.turn?.[0] ?? 0, p.applyAxisAngle(UP, -shiftOf(d.c).t)) })
      },
    })
  }
  return out
}

// ---- one line and one handle for each place in the list
const many = (n: number) => n.toLocaleString('en')
export const points = (n?: number) => (n === undefined ? 'counting' : `${many(n)} point${n === 1 ? '' : 's'}`)
const dial = (i: number, name: string, axis: number[], plane = false): Dial => ({
  name, min: 0.1, max: 400, step: 0.1, even: true, read: metres,
  get: (_, e) => round((shapesIn(e)[i]?.size?.[axis[0]] ?? 1) * 2, 2),
  put: (c, v) => { const size = [...shapesIn(c.e)[i].size!] as Vec3; for (const k of axis) size[k] = v / 2; return swap(c, i, { size: plane ? undefined : size }) },
})
const DIALS: Record<Shape['kind'], (i: number) => Dial[]> = {
  ball: (i) => [dial(i, 'Across', [0, 1, 2])],
  cylinder: (i) => [dial(i, 'Across', [0, 2]), dial(i, 'Tall', [1])],
  box: (i) => [dial(i, 'Wide', [0]), dial(i, 'Deep', [2]), dial(i, 'Tall', [1])],
  plane: (i) => [{ name: 'Height', min: -60, max: 120, step: 0.1, read: metres, get: (_, e) => round(shapesIn(e)[i]?.at[1] ?? 0, 2), put: (c, v) => { const [x, , z] = shapesIn(c.e)[i].at; return swap(c, i, { at: [x, v, z] }) } }],
}
/** The place of the scan now, for names that depend on it. */
const mine = (i: number) => { const { id, drafts, saved } = now(); return shapesIn((id && (drafts[id] ?? saved[id])) || {})[i] }
addItem({
  key: 'loose', group: 'clear', apart: true, name: 'Find floaters', paths: ['scene.clean.loose'],
  hint: 'Marks what stands alone in the air, large see-through puffs, and what lies far outside. More strength finds more, and in the end also what belongs there. Reflections in water and glass look like floaters too, so look at the red before you save.',
  sign: 'the points themselves, red while the line is chosen',
  read: (_, e) => { const v = e.scene?.clean?.loose ?? 0; return v ? `${Math.round(v * 100)}%, ${seeking(site.world?.byId.get(now().id ?? '')) ? 'still looking' : points(useClean.getState().count?.loose)}` : 'off' },
  why: () => ({ tag: 'standard', text: 'off' }),
  dials: () => [{ name: 'Strength', min: 0, max: 1, step: 0.01, get: (_, e) => e.scene?.clean?.loose ?? 0, put: (_, v) => ({ scene: { clean: { loose: v || null } } }), read: (v) => (v ? `${Math.round(v * 100)}%` : 'off') }],
})
for (let i = 0; i < MOST; i++) {
  const key = `shape-${i}`
  addItem({
    key, group: 'clear', apart: true, paths: ['scene.clean.shapes'], sign: 'a ball, box, cylinder or level; drag its middle, sides, height, turn and lean. What it takes is red',
    get name() { const s = mine(i); return s ? nameOf(s, i) : `Shape ${i + 1}` },
    on: (c) => i < shapesIn(c.e).length,
    read: (_, e) => { const s = shapesIn(e)[i]; return !s ? 'none' : s.off ? 'switched off' : `${does(s)}, ${points(useClean.getState().count?.each[i])}` },
    why: () => ({ tag: 'standard', text: 'none' }),
    dials: (c) => { const s = shapesIn(c.e)[i]; return s ? DIALS[s.kind](i) : [] },
    changed: (c) => i < shapesIn(c.e).length,
    back: (c) => put(shapesIn(c.e).filter((_, k) => k !== i)),
    usual: (c) => c.e,
  })
  addKind({
    key,
    spot: (c) => { const s = shapesIn(c.e)[i]; if (!s) return; const d = drawnOf(c, s); return s.kind === 'plane' ? d.at : d.at.add(new THREE.Vector3(0, d.size.y, 0)) },
    lines: (c, e) => { const s = shapesIn(e)[i]; return s ? linesOf(c, s) : [] },
    grips: (c) => { const s = shapesIn(c.e)[i]; return s ? gripsOf(c, i, s) : [] },
  })
}

// ---- a new one, by pressing on what floats
export const arm = (kind?: Shape['kind']) => useClean.setState({ arming: kind, said: '' })
export const free = (c: Ctx) => MOST - shapesIn(c.e).length
const soon = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))])
/** Puts a shape where the picture was pressed, around the whole loose group if there is one there. */
export async function place(px: THREE.Vector2) {
  const { arming: kind } = useClean.getState()
  const c = ctx()
  if (!kind || !c) return
  // A level may stand on the land as well.
  const at = scan.speck(px) ?? (kind === 'plane' ? scan.spot(px) : undefined)
  if (!at) return useClean.setState({ said: 'There is nothing at that spot. Press on something that floats.' })
  arm()
  const { k } = shiftOf(c)
  const own = backTo(c, at)
  const r = Math.max(0.1, Math.min(c.size * 0.07, at.distanceTo(scan.ray(px.x, px.y).o) * 0.12)) / k
  let s: Shape = { kind, at: own, ...(kind !== 'plane' && { size: [r, r, r] as Vec3 }) }
  if (kind === 'plane') {
    // What is pressed goes: below the ground downwards, in the air upwards.
    const above = at.y > c.high(at.x, at.z)
    s = { ...s, at: [own[0], own[1] + (above ? -1 : 1) * Math.min(1, c.size * 0.01), own[2]], ...(above && { keep: true }) }
  } else {
    const g = await soon(ask<{ at: Vec3; size: Vec3 }>({ what: 'group', at: own }, c.p), 2500)
    // A group as large as a house is not what was meant.
    if (g && Math.max(...g.size) * k < c.size * 0.5) {
      const [x, y, z] = g.size
      s = { ...s, at: g.at, size: kind === 'ball' ? ([0, 0, 0].map(() => Math.max(Math.hypot(x, y, z) * 0.8, Math.max(x, y, z))) as Vec3) : kind === 'cylinder' ? [Math.hypot(x, z), y, Math.hypot(x, z)] : [x, y, z] }
    }
  }
  const d = ctx()
  if (!d || d.id !== c.id || shapesIn(d.e).length >= MOST) return
  change(d.id, put([...shapesIn(d.e), tidy(s)]), '')
  useClean.setState({ show: 'red' })
  choose(`shape-${shapesIn(d.e).length}`, 'clear')
}
const pressed = presses.press
presses.press = (e) => {
  if (!useClean.getState().arming || !e || !site.gl) return pressed?.(e) ?? false
  void place(ndc(e))
  return true
}
export function copy(c: Ctx, i: number) {
  const s = shapesIn(c.e)[i]
  const d = drawnOf(c, s)
  const side_ = here_().applyAxisAngle(UP, Math.PI / 2).multiplyScalar(s.kind === 'plane' ? 0 : Math.max(d.size.x, d.size.z) * 2.2)
  if (s.kind === 'plane') side_.y = reach(c) * 0.1
  change(c.id, put([...shapesIn(c.e), tidy({ ...s, at: backTo(c, d.at.add(side_)) })]), '')
  choose(`shape-${shapesIn(c.e).length}`, 'clear')
}
export function remove(c: Ctx, i: number) {
  choose()
  change(c.id, put(shapesIn(c.e).filter((_, k) => k !== i)), '')
}
