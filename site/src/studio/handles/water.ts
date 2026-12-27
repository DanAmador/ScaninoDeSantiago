import * as THREE from 'three'
import type { Water } from '../../world/water/settings'
import { lookOf, moved, swung } from '../../world/water/settings'
import { waters } from '../../world/water/waters'
import type { Entry } from '../api'
import type { Part } from './history'
import { type Grip, type Seg, add as addKinds, along, flat, kind, side } from './kinds'
import { type Ctx, V, amid, metres, round, wind } from './look'
import { is, put as tell } from './store'
import { type Dial, type Item, add as addLines } from './table'

// The waters of a place for the settings and their handles: a plane to lift, corners to drag, an arrow for the flow. Loaded once by
// stage.ts. Every change writes the whole list, scene.water; taking it away brings back the waters that were measured (data/water.json).
// They are written down as they were measured, like the clean-up shapes. Where the scan was turned, made larger or raised by hand
// (scene.shift) they are drawn where they lie now, and what is dragged there is turned back before it is kept.

const UP = new THREE.Vector3(0, 1, 0)
export const MOST = 3
export const NAMES = { basin: 'Basin', spout: 'Basin with a spout', river: 'River', sea: 'Sea' }
export const listOf = (c: Ctx, e: Entry = c.e): Water[] => e.scene?.water ?? waters.listAll(c.p.id)
const put = (c: Ctx, i: number, part: Partial<Water>): Part => ({ scene: { water: listOf(c).map((w, k) => (k === i ? { ...w, ...part } : w)) } }) as Part
const middle = (w: Water) => new THREE.Vector3(w.outline.reduce((a, q) => a + q[0], 0) / w.outline.length, w.level, w.outline.reduce((a, q) => a + q[1], 0) / w.outline.length)
const across = (w: Water) => Math.max(...[0, 1].map((k) => { const v = w.outline.map((q) => q[k]); return Math.max(...v) - Math.min(...v) }))
/** Where the handles stand: over the sea near the scan, not far out in the middle of it. */
const hold = (c: Ctx, w: Water) => { const m = middle(w); const far = Math.hypot(m.x, m.z); return far > c.size ? m.multiplyScalar(c.size / far).setY(w.level) : m }
const flowOf = (w: Water) => lookOf(w).flow
/** One water where it lies now, and a corner, a height and a direction dragged there as they are kept. */
const lies = (c: Ctx, w: Water, e: Entry = c.e) => moved([w], e.scene?.shift)[0]
const back = (c: Ctx, x: number, z: number): [number, number] => { const { turn = 0, size = 1 } = c.e.scene?.shift ?? {}; const q = swung([x, z], -turn, 1 / size); return [round(q[0]), round(q[1])] }
const down = (c: Ctx, w: Water, y: number) => { const { up = 0, size = 1 } = c.e.scene?.shift ?? {}; return round((y + (w.kind === 'sea' ? up : 0)) / size) }
const PACE = 6 // arrow, in metres for each metre a second
const tip = (c: Ctx, w: Water) => { const [v, a] = flowOf(w); const r = Math.min(across(w), c.size) * 0.12 + v * PACE; return hold(c, w).add(new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r)) }

