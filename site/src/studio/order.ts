import type { Said } from './api'

// The order of the versions of a place, worked out from what was said about them. Nothing but the answers is stored, so
// taking one back is enough to undo it, on every device.

/** favourite: which of the few most promising is best. others: could one of the rest beat it? three: second and third place. */
export type Stage = 'favourite' | 'others' | 'three'
export interface Ask {
  a: string
  b: string
  stage: Stage
  /** How many questions this stage still takes: exactly for the first two, at most for the last. */
  left: number
}
export interface Order {
  /** Best first. Versions in one group are equally good. */
  tiers: string[][]
  /** Not in the order yet. */
  open: string[]
  /** The question that helps most now. */
  ask?: Ask
}
type Fact = { a: string; b: string; win: 'a' | 'b' | 'same' }

/** Only the best three are told apart by questions. Whatever is worse goes to the rest, or it would take too many. */
const BEST = 3
const fine = (s: Said) => !!s && typeof s === 'object' && ('order' in s ? Array.isArray(s.order) && s.order.every(Array.isArray) : 'win' in s && !!s.a && !!s.b)
/** ways: those there is a choice of, the most promising first. few: those among which the favourite is looked for first. */
export function orderOf(said: Said[], ways: string[], few = ways): Order {
  const log = said.filter(fine)
  const have = new Set(ways)
  let tiers: string[][] = []
  let facts: Fact[] = []
  const placed = (w: string) => tiers.findIndex((t) => t.includes(w))
  const without = (w: string) => void (tiers = tiers.map((t) => t.filter((x) => x !== w)).filter((t) => t.length))
  /** Between which groups it belongs, as far as is known. same: into this one. */
  const range = (w: string) => {
    let [low, high] = [0, tiers.length]
    let same = -1
    for (const f of facts) {
      const mine = f.a === w ? 'a' : f.b === w ? 'b' : undefined
      const i = mine ? placed(mine === 'a' ? f.b : f.a) : -1
      if (i < 0) continue
      if (f.win === 'same') same = i
      else if (f.win === mine) high = Math.min(high, i)
      else low = Math.max(low, i + 1)
    }
    return { low, high, same }
  }
  const settle = () => {
    for (let again = true; again; ) {
      again = false
      for (const w of new Set(facts.flatMap((f) => [f.a, f.b]))) {
        if (placed(w) >= 0) continue
        const { low, high, same } = range(w)
        if (same >= 0) tiers[same].push(w)
        else if (low >= BEST && tiers[BEST]) tiers[BEST].push(w)
        else if (low >= BEST || low >= high) tiers.splice(low >= BEST ? BEST : low, 0, [w])
        else continue
        again = true
      }
    }
  }
  for (const s of log) {
    if ('order' in s) {
      tiers = s.order.map((t) => t.filter((w) => have.has(w))).filter((t) => t.length)
      facts = []
      continue
    }
    if (!have.has(s.a) || !have.has(s.b)) continue
    const [i, j] = [placed(s.a), placed(s.b)]
    if (i >= 0 && j >= 0) {
      // Asked again: what was said last counts, and the better one moves up to just above the other.
      if (s.win === 'same' ? i === j : s.win === 'a' ? i < j : j < i) continue
      const [up, down] = s.win === 'b' ? [s.b, s.a] : [s.a, s.b]
      without(up)
      if (s.win === 'same') tiers[placed(down)].push(up)
      else tiers.splice(placed(down), 0, [up])
      continue
    }
    if (!tiers.length) tiers = [[s.a]]
    facts.push(s)
    settle()
  }
  const open = ways.filter((w) => placed(w) < 0)
  if (!open.length || ways.length < 2) return { tiers, open }
  const question = (next: string, other: string, stage: Stage, left: number): Order => {
    // Which is A and which is B must not tell anything.
    const flip = [...`${next}${other}${log.length}`].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 7 < 3
    return { tiers, open, ask: { ...(flip ? { a: other, b: next } : { a: next, b: other }), stage, left } }
  }
  const start = few.filter((w) => have.has(w))
  if (!tiers.length) {
    const [one, two] = start.length > 1 ? start : ways
    return question(two, one, 'favourite', Math.max(1, start.length - 1))
  }
  // Each one that could still be the best is held against the best so far: one question each.
  const best = tiers[0][0]
  const chance = open.filter((w) => !range(w).low)
  const first = chance.filter((w) => start.includes(w))
  if (first.length) return question(first[0], best, 'favourite', first.length)
  if (chance.length) return question(chance[0], best, 'others', chance.length)
  const steps = (n: number) => Math.ceil(Math.log2(n + 1))
  const next = open[0]
  const { low, high } = range(next)
  const top = Math.min(high, BEST)
  const left = steps(top - low) + open.slice(1).reduce((n, _, i) => n + steps(Math.min(BEST, tiers.length + 1 + i) - 1), 0)
  return question(next, tiers[(low + top) >> 1][0], 'three', left)
}
/** The same order with one version moved to another rank (0 is best). */
export function moved(tiers: string[][], way: string, to: number): string[][] {
  const flat = tiers.flat().filter((w) => w !== way)
  flat.splice(Math.max(0, Math.min(flat.length, to)), 0, way)
  return flat.map((w) => [w])
}
