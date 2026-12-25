import { Quaternion, Vector3 } from 'three'
import type { Vec3 } from '../../journey'
import type { Shape } from '../../world/setup'
import type { Water } from '../../world/water/settings'
import type { Part } from './history'
import { round } from './look'
import type { Tip } from './ready'
import { add, make } from './table'

// Suggestions of night/identify (GET /ready, "identify"): clean-up shapes, water, how a scan comes and goes, how it is shown.
// Names and units are those of the settings already. Only the points have to be moved: they count from the seat in the file, and the
// page may use another one, some metres off or turned by a fraction of a degree. A file that may be missing, half written or different one day: what is not there is not suggested.

type Any = Record<string, unknown>
type Place = { rotation?: number[]; scale?: number; offset?: number[] }
type Pair = [number, number]
const bag = (v: unknown): Any => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Any) : {})
const near = (a: number[] | undefined, b: number[] | undefined, by: number) => !!a && !!b && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < by)

/** Names of files say nothing to anybody. */
const plain = (s: string) => s.replace(/\s*\(?\b[\w-]+\.json\)?:?\s*/g, ' ').trim()
const count = (n: number, one: string, off: number) => (n ? `${n} ${one}${n > 1 ? 's' : ''}${off ? `, ${off} switched off` : ''}` : 'none')
const water = (e: unknown) => ((bag(bag(e).scene).water as Water[] | undefined) ?? [])
// Two lines of their own, because the lines of a shape or a water only exist once there is one. They come in switched off.
add(
  {
    key: 'pieces', group: 'clear', apart: true, name: 'Loose pieces', hint: 'What floats clear of everything that stands. Taking the shapes over changes nothing yet: each is switched off until you switch it on.',
    paths: ['scene.clean.shapes'], sign: 'the shapes around the pieces', why: () => ({ tag: 'standard', text: 'nothing is taken away' }),
    read: (_, e) => { const l = e.scene?.clean?.shapes ?? []; return count(l.length, 'shape', l.filter((s) => s.off).length) },
  },
  {
    key: 'waters', group: 'shown', apart: true, name: 'Water found', hint: 'Taking it over changes nothing yet: each water is switched off until you switch it on.',
    paths: ['scene.water'], sign: 'the outline of the water', why: () => ({ tag: 'standard', text: 'the water of the scan' }),
    read: (_, e) => { const l = water(e); return count(l.length, 'water', l.filter((w) => w.on === false).length) },
  },
)

export function found(raw: unknown, now?: Place): Tip[] {
  const file = bag(raw)
  const seat = bag(file.seat) as Place
  const [was, is] = [seat, now].map((s) => (s?.rotation?.length === 4 ? new Quaternion(...(s.rotation as [number, number, number, number])).normalize() : undefined))
  // Turned further than this it is another line-up, and these points belong to nothing any more.
  const same = !!was && !!is && was.angleTo(is) < 0.1 && Math.abs((seat.scale ?? 1) - (now?.scale ?? 1)) < 0.002
  const m = same && near(seat.offset, now?.offset, 1000)
  const lean = m ? is!.clone().multiply(was!.invert()) : new Quaternion()
  const spot = (p: Vec3) => new Vector3(...p).sub(new Vector3(...(seat.offset as Vec3))).applyQuaternion(lean).add(new Vector3(...(now!.offset as Vec3))).toArray().map((x) => round(x)) as Vec3
  const out: Tip[] = []
  for (const [name, r] of Object.entries(bag(file.suggest))) {
    const { value, line, sure, source, ask, items } = bag(r)
    if (typeof line !== 'string' || typeof source !== 'string' || value === undefined) continue
    let v = value
    // On a sheet of water every point turns with it; its height is taken in the middle.
    const level = (w: Water) => { const n = w.outline.length; return spot([w.outline.reduce((a, q) => a + q[0], 0) / n, w.level, w.outline.reduce((a, q) => a + q[1], 0) / n])[1] }
    const flat = (y: number) => (p: Pair): Pair => { const q = spot([p[0], y, p[1]]); return [q[0], q[2]] }
    if (name === 'scene.clean.shapes' || name === 'scene.water' || name === 'scene.dan') {
      if (!m) continue // turned or sized another way since: these points belong to nothing any more
      if (name === 'scene.dan') v = { ...bag(value), at: spot(bag(value).at as Vec3) }
      else if (name === 'scene.water') v = (value as Water[]).map((w) => ({ ...w, on: false, level: level(w), outline: w.outline.map(flat(w.level)), ...(w.holes && { holes: w.holes.map((h) => h.map(flat(w.level))) }), ...(w.spouts && { spouts: w.spouts.map((s) => [...flat(w.level)([s[0], s[1]]), s[2]]) }), ...(w.zones && { zones: w.zones.map((z) => ({ ...z, at: z.at.map(flat(w.level)) })) }) }))
      else v = (value as Shape[]).map((s) => ({ ...s, off: true, at: spot(s.at) }))
    }
    const asks = Array.isArray(items) ? items.map((i, n) => (items.length > 1 ? `${n + 1}. ` : '') + String(bag(i).ask ?? bag(i).name ?? '')).join(' ') : typeof ask === 'string' ? ask : undefined
    // Water that hardly touches what is shown is no question. It is still offered in its own line.
    const aside = name === 'scene.water' && Array.isArray(items) && items.length > 0 && items.every((i) => Number(bag(i).insideCircleShown ?? 1) < 0.05)
    out.push({ key: line, part: make(name, v) as Part, ...(line === 'from' && { also: ['whole', 'gone'] }), ...(asks && { ask: asks }), ...(aside && { quiet: true }), from: plain(source), sure: sure === 'certain' || sure === 'measured' ? sure : 'guess' })
  }
  return out
}
