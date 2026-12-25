// For site/src/world/water/waters.ts. Waters are written in the numbers of ONE splat (its transform.offset). Every new training,
// and the new seats of night/ready, have another offset, so level, outline, zones and the place on the map must move along.
// `frame` is the offset the numbers were written for: in water.json next to `at` ("frames"), in scenes.json it is seat.offset.
import type { Water } from './settings'

export type V3 = [number, number, number]
const r = (v: number) => Math.round(v * 100) / 100

const kept = new WeakMap<Water[], { key: string; out: Water[] }>()
/** Asked for in every frame: the same input gives the same list object, as waters.bed() expects. */
export function rebase(list: Water[], frame?: V3, offset?: V3): Water[] {
  if (!frame || !offset) return list
  const [e, up, s] = [0, 1, 2].map((k) => offset[k] - frame[k])
  if (Math.abs(e) + Math.abs(up) + Math.abs(s) < 0.005) return list
  const key = `${e} ${up} ${s}`
  const had = kept.get(list)
  if (had?.key === key) return had.out
  const ring = (q: [number, number][]) => q.map(([x, z]) => [r(x + e), r(z + s)] as [number, number])
  const out = list.map((w) => ({
    ...w,
    level: r(w.level + up),
    outline: ring(w.outline),
    ...(w.holes && { holes: w.holes.map(ring) }),
    ...(w.zones && { zones: w.zones.map((z) => ({ ...z, at: ring(z.at) })) }),
    ...(w.spouts && { spouts: w.spouts.map(([x, z, much]) => [r(x + e), r(z + s), much] as [number, number, number]) }),
  }))
  kept.set(list, { key, out })
  return out
}
/** Where the 0 of the scan truly lies on the map, for the new offset. */
export const placed = (at: [number, number], frame?: V3, offset?: V3): [number, number] =>
  frame && offset ? [at[0] - (offset[0] - frame[0]), at[1] - (offset[2] - frame[2])] : at
