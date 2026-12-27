// The settings of a place as nested groups. Lists count as one value.

export type Bag = Record<string, unknown>
const group = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Said whole or not at all: half a sphere means nothing, and dots of two paths do not mix (docs/scene-settings.md). */
const whole = (k: string, v: unknown) => k === 'sphere' || k === 'me' || (k === 'path' && group(v) && 'in' in v)
/** `change` on top of `old`, group by group. null takes a value away, and empty groups go. */
export function put(old: unknown, change: unknown): Bag {
  const out: Bag = group(old) ? { ...old } : {}
  for (const [k, v] of Object.entries((change ?? {}) as Bag)) {
    const next = group(v) && !whole(k, v) ? put(out[k], v) : v
    if (next === null || next === undefined || (group(next) && !Object.keys(next).length)) delete out[k]
    else out[k] = next
  }
  return out
}
/** What to send so that `was` becomes `is`. */
export function changes(is: unknown, was: unknown): Bag {
  const [a, b] = [is, was].map((v) => (group(v) ? v : {}))
  const out: Bag = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (equal(a[k], b[k])) continue
    out[k] = a[k] === undefined ? null : group(a[k]) && group(b[k]) && !whole(k, a[k]) ? changes(a[k], b[k]) : a[k]
  }
  return out
}
/** Lists of which each thing counts for itself: two devices may each have added one. */
const EACH = /^scene\.(clean\.shapes|checked|notes)$/
/** What is in the first list and not in the second. */
const less = (x: unknown[], y: unknown[]) => {
  const rest = [...y]
  return x.filter((v) => {
    const i = rest.findIndex((q) => equal(q, v))
    if (i >= 0) rest.splice(i, 1)
    return i < 0
  })
}
function both(there: unknown, was: unknown, mine: unknown) {
  if (equal(there, was)) return mine
  const [n, w, m] = [there, was, mine].map((l) => (Array.isArray(l) ? (l as unknown[]) : []))
  const kept = less(n, less(w, m))
  return [...kept, ...less(less(m, w), kept)]
}
/** Waters stay in their order, so each is joined by itself: two devices may have changed one each. */
function waters(there: unknown, was: unknown, mine: unknown) {
  const [n, w, m] = [there, was, mine].map((l) => (Array.isArray(l) ? (l as unknown[]) : []))
  if (Array.isArray(mine) && !m.length) return mine
  if (n.length === w.length && w.length === m.length) return m.map((x, i) => (equal(x, w[i]) ? n[i] : rejoin(n[i], w[i], x)))
  return both(there, was, mine)
}
/** What is there now, with everything on top that was changed on the way from `was` to `mine`. An empty list is as good as none;
 *  only of water it says something: no water here, whatever was measured. */
export function rejoin(there: unknown, was: unknown, mine: unknown, at = ''): Bag {
  const [n, w, m] = [there, was, mine].map((v) => (group(v) ? v : {}))
  const out = { ...n }
  for (const k of new Set([...Object.keys(w), ...Object.keys(m)])) {
    if (equal(m[k], w[k])) continue
    const v = at + k === 'scene.water' ? waters(n[k], w[k], m[k]) : EACH.test(at + k) ? both(n[k], w[k], m[k]) : (group(m[k]) || group(w[k])) && !whole(k, m[k]) && !whole(k, w[k]) ? rejoin(n[k], w[k], m[k], `${at + k}.`) : m[k]
    if (v === undefined || v === null || (Array.isArray(v) && !v.length && at + k !== 'scene.water') || (group(v) && !Object.keys(v).length)) delete out[k]
    else out[k] = v
  }
  return out
}
/** Without what the place says by itself. A camera path is only ever stored whole. */
export function own(v: unknown, base: unknown): Bag {
  const b = group(base) ? base : {}
  return put({}, Object.fromEntries(Object.entries((v ?? {}) as Bag).flatMap(([k, x]) => (equal(x, b[k]) ? [] : [[k, group(x) && k !== 'path' && !whole(k, x) ? own(x, b[k]) : x]]))))
}
/** Equal for the eye: a missing value and an empty group are the same. */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]))
  const bare = (v: unknown) => v === undefined || v === null || (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(bare))
  if (bare(a) || bare(b)) return bare(a) && bare(b)
  if (typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => equal(x[k], y[k]))
}
