import type { Vec3 } from '../../journey'
import { API } from '../api'

import type { Part } from './history'
import { type About, about } from './about'
import { found } from './identify'
import { metres, round } from './look'

// What the night measured or suggests for a place (GET /ready, see progress.py). The files belong to another step of the work and
// may be missing, half written or look different one day: whatever is not there is simply not suggested.

/** A suggestion for one line of the panel (table.ts). part: what "Looks right" puts in. Without it, it is only a question. */
export interface Tip {
  key: string
  part?: Part
  /** Lines that change with it and need no question of their own. */
  also?: string[]
  /** Only offered in its own line, not among the things to check. */
  quiet?: boolean
  /** In words, when it is a question. */
  ask?: string
  /** Where it comes from, and how sure it is. */
  from: string
  sure: 'certain' | 'measured' | 'guess'
  /** Only a part of it was measured. */
  partly?: boolean
}
export interface Ready {
  tips: Tip[]
  /** What was found out and can not be changed here: town, date, light. */
  about: About
}
type Any = Record<string, unknown>
const bag = (v: unknown): Any => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Any) : {})
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const words = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const list = (v: unknown, n: number): number[] | undefined => (Array.isArray(v) && v.length >= n && v.every((x) => num(x) !== undefined) ? (v as number[]) : undefined)
const surely = (v: unknown): Tip['sure'] => (v === 'certain' || v === 'confirmed' ? 'certain' : v === 'measured' ? 'measured' : 'guess')

