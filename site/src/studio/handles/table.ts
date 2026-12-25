import type { Vec3 } from '../../journey'
import { HIDDEN, plays } from '../../world/hidden'
import { REACH, SEATS } from '../../world/seats'
import { PITCH, SOFT, graded, gradeOf, pathOf } from '../../world/setup'
import { hourOf } from '../../world/shift'
import { DRIFT } from '../../world/way'
import type { Entry } from '../api'
import { aim } from '../arrive'
import { equal } from '../desk'
import { now } from '../state'
import type { Part } from './history'
import { is } from './store'
import { type Ctx, MOST, bounds, circle, comes, danOf, deg, edge, metres, rad, round, viewOf, wind } from './look'

// Every number the site is told about a place, once. The panel, the names on the picture and the list in docs/scene-settings.md
// are all made from this. Another kind of setting (water, shapes that clean up) adds its lines with add() and its handles in kinds.ts.

export type Group = 'stand' | 'shown' | 'clear' | 'look' | 'way' | 'mood' | 'about'
export const GROUPS: [Group, string, string][] = [
  ['stand', 'Where it stands', 'The scan on the map.'],
  ['shown', 'How it is shown', 'How much of the scan visitors see.'],
  ['clear', 'Clean up', 'Takes away what floats in the air. Nothing is lost: every scan keeps all its points.'],
  ['look', 'Where one looks from', 'The views, and how far visitors can move.'],
  ['way', 'Way in and out', 'How it appears on the walk, and goes again.'],
  ['mood', 'Mood', 'Light, colour, fog and sun.'],
  ['about', 'About this place', 'Its name, and what is known.'],
]

/** One slider. A number on a scale that is even for the hand. */
export interface Dial {
  name: string
  min: number
  max: number
  step: number
  get: (c: Ctx, e: Entry) => number
  put: (c: Ctx, v: number) => Part
  read: (v: number) => string
  /** Small numbers get as much room as large ones. */
  even?: boolean
}
export interface Item {
  key: string
  group: Group
  name: string
  hint?: string
  /** Where it is kept. Taking these away brings back the default. */
  paths: string[]
  on?: (c: Ctx) => boolean
  read: (c: Ctx, e: Entry) => string
  /** Where the default comes from, when nobody chose. */
  why: (c: Ctx) => { tag: 'measured' | 'standard'; text: string }
  dials?: (c: Ctx) => Dial[]
  choice?: { options: [string, string][]; get: (e: Entry, c: Ctx) => string; put: (v: string, c: Ctx) => Part }
  /** One of the four views. */
  view?: { first: boolean; tall: boolean }
  back?: (c: Ctx) => Part
  usual?: (c: Ctx) => Entry
  /** What is changed, if it is more than its paths say. */
  changed?: (c: Ctx) => boolean
  /** Shown as a slider all the time. */
  strip?: boolean
  /** Words to write. */
  words?: { long?: boolean; most: number }
  /** "Everything back to default" and the broken line of the default leave it alone. */
  apart?: boolean
  /** How it is shown in the scene, for the list. */
  sign: string
}

const inGame = (c: Ctx, e: Entry) => plays({ ...c.p, view: e.view, scene: e.scene })

// ---- reading and writing nested values
type Bag = Record<string, unknown>
export const at = (e: unknown, path: string) => path.split('.').reduce<unknown>((o, k) => (o as Bag | undefined)?.[k], e)
export function make(path: string, v: unknown): Part {
  return path.split('.').reduceRight<unknown>((o, k) => ({ [k]: o }), v) as Part
}
export function join(...parts: Part[]): Part {
  const mix = (a: Bag, b: Bag): Bag => {
    const out = { ...a }
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? mix(out[k] as Bag, v as Bag) : v
    return out
  }
  return parts.reduce((a, b) => mix(a as Bag, b as Bag) as Part, {})
}
export const changed = (i: Item, c: Ctx) => i.changed?.(c) ?? i.paths.some((p) => at(c.own, p) !== undefined && !equal(at(c.own, p), at(c.b, p)))
export const back = (i: Item, c: Ctx): Part => i.back?.(c) ?? join(...i.paths.map((p) => make(p, null)))
/** As it would be with the default of this one line. */
export function usual(i: Item, c: Ctx): Entry {
  if (i.usual) return i.usual(c)
  const e = structuredClone(c.e) as Bag
  for (const p of i.paths) {
    const keys = p.split('.')
    const last = keys.pop()!
    const v = at(c.b, p)
    let o: Bag | undefined = e
    for (const k of keys) o = (v === undefined ? o?.[k] : o && (o[k] ??= {})) as Bag | undefined
    if (!o) continue
    if (v === undefined) delete o[last]
    else o[last] = v
  }
  return e as Entry
}
/** Everything it suggests is so already, but for what the hand can not see. */
export function within(part: unknown, e: unknown): boolean {
  if (typeof part === 'number') return typeof e === 'number' && Math.abs(part - e) < Math.max(0.02, Math.abs(part) * 0.004)
  if (Array.isArray(part)) return Array.isArray(e) && part.every((x, i) => within(x, e[i]))
  if (part && typeof part === 'object') return Object.entries(part).every(([k, v]) => within(v, (e as Record<string, unknown> | undefined)?.[k]))
  return equal(part, e)
}
export function source(i: Item, c: Ctx): { tag: 'yours' | 'agreed' | 'measured' | 'standard'; text: string } {
  // Taken over from the suggestions, and not touched since.
  if (changed(i, c) && is().tips.some((t) => (t.key === i.key || t.also?.includes(i.key)) && t.part && c.own.scene?.checked?.includes(t.key) && within(t.part, c.e))) return { tag: 'agreed', text: 'suggested, and you agreed' }
  if (changed(i, c)) return { tag: 'yours', text: 'your choice' }
  return i.why(c)
}
export const TAGS = { yours: 'Your choice', agreed: 'Suggested, you agreed', measured: 'Measured', standard: 'Standard' }