const measured = () => ({ tag: 'measured' as const, text: 'from the pictures of the place' })
const percent = (v: number) => `${Math.round(v * 100)}%`
for (let i = 0; i < MOST; i++) {
  const at = (c: Ctx, e: Entry = c.e) => listOf(c, e)[i] as Water | undefined
  /** The same, as it is drawn. */
  const drawn = (c: Ctx, e: Entry = c.e) => { const w = at(c, e); return w && lies(c, w, e) }
  const shown = (c: Ctx, e: Entry = c.e) => { const w = at(c, e); return !!w && w.on !== false }
  const no = i ? ` ${i + 1}` : ''
  const line = (key: string, name: string, hint: string, sign: string, read: Item['read'], more: Partial<Item> = {}): Item => ({ key: `water${i}${key}`, group: 'shown', name: name + no, hint, sign, paths: ['scene.water'], on: shown, read, why: measured, ...more })
  const dial = (name: string, min: number, max: number, step: number, get: (w: Water) => number, set: (w: Water, v: number) => Partial<Water>, read: (v: number) => string): NonNullable<Item['dials']> => () =>
    [{ name, min, max, step, read, get: (c, e) => { const w = at(c, e) ?? at(c); return w ? get(w) : min }, put: (c, v) => put(c, i, set(at(c)!, v)) } satisfies Dial]
  addLines(
    line('line', 'Edge of the water', 'Drag a corner. Under rims and stones it may go a little too far: they hide it.', 'the outline with a grip at each corner', (c, e) => `${at(c, e)?.outline.length ?? 0} corners`),
    line('flow', 'Flow', 'Which way the water goes, and how fast.', 'an arrow; drag its tip', (c, e) => { const w = at(c, e); if (!w) return ''; const [v, a] = flowOf(w); return v ? `${v.toFixed(2)} m a second, to the ${wind(Math.sin(a), Math.cos(a))}` : 'still' }, {
      on: (c) => shown(c) && at(c)!.kind !== 'sea',
      dials: dial('Speed', 0, 3, 0.05, (w) => flowOf(w)[0], (w, v) => ({ flow: [round(v), flowOf(w)[1]] }), (v) => `${v.toFixed(2)} m a second`),
    }),
    line('waves', 'Waves', 'Low is best nearly everywhere.', 'the water itself', (c, e) => percent(lookOf(at(c, e)!).waves), { dials: dial('Waves', 0, 2, 0.05, (w) => lookOf(w).waves, (_, v) => ({ waves: v }), percent) }),
    line('clear', 'Clearness', 'How deep one sees into it.', 'the water itself', (c, e) => metres(lookOf(at(c, e)!).clearness), { dials: dial('Sees down to', 0.1, 25, 0.1, (w) => lookOf(w).clearness, (_, v) => ({ clearness: round(v, 1) }), metres) }),
  )

  const lines = (c: Ctx, e: Entry): Seg[] => { const w = drawn(c, e); return w ? [w.outline, ...(w.holes ?? [])].map((r) => ({ loop: true, pts: r.map(([x, z]) => new THREE.Vector3(x, w.level, z)) })) : [] }
  const spot = (c: Ctx) => { const w = drawn(c); return w && hold(c, w) }
  addKinds(
    {
      key: `water${i}line`, spot, lines,
      grips: (c) => drawn(c)?.outline.map((q, k): Grip => ({ id: 'c' + k, at: new THREE.Vector3(q[0], drawn(c)!.level, q[1]), icon: 'move', name: 'Corner of the water', drag: ({ c, ray }) => {
        const w = at(c)!
        const b = flat(ray, lies(c, w).level)
        return b && put(c, i, { outline: w.outline.map((o, j) => (j === k ? back(c, b.x, b.z) : o)) })
      } })) ?? [],
    },
    {
      key: `water${i}flow`, spot,
      lines: (c, e) => { const w = drawn(c, e); if (!w) return []; const [m, t] = [hold(c, w), tip(c, w)]; const n = t.clone().sub(m); const s = new THREE.Vector3(-n.z, 0, n.x).multiplyScalar(0.12); const back = m.clone().lerp(t, 0.8); return [{ pts: [m, t] }, { pts: [back.clone().add(s), t, back.clone().sub(s)] }] },
      grips: (c) => { const w = drawn(c); return w ? [{ id: 'flow', at: tip(c, w), icon: 'along', name: 'Where it flows to', drag: ({ c, ray }) => {
        const w = drawn(c)!
        const b = flat(ray, w.level)?.sub(hold(c, w))
        let a = 0
        return b && put(c, i, { flow: [round(Math.min(3, Math.max(0, (b.length() - Math.min(across(w), c.size) * 0.12) / PACE))), round(Math.atan2(Math.sin(a = Math.atan2(b.x, b.z) - (c.e.scene?.shift?.turn ?? 0)), Math.cos(a)), 3)] })
      } }] : [] },
    },
    { key: `water${i}waves`, spot, lines }, { key: `water${i}clear`, spot, lines },
  )
}

