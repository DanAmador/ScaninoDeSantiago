import type { Vec3 } from '../journey'
import { rebase } from '../world/water/rebase'
import type { Water } from '../world/water/settings'
import type { Entry } from './api'

const same = (a?: number[], b?: number[]) => !a || !b || a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) < 0.005

/** What was saved or changed, with every point in it moved along from a splat with the transform.offset `was` to one with `now`: a
 *  new training puts the middle of a place elsewhere, and all points count from there. Also for a part of the settings, where null
 *  takes something away. The same as carry() in pipeline/build_journey.py. */
export function carry<T extends Entry>(e: T, was?: number[], now?: number[]): T {
  if (same(was, now)) return e
  const d = now!.map((x, i) => x - was![i])
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  const spot = (q: Vec3) => q.map((x, i) => r(x + d[i])) as Vec3
  const move = <G,>(g: G, ...points: string[]): G =>
    g && typeof g === 'object' ? (Object.fromEntries(Object.entries(g).map(([k, x]) => [k, x && points.includes(k) ? spot(x as Vec3) : x])) as G) : g
  const view = <V,>(v: V): V => {
    const out = move(v, 'focus') as V & { portrait?: object }
    return out?.portrait ? { ...out, portrait: move(out.portrait, 'focus') } : out
  }
  const out = { ...e }
  if (e.view) out.view = view(e.view)
  if (!e.scene) return out
  const c = (out.scene = { ...e.scene })
  if (c.walk) c.walk = view(c.walk)
  if (c.dan) c.dan = move(c.dan, 'at')
  if (c.notes) c.notes = c.notes.map((n) => ({ ...move(n, 'at'), ...(n.view && { view: view(n.view) }) }))
  if (c.sphere) c.sphere = move(c.sphere, 'c')
  if (c.me) c.me = move(c.me, 'at')
  if (c.path) {
    const { look, via, keys } = c.path
    c.path = { ...move(c.path, 'in', 'out'), ...(via && { via: via.map(spot) }), ...(look && { look: Array.isArray(look[0]) ? (look as Vec3[]).map(spot) : spot(look as Vec3) }), ...(keys && { keys: keys.map((k) => move(k, 'eye', 'look')) }) }
  }
  if (c.water) c.water = rebase(c.water as Water[], was as Vec3, now as Vec3)
  if (c.clean) {
    const q = (c.clean = { ...c.clean })
    if (q.shapes) q.shapes = q.shapes.map((s) => move(s, 'at'))
    if (q.middle) q.middle = [r(q.middle[0] + d[0]), r(q.middle[1] + d[2])]
  }
  return out
}