// ---- small helpers for the lines
const standard = (text: string) => () => ({ tag: 'standard' as const, text })
const number = (path: string, usual: number) => ({ get: (_: Ctx, e: Entry) => (at(e, path) as number | undefined) ?? usual, put: (_: Ctx, v: number) => make(path, v) })
/** A slider whose neutral place is not written down. */
const tone = (path: string, usual: number, name: string, min: number, max: number, step: number, read: (v: number) => string): Dial => ({
  name, min, max, step, read, get: (_, e) => (at(e, path) as number | undefined) ?? usual, put: (c, v) => make(path, Math.abs(v - ((at(c.b, path) as number | undefined) ?? usual)) < step / 2 ? null : v),
})
const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 100))
const filmed = (v: number, usual: number, else_: string) => (Math.abs(v - usual) < 1e-6 ? 'as filmed' : else_)
export const tilt = (d: number) => (d < 0 ? `${-d}° up` : d ? `${d}° down` : 'level')
const clock = (h: number) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
const outside = (c: Ctx) => c.e.scene?.setting !== 'indoor'

export function readView(c: Ctx, first: boolean, tall: boolean, e: Entry) {
  const { eye, look } = viewOf(c, first, tall, e === c.e ? undefined : e)
  const a = aim({ eye: eye.toArray() as Vec3, look: look.toArray() as Vec3 })
  return `${metres(a.distance)} away, from the ${wind(eye.x - look.x, eye.z - look.z)}, looking ${tilt(deg(a.pitch))}`
}
const far = (c: Ctx) => aims(c, false, false).distance
export const pitchOf = (e: Entry) => e.scene?.limits?.pitch ?? PITCH
/** Nearest and farthest a visitor may go close to it, as rig.ts works it out. */
export const rangeOf = (c: Ctx, e: Entry): [number, number] => e.scene?.limits?.distance ?? [bounds(c, e).near, bounds(c, e).far]
/** Limits always leave room for the closer view itself: visitors would otherwise never see it as it was set. */
export function limit(c: Ctx, what: 'distance' | 'pitch', k: number, v: number): Part {
  const old = what === 'pitch' ? pitchOf(c.e) : rangeOf(c, c.e)
  const own = [false, true].map((tall) => { const { eye, look } = viewOf(c, false, tall); return aim({ eye: eye.toArray() as Vec3, look: look.toArray() as Vec3 })[what] })
  const n = what === 'pitch' ? 3 : 2
  // Never so close together that nothing is left to move in.
  const gap = (low: number) => (what === 'pitch' ? low + 0.1 : low * 1.1)
  const [least, most] = what === 'pitch' ? [-1.5, 1.5] : [0.1, 5000]
  let low = Math.max(least, Math.min(k ? old[0] : v, ...own))
  let high = Math.min(most, Math.max(k ? v : old[1], ...own))
  if (high < gap(low)) k && gap(low) <= most ? (high = gap(low)) : (low = what === 'pitch' ? high - 0.1 : high / 1.1)
  const to: [number, number] = [low, high]
  return { scene: { limits: { [what]: [round(to[0], n), round(to[1], n)] } } } as Part
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const aims = (c: Ctx, first: boolean, tall: boolean, e?: Entry) => { const { eye, look } = viewOf(c, first, tall, e); return aim({ eye: eye.toArray() as Vec3, look: look.toArray() as Vec3 }) }
/** How low and high one may set a view: as visitors may go, and always as far as the site shows this one already. */
export function room(c: Ctx, first: boolean, tall: boolean): [number, number] {
  const own = [aims(c, first, tall).pitch, aims(c, first, tall, c.b).pitch]
  const [low, high] = pitchOf(c.e)
  return [Math.min(low, ...own), Math.max(high, ...own)]
}
/** How far one can turn: at least so far that the closer views are among it. */
export function turnTo(c: Ctx, middle: number, half: number): Part {
  const least = Math.max(0.17, ...[false, true].map((tall) => Math.abs(wrap(aims(c, false, tall).azimuth - middle))))
  half = Math.max(half, least)
  return { scene: { limits: { yaw: half > Math.PI - 0.06 ? null : [round(wrap(middle), 3), round(half + 0.001, 3)] } } } as Part
}
/** A view that is set outside of the limits widens them, or visitors would be shown another one. */
export function fit(c: Ctx, { azimuth, pitch }: { azimuth?: number; pitch?: number }): Part {
  const { yaw } = c.e.scene?.limits ?? {}
  const [low, high] = pitchOf(c.e)
  let limits: Record<string, [number, number] | null> = {}
  if (yaw && azimuth !== undefined) {
    const d = wrap(azimuth - yaw[0])
    if (Math.abs(d) > yaw[1]) {
      const half = (yaw[1] + Math.abs(d)) / 2 + 0.03
      limits.yaw = half > Math.PI - 0.06 ? null : [round(wrap(yaw[0] + Math.sign(d) * (Math.abs(d) - yaw[1]) / 2), 3), round(half, 3)]
    }
  }
  if (pitch !== undefined && (pitch < low || pitch > high)) limits = { ...limits, pitch: [round(Math.min(low, pitch), 3), round(Math.max(high, pitch), 3)] }
  return Object.keys(limits).length ? ({ scene: { limits } } as Part) : {}
}
/** The direction visitors look in by themselves, for the middle of what they may turn. */
export const facing = (c: Ctx) => { const { eye, look } = viewOf(c, false, false); return round(Math.atan2(eye.x - look.x, eye.z - look.z), 3) }
export const sightOf = (c: Ctx, e: Entry) => e.scene?.look?.sight ?? 2.75 * Math.max(far(c), 20)

const wayUsual = (c: Ctx) => comes(c, { ...c.e, scene: { ...c.e.scene, come: undefined } })
const inside = (n: { from: number; whole: number; gone: number }) => {
  const from = Math.min(MOST, Math.max(10, Math.round(n.from)))
  return { from, whole: Math.max(0, Math.min(from - 5, Math.round(n.whole))), gone: Math.min(MOST, Math.max(10, Math.round(n.gone))) }
}
/** One of the three marks. The others keep the places they have, or they would jump when the first is moved. */
export function setCome(c: Ctx, k: 'from' | 'whole' | 'gone', v: number): Part {
  const n = comes(c)
  const next = { from: Math.round(n.from), whole: Math.round(n.whole), gone: Math.round(n.gone), [k]: Math.round(v) }
  if (k === 'whole') next.whole = Math.min(next.whole, next.from - 10)
  else if (k === 'from') next.from = Math.max(next.whole + 10, next.from)
  return { scene: { come: inside(next) } }
}
const come = (k: 'from' | 'whole' | 'gone', name: string, hint: string, read: (v: number) => string, sign: string): Item => ({
  key: k, group: 'way', name, hint, sign, paths: [`scene.come.${k}`],
  read: (c, e) => read(comes(c, e)[k]),
  why: () => ({ tag: 'standard', text: 'the walk decides, from how near its camera is' }),
  // The other two stay where they are now.
  usual: (c) => ({ ...c.e, scene: { ...c.e.scene, come: { ...c.e.scene?.come, from: comes(c).from, whole: comes(c).whole, gone: comes(c).gone, [k]: wayUsual(c)[k] } } }),
  changed: (c) => !!comes(c).chosen && Math.abs(comes(c)[k] - wayUsual(c)[k]) > 5,
  back: (c) => {
    const u = wayUsual(c)
    const next = { ...comes(c), [k]: Math.round(u[k]) }
    const all = (['from', 'whole', 'gone'] as const).every((q) => Math.abs(next[q] - u[q]) <= 5)
    return { scene: { come: all ? { from: null, whole: null, gone: null } : inside(next) } }
  },
  dials: () => [{ name, min: k === 'whole' ? 0 : 20, max: 3000, step: 10, even: true, get: (c, e) => comes(c, e)[k], put: (c, v) => setCome(c, k, v), read }],
})
const view = (key: string, name: string, first: boolean, tall: boolean, hint: string): Item => ({
  key, group: 'look', name, hint, view: { first, tall }, sign: 'a small camera with a picture frame; drag the camera, its height, or what it looks at; press the eye to look through',
  paths: first ? (tall ? ['scene.walk.portrait'] : ['azimuth', 'pitch', 'distance', 'focus'].map((k) => 'scene.walk.' + k)) : tall ? ['view.portrait'] : ['azimuth', 'pitch', 'distance', 'focus', 'fixed'].map((k) => 'view.' + k),
  read: (c, e) => readView(c, first, tall, e),
  why: (c) => (first ? { tag: 'measured', text: 'from its best side, as far off as its size asks for' } : tall && !c.b.view?.portrait ? { tag: 'standard', text: 'follows the one for computers' } : c.drone ? { tag: 'measured', text: 'from the directions the drone filmed' } : { tag: 'measured', text: 'the best view of the recording' }),
  back: first || tall ? undefined : (c) => join({ view: { azimuth: null, pitch: null, distance: null, focus: null, fixed: null } }, c.own.view?.portrait && !c.own.view.portrait.fixed ? { view: { portrait: null } } : {}),
})

const items: Item[] = [
  // ---- where it stands
  {
    key: 'place', group: 'stand', name: 'Middle', hint: 'Moves the whole scan over the map. The views and circles come along.', paths: ['scene.shift.east', 'scene.shift.south'],
    sign: 'a cross with four arrows on the ground at the middle; drag it',
    read: (_, e) => { const { east = 0, south = 0 } = e.scene?.shift ?? {}; return !east && !south ? 'where it was measured' : [east && `${metres(east)} ${east > 0 ? 'east' : 'west'}`, south && `${metres(south)} ${south > 0 ? 'south' : 'north'}`].filter(Boolean).join(', ') },
    why: ({ p, drone }) => ({ tag: 'measured', text: p.fitted?.by === 'map' ? `fitted to the map, good to ${metres(p.fitted.within)}` : drone ? `by the drone’s GPS${p.fitted ? `, good to ${metres(p.fitted.within)}` : ''}` : 'by the GPS of the phone' }),
    dials: () => [
      { name: 'East and west', min: -40, max: 40, step: 0.1, ...number('scene.shift.east', 0), read: (v) => (v ? `${metres(v)} ${v > 0 ? 'east' : 'west'}` : '0') },
      { name: 'North and south', min: -40, max: 40, step: 0.1, get: (_, e) => -(e.scene?.shift?.south ?? 0), put: (_, v) => ({ scene: { shift: { south: -v } } }), read: (v) => (v ? `${metres(v)} ${v > 0 ? 'north' : 'south'}` : '0') },
    ],
  },
  {
    key: 'turn', group: 'stand', name: 'Direction', hint: 'Turns the scan on the map. The views keep their own direction: look at them once more after a large turn.', paths: ['scene.shift.turn'],
    sign: 'a ring with north and the direction of the path; drag its knob',
    read: (_, e) => { const d = round(((e.scene?.shift?.turn ?? 0) * 180) / Math.PI, 1); return d ? `turned ${Math.abs(d)}° ${d > 0 ? 'to the left' : 'to the right'}` : 'as it was measured' },
    why: ({ drone }) => ({ tag: 'measured', text: drone ? 'by the drone’s compass and the map' : 'estimated, facing along the walk' }),
    dials: () => [{ name: 'Turned', min: -180, max: 180, step: 0.5, get: (_, e) => round(-((e.scene?.shift?.turn ?? 0) * 180) / Math.PI, 1), put: (_, v) => ({ scene: { shift: { turn: v ? rad(-v) : null } } }), read: (v) => (v ? `${Math.abs(v)}° ${v > 0 ? 'right' : 'left'}` : '0°') }],
  },
  {
    key: 'height', group: 'stand', name: 'Height', hint: 'How high the scan stands in the land.', paths: ['scene.shift.up'], sign: 'an arrow upwards in the middle; drag it up or down',
    read: (_, e) => { const v = e.scene?.shift?.up ?? 0; return v ? `${metres(v)} ${v > 0 ? 'higher' : 'lower'}` : 'on the ground' },
    why: ({ drone }) => ({ tag: 'measured', text: drone ? 'its ground laid on the land of the map' : 'the phone was held 1.5 m above the ground' }),
    dials: (c) => [{ name: 'Higher or lower', min: c.drone ? -20 : -5, max: c.drone ? 20 : 5, step: 0.1, ...number('scene.shift.up', 0), read: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${metres(v)}` }],
  },
  {
    key: 'size', group: 'stand', name: 'Size', hint: 'The figure beside it is 1.75 m tall.', paths: ['scene.shift.size'], on: (c) => !c.drone, sign: 'a figure of 1.75 m beside the middle, to compare with',
    read: (_, e) => { const k = e.scene?.shift?.size ?? 1; return Math.abs(k - 1) < 0.005 ? 'as estimated' : `${Math.round(k * 100)}% of the estimate` },
    why: () => ({ tag: 'measured', text: 'estimated from how the phone was held' }),
    dials: () => [{ name: 'Size', min: 0.3, max: 3, step: 0.01, even: true, ...number('scene.shift.size', 1), read: (v) => `${Math.round(v * 100)}%` }],
  },
  // ---- how it is shown
  {
    key: 'circle', group: 'shown', name: 'Circle that is shown', hint: 'Beyond it the land of the map goes on. The walk always stays outside of it.', paths: ['scene.clean.reach'], sign: 'a ring on the ground; drag its edge',
    read: (c, e) => (e.scene?.clean?.reach === undefined ? `as usual, ${metres(edge(c))} from its middle` : `${metres(circle(c, e).outer)} from its middle`),
    why: (c) => ({ tag: 'standard', text: REACH[c.id] ? 'as far as the scan is good' : c.drone ? 'everything that was scanned' : 'the thing itself and the ground around it' }),
    dials: (c) => [{ name: 'Show only up to', min: c.drone ? 10 : 2, max: Math.round(Math.min(400, Math.max(20, edge(c) * 1.5))), step: c.drone ? 1 : 0.5, get: (_, e) => circle(c, e).outer, put: (_, v) => ({ scene: { clean: { reach: Math.max(2, v) } } }), read: metres }],
  },
  {
    key: 'soft', group: 'shown', name: 'Soft edge', hint: 'Between the two rings the scan melts into the map.', paths: ['scene.clean.soft'], on: (c) => c.drone && c.e.scene?.clean?.reach !== undefined, sign: 'the inner ring; drag it',
    read: (c, e) => { const k = circle(c, e); return `the outer ${metres(k.outer - k.inner)}` }, why: standard('the outer 15 percent'),
    dials: (c) => [{ name: 'Melts over', min: 0, max: 0.9, step: 0.01, ...number('scene.clean.soft', SOFT), read: (v) => metres(circle(c).outer * v) }],
  },
  {
    key: 'middle', group: 'shown', name: 'Middle of the circle', paths: ['scene.clean.middle'], on: (c) => c.drone && c.e.scene?.clean?.reach !== undefined, sign: 'a point in the ring; drag it',
    read: (_, e) => { const [x, z] = e.scene?.clean?.middle ?? [0, 0]; return Math.hypot(x, z) < 0.05 ? 'the middle of the scan' : `${metres(Math.hypot(x, z))} ${wind(x, z)} of the middle` }, why: standard('the middle of the scan'),
    dials: () => [0, 1].map((k) => ({ name: k ? 'North and south' : 'East and west', min: -100, max: 100, step: 0.5, get: (_: Ctx, e: Entry) => (e.scene?.clean?.middle?.[k] ?? 0) * (k ? -1 : 1), put: (c: Ctx, v: number) => { const m = [...(c.e.scene?.clean?.middle ?? [0, 0])] as [number, number]; m[k] = k ? -v : v; return { scene: { clean: { middle: m } } } }, read: (v: number) => (v ? `${metres(v)} ${k ? (v > 0 ? 'north' : 'south') : v > 0 ? 'east' : 'west'}` : '0') })),
  },
  {
    key: 'setting', group: 'shown', name: 'Kind of place', hint: 'Indoors: once somebody goes closer there is no sky, land or fog around it, only the dark. On the walk it stands in the land like all others.', paths: ['scene.setting'], sign: 'nothing to place in space; the sky and land around it change',
    read: (_, e) => ({ indoor: 'indoors', covered: 'under a roof', outdoor: 'outdoors' })[e.scene?.setting ?? 'outdoor'], why: standard('outdoors'),
    choice: { options: [['outdoor', 'Outdoors'], ['indoor', 'Indoors']], get: (e) => (e.scene?.setting === 'indoor' ? 'indoor' : 'outdoor'), put: (v) => ({ scene: { setting: v as 'indoor' } }) },
  },
  {
    key: 'largest', group: 'shown', name: 'Hide blurs larger than', hint: 'Takes away single points that are larger than the ball in the middle.', paths: ['scene.clean.largest'], on: (c) => c.drone, sign: 'a ball of that size in the middle; drag its edge',
    read: (_, e) => metres(e.scene?.clean?.largest ?? 3.6), why: standard('3.6 m'),
    dials: () => [{ name: 'Largest that stays', min: 0.3, max: 3.6, step: 0.1, get: (_, e) => e.scene?.clean?.largest ?? 3.6, put: (_, v) => ({ scene: { clean: { largest: v > 3.55 ? null : v } } }), read: metres }],
  },
  {
    key: 'grey', group: 'shown', name: 'Remove grey haze', hint: 'Takes away large, faint grey points in the air.', paths: ['scene.clean.haze'], on: (c) => c.drone, sign: 'no place in space; seen in the splat itself',
    read: (_, e) => { const v = e.scene?.clean?.haze ?? 0; return v ? `${Math.round(v * 100)}%` : 'off' }, why: standard('off'), dials: () => [tone('scene.clean.haze', 0, 'Strength', 0, 1, 0.02, (v) => (v ? `${Math.round(v * 100)}%` : 'off'))],
  },
  // ---- where one looks from
  view('arrive', 'Arrival view, computer', true, false, 'Where the walk comes down to: beside the scan, with the land around it. It never goes within the circle, so from there a view drawn nearer stays at its edge.'),
  view('arrivePhone', 'Arrival view, phone', true, true, 'The same on a phone. Until it is chosen, the walk stands far enough off there for a narrow picture.'),
  view('closer', 'Closer view, computer', false, false, 'What visitors see after pressing the place. Only then does the camera go nearer.'),
  view('closerPhone', 'Closer view, phone', false, true, 'What visitors see after pressing the place on a phone.'),
  {
    key: 'around', group: 'look', name: 'How far one can turn', paths: ['scene.limits.yaw'], sign: 'a fan on the ground around the middle; drag either side',
    read: (_, e) => { const y = e.scene?.limits?.yaw; return y && y[1] < Math.PI - 0.01 ? `${deg(y[1])}° to each side` : 'all the way round' }, why: standard('all the way round'),
    dials: () => [{ name: 'Turn at most', min: 10, max: 180, step: 5, get: (_, e) => deg(e.scene?.limits?.yaw?.[1] ?? Math.PI), put: (c, v) => (v >= 180 ? { scene: { limits: { yaw: null } } } : turnTo(c, c.e.scene?.limits?.yaw?.[0] ?? facing(c), rad(v))), read: (v) => (v >= 180 ? 'all round' : `${v}° each way`) }],
  },
  {
    key: 'tilt', group: 'look', name: 'How low and high', paths: ['scene.limits.pitch'], sign: 'an upright arc beside the middle; drag either end',
    read: (_, e) => pitchOf(e).map((v) => tilt(deg(v))).join(' to '), why: standard(`${PITCH.map((v) => tilt(deg(v))).join(' to ')}`),
    dials: () => [0, 1].map((k) => ({ name: k ? 'Highest, looking' : 'Lowest, looking', min: k ? -50 : -60, max: k ? 85 : 80, step: 1, get: (_: Ctx, e: Entry) => deg(pitchOf(e)[k]), put: (c: Ctx, v: number) => limit(c, 'pitch', k, rad(v)), read: (v: number) => tilt(Math.round(v)) })),
  },
  {
    key: 'range', group: 'look', name: 'How near and far', hint: 'After pressing the place. Farther away than this, one is back on the walk.', paths: ['scene.limits.distance'], sign: 'two marks on the line from the middle to the camera; drag them',
    read: (c, e) => rangeOf(c, e).map(metres).join(' to '), why: () => ({ tag: 'standard', text: 'so that the land around stays in the picture' }),
    dials: (c) => [0, 1].map((k) => ({ name: k ? 'Farthest' : 'Nearest', min: round(c.foot.entry * 0.05, 1), max: Math.round(c.foot.entry * 6), step: 0.1, even: true, get: (_: Ctx, e: Entry) => rangeOf(c, e)[k], put: (d: Ctx, v: number) => limit(d, 'distance', k, v), read: metres })),
  },
  {
    key: 'path', group: 'look', name: 'Camera path', hint: 'After pressing the place the camera glides through these views by itself, until somebody touches the picture. The walk itself stays beside the scan.', paths: ['scene.path', 'scene.move'], sign: 'a curve with a small camera at each view; drag a camera',
    read: (_, e) => { const p = pathOf(e.scene); return p ? `${p.keys.length} views in ${p.seconds} s` : 'none, the picture stands still' }, why: standard('none, the picture stands still'),
  },
  // ---- the way in and out
  come('from', 'Begins to appear', 'So far before the place on the path.', (v) => `${metres(v)} before`, 'the first mark on the path; drag it along'),
  come('whole', 'Stands whole', 'So far before the place on the path.', (v) => (v < 5 ? 'on arrival' : `${metres(v)} before`), 'the second mark on the path; drag it along'),
  {
    key: 'stop', group: 'way', name: 'The walker stops here', hint: 'Where the walk leaves the path and comes down to the scan.', paths: ['scene.come.stop'], sign: 'the mark on the path nearest to the place; drag it along',
    read: (_, e) => { const v = e.scene?.come?.stop ?? 0; return v ? `${metres(Math.abs(v))} ${v > 0 ? 'further on' : 'earlier'}` : 'nearest to the place' }, why: () => ({ tag: 'measured', text: 'the spot of the path nearest to it' }),
    dials: () => [{ name: 'Along the path', min: -1500, max: 1500, step: 5, ...number('scene.come.stop', 0), put: (_, v) => ({ scene: { come: { stop: v || null } } }), read: (v) => (v ? `${metres(Math.abs(v))} ${v > 0 ? 'further on' : 'earlier'}` : '0') }],
  },
  come('gone', 'Is gone', 'So far behind the place on the path.', (v) => `${metres(v)} after`, 'the last mark on the path; drag it along'),
  {
    key: 'style', group: 'way', name: 'How it appears', paths: ['scene.come.style'], sign: 'seen when the way is played', read: (_, e) => (e.scene?.come?.style === 'fade' ? 'fades in' : 'grows like a wave'), why: standard('grows like a wave'),
    choice: { options: [['wave', 'Like a wave'], ['fade', 'Fades in']], get: (e) => e.scene?.come?.style ?? 'wave', put: (v) => ({ scene: { come: { style: v === 'wave' ? null : 'fade' } } }) },
  },
  {
    key: 'seconds', group: 'way', name: 'Time to appear', hint: 'At least this long, however fast someone walks.', paths: ['scene.come.seconds'], sign: 'the time line under the picture', read: (_, e) => { const s = e.scene?.come?.seconds; return s ? `at least ${round(s, 1)} s` : 'as fast as one walks' }, why: standard('as fast as one walks'),
    dials: () => [{ name: 'At least', min: 0, max: 12, step: 0.1, get: (_, e) => e.scene?.come?.seconds ?? 0, put: (_, v) => ({ scene: { come: { seconds: v < 0.2 ? null : round(v, 1) } } }), read: (v) => (v < 0.2 ? 'as fast as one walks' : `${v.toFixed(1)} s`) }],
  },
  {
    key: 'swing', group: 'way', name: 'Turn while passing', hint: 'So far the picture turns to each side while the walk stands at the scan.', paths: ['view.turn'], sign: 'the curve of the camera bends around the scan; seen when the way is played',
    read: (_, e) => `${deg(Math.abs(e.view?.turn ?? DRIFT))}° to each side`, why: standard(`${deg(DRIFT)}° to each side`),
    dials: () => [{ name: 'To each side', min: 0, max: 60, step: 1, get: (_, e) => deg(Math.abs(e.view?.turn ?? DRIFT)), put: (c, v) => ({ view: { turn: round(rad(v) * (Math.sign(c.e.view?.turn ?? 1) || 1), 3) } }), read: (v) => `${v}°` }],
  },
  // ---- mood
  ...([
    ['exposure', 'Brightness', 0, -3, 3, 0.05, (v: number) => filmed(v, 0, `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`)],
    ['warmth', 'Warmth', 0, -1, 1, 0.02, (v: number) => filmed(v, 0, `${Math.abs(Math.round(v * 100))} ${v > 0 ? 'warmer' : 'cooler'}`)],
    ['saturation', 'Colour', 1, 0, 2, 0.02, (v: number) => filmed(v, 1, signed(v - 1))],
    ['contrast', 'Contrast', 1, 0.5, 2, 0.02, (v: number) => filmed(v, 1, signed(v - 1))],
  ] as const).map(([k, name, usual, min, max, step, read]): Item => ({
    key: k, group: 'mood', name, strip: true, paths: ['scene.look.' + k], sign: 'no place in space; the strip of colours in the panel, before and after', read: (_, e) => read((at(e, 'scene.look.' + k) as number | undefined) ?? usual), why: standard('as filmed'), dials: () => [tone('scene.look.' + k, usual, name, min, max, step, read)],
  })),
  {
    key: 'fog', group: 'mood', name: 'Soft fog', hint: 'The far side goes soft, what is near stays clear.', paths: ['scene.look.haze'], on: outside, sign: 'the rings of "How far one sees" show where it is',
    strip: true, read: (_, e) => { const v = e.scene?.look?.haze ?? 0; return v ? `${Math.round(v * 100)}%` : 'none' }, why: standard('none'), dials: () => [tone('scene.look.haze', 0, 'Soft fog', 0, 1, 0.02, (v) => (v ? `${Math.round(v * 100)}%` : 'none'))],
  },
  {
    key: 'sight', group: 'mood', name: 'How far one sees', hint: 'Between the rings the fog grows thick, seen from the closer view. It only shows with some soft fog.', paths: ['scene.look.sight'], on: outside, sign: 'two rings around the camera of the closer view; drag the outer one',
    read: (c, e) => `${metres(sightOf(c, e))}${e.scene?.look?.haze ? '' : ', no fog now'}`, why: () => ({ tag: 'standard', text: 'from how far away one stands' }),
    dials: (c) => [{ name: 'Up to', min: 10, max: 3000, step: 5, even: true, get: (_, e) => sightOf(c, e), put: (_, v) => ({ scene: { look: { sight: v } } }), read: metres }],
  },
  {
    key: 'sun', group: 'mood', name: 'Sun', hint: 'The hour whose light falls on the map and the sky around it. The light in the scan itself was filmed.', paths: ['scene.look.hour'], on: outside, sign: 'the sun on its way over the sky of that day; drag it',
    read: (c, e) => `${clock(e.scene?.look?.hour ?? hourOf(c.p))}${e.scene?.look?.hour === undefined ? ', when it was filmed' : ''}`, why: ({ p }) => ({ tag: 'measured', text: p.date ? 'when it was filmed' : 'when you walked past' }),
    dials: (c) => [{ name: 'By the clocks there', min: 0, max: 24, step: 0.25, get: (_, e) => e.scene?.look?.hour ?? hourOf(c.p), put: (_, v) => ({ scene: { look: { hour: v } } }), read: clock }],
  },
  // ---- about
  { key: 'name', group: 'about', name: 'Name', paths: ['scene.about.name'], words: { most: 80 }, sign: 'the name at the middle', read: (c, e) => e.scene?.about?.name ?? c.p.name, why: () => ({ tag: 'standard', text: 'from the list of places' }) },
  { key: 'text', group: 'about', name: 'Text', hint: 'Kept for the site. It does not show it yet.', paths: ['scene.about.text'], words: { most: 600, long: true }, sign: 'words only', read: (_, e) => e.scene?.about?.text ?? 'none yet', why: standard('none yet') },
  {
    key: 'dan', group: 'about', name: 'Where Dan stood', hint: 'In the game this is the spot to press. Otherwise the figure of the walk stands or sits there.', paths: ['scene.dan'], on: (c) => c.drone, sign: 'a figure; drag it, or the arrow for where it looks',
    read: (c, e) => { const { at: [x, , z] } = danOf(c, e); return `${metres(Math.hypot(x, z))} ${wind(x, z)} of the middle` }, why: (c) => (SEATS[c.id] ? { tag: 'measured', text: 'where the drone saw Dan' } : HIDDEN[c.id] ? { tag: 'measured', text: 'where the photos show Dan' } : { tag: 'standard', text: 'beside it, looking at it' }),
  },
  {
    key: 'find', group: 'about', name: 'Find me', hint: 'Whoever presses on Dan in the scan gets a small surprise. Nothing on the site gives it away.', paths: ['scene.find'], on: (c) => c.drone, sign: 'the figure of "Where Dan stood"; "Try it" plays the surprise there',
    read: (c, e) => (inGame(c, e) ? 'in the game' : 'not in the game'), why: (c) => (HIDDEN[c.id] ? { tag: 'measured', text: 'Dan can be made out in this scan' } : { tag: 'standard', text: 'nobody has made out Dan here for certain' }),
    // Without a known spot it begins where the figure stands, to be dragged from there.
    choice: { options: [['yes', 'In the game'], ['no', 'Leave it out']], get: (e, c) => (inGame(c, e) ? 'yes' : 'no'), put: (v, c) => ({ scene: { find: v === 'yes', ...(v === 'yes' && !HIDDEN[c.id] && !c.e.scene?.dan ? { dan: { at: danOf(c).at.map((x) => round(x)) as Vec3 } } : {}) } }) },
  },
  { key: 'photos', group: 'about', name: 'Photos', hint: 'Where the drone took its pictures. Press a frame in the scene to look through it.', paths: [], on: (c) => c.drone, sign: 'yellow frames where each was taken', read: () => (now().shots.length ? `${now().shots.length}, where they were taken` : 'not here yet'), why: () => ({ tag: 'measured', text: 'from the line-up of the photos' }) },
]
/** Further lines, from another part of the studio. */
export const add = (...more: Item[]) => void items.push(...more.filter((m) => !items.some((i) => i.key === m.key)))
export const all = () => items
export const lines = (c: Ctx, group?: Group) => items.filter((i) => (!group || i.group === group) && (i.on?.(c) ?? true))
/** What the server refused, with the name of the line instead of where it is kept. */
export function says(wrong: string) {
  const m = /(?:scene|view)(?:\.\w+)+/.exec(wrong)
  const i = m && items.find((i) => i.paths.some((p) => m[0].startsWith(p) || p.startsWith(m[0])))
  return i ? `${wrong.slice(0, m.index)}"${i.name}"${wrong.slice(m.index + m[0].length).replace(/^\[\d+\](\.\w+)*/, '')}` : wrong
}
export const find = (key?: string) => items.find((i) => i.key === key)

/** Typical colours of a place out there, as filmed and as they become. */
export function swatches(c: Ctx, e = c.e): [string, string][] {
  const css = (v: readonly number[]) => `rgb(${v.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)).join(' ')})`
  const own = c.foot.color.toArray().map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) as Vec3
  const g = gradeOf(e.scene)
  return ([[0.62, 0.74, 0.86], [0.85, 0.82, 0.76], [0.66, 0.58, 0.49], own, [0.42, 0.5, 0.29], [0.24, 0.25, 0.24]] as Vec3[]).map((v) => [css(v), css(graded(v, g))])
}
