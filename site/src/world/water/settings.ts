/** Water of a place: places[].scene.water in journey.json, chosen in the studio; without it what data/water.json says.
 *  Points are metres east and south of the place, the level is metres up from it, like view.focus. */
export interface Water {
  /** basin: still or nearly. spout: a basin with something falling in. river: moves along `flow`. sea: swell, and surf at its shore. */
  kind: 'basin' | 'spout' | 'river' | 'sea'
  outline: [number, number][]
  /** What stands in the water: rocks, a pier. */
  holes?: [number, number][][]
  /** Sides of the outline (by their first corner) that are only the end of the scan: there the sea of the map goes on. */
  open?: number[]
  level: number
  /** Metres per second, and where to: 0 is south, growing towards east, like a camera's azimuth. */
  flow?: [number, number]
  colour?: string
  /** Metres one can see into it. */
  clearness?: number
  /** 1 is usual for its kind, 0 a mirror. */
  waves?: number
  /** Where something falls in: east, south, strength (1 is usual). */
  spouts?: [number, number, number][]
  on?: boolean
  /** Sea only. sand: shallow water over sand, and pale sand where the zone is dry. surf: white water, as over reefs and bars. */
  zones?: { is: 'sand' | 'surf'; at: [number, number][]; much: number }[]
}
export interface Look { colour: [number, number, number]; clearness: number; waves: number; flow: [number, number] }
const USUAL: Record<Water['kind'], { colour: string; clearness: number; flow: [number, number] }> = {
  basin: { colour: '#20292a', clearness: 0.4, flow: [0, 0] },
  spout: { colour: '#20292a', clearness: 0.4, flow: [0, 0] },
  river: { colour: '#1d2a29', clearness: 1.2, flow: [0.5, 0] },
  sea: { colour: '#123c56', clearness: 6, flow: [0, 0] },
}
const between = (v: unknown, a: number, b: number, usual: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : usual)
export const rgb = (hex?: string) => (/^#[0-9a-f]{6}$/i.test(hex ?? '') ? [1, 3, 5].map((i) => parseInt(hex!.slice(i, i + 2), 16) / 255) as [number, number, number] : undefined)
export function lookOf(w: Water): Look {
  const u = USUAL[w.kind] ?? USUAL.basin
  return { colour: rgb(w.colour) ?? rgb(u.colour)!, clearness: between(w.clearness, 0.02, 60, u.clearness), waves: between(w.waves, 0, 3, 1), flow: [between(w.flow?.[0], 0, 5, u.flow[0]), between(w.flow?.[1], -7, 7, u.flow[1])] }
}
const ring = (r: unknown): r is [number, number][] => Array.isArray(r) && r.length > 2 && r.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
const only = <T>(v: T[] | undefined, good: (q: T) => boolean) => (Array.isArray(v) ? v.filter(good) : undefined)
const known = new WeakMap<object, Water[]>()
/** Only what can be drawn: a broken part is left out, a broken water altogether. Asked for in every frame, worked out once. */
export function sound(list?: Water[]): Water[] {
  if (!Array.isArray(list)) return []
  let out = known.get(list)
  if (!out) known.set(list, (out = list.filter((w) => w && w.on !== false && Number.isFinite(w.level) && ring(w.outline)).map((w) => ({
    ...w,
    holes: only(w.holes, ring),
    open: only(w.open, Number.isInteger),
    spouts: only(w.spouts, (s) => Array.isArray(s) && s.length > 2 && s.every(Number.isFinite)),
    zones: only(w.zones, (z) => !!z && ring(z.at) && Number.isFinite(z.much)),
  }))))
  return out
}

/** A point east and south of the place after the scan was turned and made larger by hand. */
export const swung = ([x, z]: readonly number[], turn: number, size: number): [number, number] => [(x * Math.cos(turn) + z * Math.sin(turn)) * size, (z * Math.cos(turn) - x * Math.sin(turn)) * size]
const last = new WeakMap<Water[], { key: string; out: Water[] }>()
/** The waters of a scan that was turned, made larger or raised by hand: they are kept as they were measured (without scene.shift),
 *  like the clean-up shapes, and lie in it wherever it stands. The sea keeps its height, so in a raised scan it lies lower. */
export function moved(list: Water[], shift?: { up?: number; turn?: number; size?: number }): Water[] {
  const { up = 0, turn = 0, size = 1 } = shift ?? {}
  if (!list.length || (!turn && size === 1 && !(up && list.some((w) => w.kind === 'sea')))) return list
  const key = `${up}|${turn}|${size}`
  const old = last.get(list)
  if (old?.key === key) return old.out
  const go = (q: readonly number[]) => swung(q, turn, size)
  const out = list.map((w) => ({
    ...w,
    outline: w.outline.map(go),
    level: w.level * size - (w.kind === 'sea' ? up : 0),
    ...(w.holes && { holes: w.holes.map((r) => r.map(go)) }),
    ...(w.spouts && { spouts: w.spouts.map((s): [number, number, number] => [...go(s), s[2]]) }),
    ...(w.zones && { zones: w.zones.map((z) => ({ ...z, at: z.at.map(go) })) }),
    ...(w.flow && { flow: [w.flow[0], w.flow[1] + turn] as [number, number] }),
  }))
  last.set(list, { key, out })
  return out
}
