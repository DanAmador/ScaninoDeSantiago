import type { Vec3 } from '../../journey'
import { alike, things } from '../../world/track'

// What a path looks at, as things with a letter. Only numbers and names, no scan and no page (tests/targets.mjs).

export interface Target {
  /** 0 is A. It keeps its letter while the page is open, whatever is done to the others. */
  key: number
  at: Vec3
  /** The dots that look at it. In is 0. */
  dots: number[]
}
/** Metres that a dot stays away from what it looks at. */
export const NEAR = 0.2
export const away = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
export const letter = (t: Pick<Target, 'key'>) => String.fromCharCode(65 + (t.key % 26))
/** Light enough for dark letters, and told apart by their letters as well. The first is the colour all handles have. */
const TINTS = ['#ffc078', '#8fc7e8', '#a9d69a', '#e3a6c4', '#c9b8f0', '#e6d98a']
export const tint = (t: Pick<Target, 'key'>) => TINTS[t.key % TINTS.length]

/** Where each letter was last, also those that nobody looks at any more: after "Undo" a target has the letter it had. */
let last: { id: string; at: Vec3[]; used: Set<number> } = { id: '', at: [], used: new Set() }
/** And from one visit of the page to the next, in this browser: the letters that a scan would not get by the order of its dots. */
const KEPT = 'camino-studio-letters'
type Letters = Record<string, [number, Vec3][]>
const stored = (): Letters => { try { return JSON.parse(localStorage.getItem(KEPT) ?? '{}') } catch { return {} } }
function begin(id: string): typeof last {
  const own = stored()[id] ?? []
  const at: Vec3[] = []
  for (const [k, p] of own) at[k] = p
  return { id, at, used: new Set(own.map(([k]) => k)) }
}
const writes = new Map<string, ReturnType<typeof setTimeout>>()
/** all: in the order of the dots. */
function keep(id: string, all: Target[]) {
  const own = all.every((q, i) => q.key === i) ? undefined : all.map((q): [number, Vec3] => [q.key, q.at])
  // While something is dragged it changes in every picture.
  clearTimeout(writes.get(id))
  writes.set(id, setTimeout(() => {
    writes.delete(id)
    const { [id]: had, ...rest } = stored()
    if (!had && !own) return
    try { localStorage.setItem(KEPT, JSON.stringify(own ? { ...rest, [id]: own } : rest)) } catch { /* Then they go by the order of the dots next time. */ }
  }, 400))
}
/** Equal spots are one target. now: these are the ones in force, so their letters are remembered. */
export function lettered(id: string, looks: Vec3[], now = true): Target[] {
  const was = last.id === id ? last : begin(id)
  const taken = new Set<number>()
  const all = things(looks).map((q) => ({ ...q, key: -1 }))
  const give = (q: (typeof all)[0], key: number) => { q.key = key; taken.add(key) }
  // Those that stay where they were.
  for (const q of all) { const k = was.at.findIndex((p, i) => p && !taken.has(i) && alike(p, q.at)); if (k >= 0) give(q, k) }
  // The one that was moved: of the letters just in use the nearest.
  for (const q of all.filter((q) => q.key < 0)) {
    const free = [...was.used].filter((k) => !taken.has(k)).sort((a, b) => away(was.at[a], q.at) - away(was.at[b], q.at))
    if (free.length) give(q, free[0])
  }
  for (const q of all) if (q.key < 0) { let k = 0; while (taken.has(k)) k++; give(q, k) }
  if (now) {
    const at = [...was.at]
    for (const q of all) at[q.key] = q.at
    last = { id, at, used: taken }
    keep(id, all)
  }
  return all.sort((a, b) => a.key - b.key)
}
