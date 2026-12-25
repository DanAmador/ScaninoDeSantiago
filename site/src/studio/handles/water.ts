import * as THREE from 'three'
import type { Water } from '../../world/water/settings'
import { lookOf, moved, swung } from '../../world/water/settings'
import { waters } from '../../world/water/waters'
import type { Entry } from '../api'
import type { Part } from './history'
import { type Grip, type Seg, add as addKinds, along, flat } from './kinds'
import { type Ctx, metres, round, wind } from './look'
import { type Dial, type Item, add as addLines } from './table'

// The waters of a place for the settings and their handles: a plane to lift, corners to drag, an arrow for the flow. Loaded once by
// stage.ts. Every change writes the whole list, scene.water; taking it away brings back the waters that were measured (data/water.json).
// They are written down as they were measured, like the clean-up shapes. Where the scan was turned, made larger or raised by hand
// (scene.shift) they are drawn where they lie now, and what is dragged there is turned back before it is kept.

const UP = new THREE.Vector3(0, 1, 0)
const MOST = 3
const NAMES = { basin: 'Basin', spout: 'Basin with a spout', river: 'River', sea: 'Sea' }
const listOf = (c: Ctx, e: Entry = c.e): Water[] => e.scene?.water ?? waters.listAll(c.p.id)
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
    line('', 'Water', 'Clear, moving water instead of the blurred water of the scan.', 'the outline of the water', (c, e) => { const w = at(c, e); return w ? `${NAMES[w.kind]}, ${w.on === false ? 'off' : 'on'}` : 'none' }, {
      on: (c) => !!at(c),
      dials: () => [{ name: 'Water', min: 0, max: 1, step: 1, get: (c, e) => +shown(c, e), put: (c, v) => put(c, i, { on: v > 0.5 }), read: (v) => (v > 0.5 ? 'on' : 'off') }],
    }),
    line('level', 'Water level', 'Lift the plane until it touches the wet edge of the stone. A sea keeps its height on the map: there the scan goes up or down instead.', 'a plane; drag it up or down', (c, e) => metres(at(c, e)?.level ?? 0), {
      dials: (c) => { const l = at(c)?.level ?? 0; const r = Math.max(0.5, Math.min(6, c.size * 0.1)); return dial('Up', round(l - r), round(l + r), 0.01, (w) => w.level, (_, v) => ({ level: round(v) }), (v) => `${v.toFixed(2)} m`)(c) },
    }),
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
    { key: `water${i}`, spot, lines },
    {
      key: `water${i}level`, spot, lines,
      grips: (c) => { const m = spot(c); return m ? [{ id: 'level', at: m, icon: 'up', name: 'Higher or lower', drag: ({ c, e0, ray, from }) => {
        const [a, b] = [along(from, m, UP), along(ray, m, UP)]
        const w = at(c, e0)!
        return a === undefined || b === undefined ? undefined : put(c, i, { level: down(c, w, lies(c, w, e0).level + b - a) })
      } }] : [] },
    },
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