type Seat = { offset?: Vec3; rotation?: number[]; scale?: number }
/** seat: of the scan as the page places it now (transform), s: metres of path where the walk stops for it. */
export function sort(raw: unknown, seat: Seat | undefined, s: number): Ready {
  const { view, align, details, identify } = bag(raw)
  const offset = seat?.offset
  const tips: Tip[] = []
  const v = bag(view)
  const of = (k: string) => {
    const x = bag(v[k])
    return { v: bag(x.value), from: words(x.source) ?? 'measured on the scan', sure: surely(x.sure) }
  }
  // Points there count from the middle the place would get. Here it keeps the one it has.
  const to = list(bag(bag(v.overrides).transform).offset, 3)
  const move = to && offset ? offset.map((x, i) => x - to[i]) : [0, 0, 0]
  const spot = (p: unknown): Vec3 | undefined => {
    const l = list(p, 3)
    return l && (l.map((x, i) => round(x + move[i])) as Vec3)
  }

  // ---- where it stands
  const a = bag(align)
  const fix = bag(a.proposal)
  const shift = list(fix.shift, 2)
  if (shift) {
    const within = num(fix.within)
    const from = `buildings and edges of the scan compared with the map${within ? `, good to about ${metres(within)}` : ''}`
    tips.push({ key: 'place', part: { scene: { shift: { east: round(shift[0]), south: round(-shift[1]) } } }, from, sure: 'guess' })
    const turn = num(fix.turn)
    // Azimuth grows from south to east, a turn on the map from north to east: the other way round.
    if (turn && Math.abs(turn) > 0.2) tips.push({ key: 'turn', part: { scene: { shift: { turn: round((-turn * Math.PI) / 180, 4) } } }, from, sure: 'guess' })
  } else if (a.sure === 'guess' || a.sure === 'gps') tips.push({ key: 'place', ask: 'Does it stand in the right place on the map?', from: a.sure === 'gps' ? 'placed by GPS only, which can be some metres off' : 'fitted to the map, but not surely', sure: 'guess' })

  // ---- how it is shown
  const circle = of('circle')
  const reach = num(circle.v.reach)
  if (reach) {
    const middle: [number, number] | null = Math.hypot(move[0], move[2]) > 1 ? [round(move[0], 1), round(move[2], 1)] : null
    tips.push({ key: 'circle', part: { scene: { clean: { reach: Math.min(400, Math.max(2, reach)), ...(middle && { middle }) } } }, from: circle.from, sure: circle.sure })
  }
  const camera = (k: 'walk' | 'closer') => {
    const c = of(k)
    const [azimuth, pitch] = [num(c.v.azimuth), num(c.v.pitch)]
    const d = bag(c.v.distance)
    const focus = spot(c.v.focus ?? c.v.look)
    const desk = num(d.desk) ?? num(c.v.distance)
    const phone = num(d.phone) ?? num(c.v.phone)
    if (azimuth === undefined || pitch === undefined || !desk || !focus) return
    // On upright screens the site steps back by an eighth on its own, see rig.ts.
    return { ...c, desk: { azimuth, pitch, distance: desk, focus }, phone: phone && { azimuth, pitch, distance: round(phone / 1.12, 1), focus } }
  }
  const [first, near] = [camera('walk'), camera('closer')]
  if (first) {
    tips.push({ key: 'arrive', part: { scene: { walk: { ...first.desk, ...(first.phone && { portrait: first.phone }) } } }, ...(first.phone && { also: ['arrivePhone'] }), from: first.from, sure: first.sure })
  }
  if (near) {
    // How near, far, low and high one may go belongs to this view.
    const limits = bag(bag(bag(v.overrides).scene).limits)
    const pitch = list(limits.pitch, 2)
    const range = list(limits.distance, 2)
    tips.push({
      key: 'closer', from: near.from, sure: near.sure,
      also: [...(near.phone ? ['closerPhone'] : []), ...(pitch ? ['tilt'] : []), ...(range ? ['range'] : [])],
      part: {
        view: { ...near.desk, fixed: true, ...(near.phone && { portrait: { ...near.phone, fixed: true } }) },
        ...((pitch || range) && { scene: { limits: { ...(pitch && { pitch: [pitch[0], pitch[1]] as [number, number] }), ...(range && { distance: [range[0], range[1]] as [number, number] }) } } }),
      },
    })
  }

  // ---- the way
  const best = bag(of('path').v.bestSeen)
  const at = num(best.s)
  if (at !== undefined && Math.abs(at - s) >= 10 && Math.abs(at - s) <= 3000) tips.push({ key: 'stop', part: { scene: { come: { stop: Math.round(at - s) } } }, from: 'from here the place is seen best from the path', sure: 'measured' })

  // ---- about it
  const d = bag(bag(details).details ?? details)
  const dan = Array.isArray(v.dan) ? bag(v.dan[0]) : bag(v.dan)
  const feet = spot(bag(dan.value).feet)
  const yaw = num(bag(dan.value).yaw)
  const where = words(bag(dan.value).where)
  if (feet) tips.push({ key: 'dan', part: { scene: { dan: { at: feet, ...(yaw !== undefined && { yaw }) } } }, from: `found in the pictures${where ? `: ${where}` : ''}. The direction you face is a guess`, sure: surely(dan.sure), partly: yaw !== undefined })
  const text = words(bag(d.text).value)
  if (text) tips.push({ key: 'text', part: { scene: { about: { text: text.slice(0, 600) } } }, from: 'put together from date, light and the map', sure: 'guess', quiet: true })
  // What night/identify found. Its spot for Dan is measured more directly; for the rest the walk's own suggestions come first.
  const more = found(identify, seat).filter((t) => t.key === 'dan' || !tips.some((o) => o.key === t.key || o.also?.includes(t.key)))
  return { tips: [...tips.filter((t) => t.key !== 'dan' || !more.some((o) => o.key === 'dan')), ...more], about: about(raw) }
}

/** A place the night has not finished yet is asked for again the next time. */
const known = new Map<string, Promise<unknown>>()
export async function ready(id: string, seat: Seat | undefined, s: number): Promise<Ready> {
  if (!known.has(id)) known.set(id, fetch(`${API}ready?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((r) => { if (!bag(r).identify) known.delete(id); return r }))
  try {
    return sort(await known.get(id), seat, s)
  } catch (e) {
    console.warn('no suggestions for', id, e)
    return { tips: [], about: about(undefined) }
  }
}

/** Forgets them, so that they are asked for again when the place is opened next. */
export const again = (id: string) => known.delete(id)