// ---- the simple part: all waters of the place, and one that is chosen
const write = (water: Water[]): Part => ({ scene: { water } }) as Part
/** The chosen one, if there still is one with that number. */
export const pondOf = (c: Ctx) => Math.min(is().pond, listOf(c).length - 1)
export const setPond = (c: Ctx, i: number, w: Partial<Water>) => put(c, i, w)
export const dropPond = (c: Ctx, i: number) => write(listOf(c).filter((_, k) => k !== i))
export const levelOf = (c: Ctx, i: number, e = c.e) => { const w = listOf(c, e)[i]; return w ? lies(c, w, e).level : 0 }
export const setLevel = (c: Ctx, i: number, y: number) => put(c, i, { level: down(c, listOf(c)[i], y) })
/** A round one where the middle of the picture is. undefined: there is only sky, or it is far away. */
export function addPond(c: Ctx): Part | undefined {
  const at = amid()
  if (!at || at.length() > c.size * 4) return
  const r = Math.min(Math.max(0.4, c.size * 0.09), 12)
  const { size = 1 } = c.e.scene?.shift ?? {}
  const outline = Array.from({ length: 10 }, (_, k) => back(c, at.x + Math.cos((k / 10) * Math.PI * 2) * r, at.z + Math.sin((k / 10) * Math.PI * 2) * r))
  return write([...listOf(c), { kind: 'basin', outline, level: round(at.y / size) }])
}
/** Moved, or drawn larger round its own middle, with all that belongs to it. */
function reshape(c: Ctx, w: Water, f: (q: THREE.Vector3) => THREE.Vector3): Partial<Water> {
  const now = lies(c, w)
  const to = ([x, z]: readonly number[]): [number, number] => { const q = f(new THREE.Vector3(x, 0, z)); return back(c, q.x, q.z) }
  return {
    outline: now.outline.map(to), ...(now.holes && { holes: now.holes.map((r) => r.map(to)) }),
    ...(now.spouts && { spouts: now.spouts.map(([x, z, s]) => [...to([x, z]), s] as [number, number, number]) }), ...(now.zones && { zones: now.zones.map((q) => ({ ...q, at: q.at.map(to) })) }),
  }
}
const ringsOf = (w: Water): Seg[] => [w.outline, ...(w.holes ?? [])].map((r) => ({ loop: true, pts: r.map(([x, z]) => V([x, w.level, z])) }))
addKinds({
  key: 'water',
  spot: (c) => { const w = listOf(c)[pondOf(c)]; return w && hold(c, lies(c, w)) },
  lines: (c, e) => { const w = listOf(c, e)[pondOf(c)]; return w ? ringsOf(lies(c, w, e)) : [] },
  faint: (c) => listOf(c).flatMap((w, k) => (k === pondOf(c) ? [] : ringsOf(lies(c, w)))),
  calm: {
    lines: (c) => listOf(c).flatMap((w) => ringsOf(lies(c, w))),
    grips: (c) => kind('water')!.grips!(c).filter((g) => g.id === 'middle').map((g) => ({ ...g, word: 'Water' })),
  },
  presses: (c) => listOf(c).flatMap((w, k) => (k === pondOf(c) ? [] : [{ id: 'pond' + k, at: hold(c, lies(c, w)), icon: 'dot' as const, name: `Water ${k + 1}`, go: () => tell({ pond: k }) }])),
  grips: (c) => {
    const i = pondOf(c)
    const w = listOf(c)[i]
    if (!w) return []
    const now = lies(c, w)
    const m = hold(c, now)
    // Its corner farthest to the right of the picture, so that the hand finds it beside the middle.
    const rim = Math.max(...now.outline.map(([x, z]) => Math.hypot(x - m.x, z - m.z)))
    const n = new THREE.Vector3(Math.sin(side.az + Math.PI / 2), 0, Math.cos(side.az + Math.PI / 2))
    const near = Math.min(rim, c.size)
    const lift = Math.max(near * 0.7, c.size * 0.05)
    const up = m.clone().setY(m.y + lift)
    return [
      { id: 'middle', at: m, icon: 'move', form: 'round', name: 'Move the water', word: 'Move', drag: ({ c, e0, ray, from }) => { const [a, b] = [flat(from, m.y), flat(ray, m.y)]; const w0 = listOf(c, e0)[i]; if (!a || !b || w.kind === 'sea') return; const d = b.sub(a); return put(c, i, reshape(c, w0, (q) => q.add(d))) } },
      { id: 'level', at: up, icon: 'up', form: 'diamond', name: 'Higher or lower', word: 'Height', drag: ({ c, e0, ray, from }) => { const [a, b] = [along(from, m, UP), along(ray, m, UP)]; const w0 = listOf(c, e0)[i]; return a === undefined || b === undefined ? undefined : put(c, i, { level: down(c, w0, lies(c, w0, e0).level + b - a) }) } },
      { id: 'size', at: m.clone().addScaledVector(n, near), icon: 'across', form: 'square', name: 'Larger or smaller', word: 'Edge', drag: ({ c, e0, ray, from }) => {
        const w0 = listOf(c, e0)[i]
        const o = hold(c, lies(c, w0, e0))
        const [a, b] = [along(from, o, n), along(ray, o, n)]
        if (a === undefined || b === undefined || Math.abs(a) < 0.01) return
        const k = Math.min(20, Math.max(0.1, Math.abs(b / a)))
        return put(c, i, reshape(c, w0, (q) => q.sub(o).multiplyScalar(k).add(o)))
      } },
    ]
  },
})
