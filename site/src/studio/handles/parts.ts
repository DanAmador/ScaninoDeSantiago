import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import type { Setup } from '../../world/setup'
import { spun, unspun } from '../../world/shift'
import type { Entry } from '../api'
import type { Part } from './history'
import { type Ctx, circle, metres, round, wind } from './look'
import { USUAL, each } from '../../world/film'
import type { Glass } from '../../world/track'
import { grown, held, shrunk } from './glass'
import { type Target, NEAR, away, lettered } from './targets'
import { type Me, type Name, type Sphere, type Track, NAMES, airOf, fogOf, looks, meOf, points, said, sphereOf, trackOf } from './simple'
import type { Tip } from './ready'
import { onScreen } from './look'
import { site } from '../frame'

// The five things one sets for a scan. What each says in words, whose it is, and how a change of it is written down.
// How they look in the scene and are taken hold of is in partKinds.ts, the panel in Five.tsx.

export { NAMES, type Name }
export const isPart = (k?: string): k is Name => NAMES.includes(k as Name)
export const ABOUT: Record<Name, { name: string; line: string }> = {
  sphere: { name: 'Sphere', line: 'What is shown, and what one explores.' },
  path: { name: 'Path', line: 'The way of the camera while scrolling.' },
  me: { name: 'Where I was', line: 'Where you stood while recording.' },
  water: { name: 'Water', line: 'Clear water over the blurred one.' },
  fog: { name: 'Fog', line: 'How soft the far side gets.' },
}

// ---- whose it is
export type State = 'yours' | 'auto' | 'unsure'
export const STATES: Record<State, string> = { yours: 'Yours', auto: 'Automatic', unsure: 'Not sure' }
/** Below this the computer only guessed (0 to 1, as simple.py says it). */
export const GUESS = 0.6
export type Sure = Partial<Record<Name, number>>
/** own: what was chosen here. base: the place without it. sure: how sure the computer was of each. Needs no scan on screen, so the board can ask for all of them. */
export function stateOf(name: Name, own?: Entry, base?: Entry, sure?: Sure): { state: State; why: string } {
  if (said(own?.scene, name)) return { state: 'yours', why: 'You set this.' }
  const looked = own?.scene?.checked?.includes(name)
  const auto = (why: string) => ({ state: 'auto' as const, why: looked ? 'Worked out, and you found it right.' : why })
  const doubt = (why: string) => (looked ? auto('') : { state: 'unsure' as const, why })
  if ((sure?.[name] ?? 1) < GUESS) return doubt('Only a guess.')
  if (name === 'water') return auto('From the pictures.')
  if (name === 'fog') return auto('Worked out.')
  if (name === 'me') {
    const m = meOf(base?.scene)
    return !m ? doubt('Nobody knows yet.') : m.from === 'guess' || m.sure < 0.5 ? doubt('Only a guess.') : auto(m.from === 'recording' ? 'From the recording.' : 'Seen in the pictures.')
  }
  return said(base?.scene, name) ? auto('Worked out from the scan.') : doubt('Only worked out from its size.')
}
export const doubts = (own?: Entry, base?: Entry, sure?: Sure) => NAMES.filter((n) => stateOf(n, own, base, sure).state === 'unsure')

// ---- what it is now
// The parts are kept as the scan was measured. Here they are always where it lies now, turned and as large as Dan made it (scene.shift).
type Shift = Setup['shift']
const lies = (t: Track, s: Shift): Track => {
  if (!s?.turn && !s?.size) return t
  const to = (p: Vec3) => spun(p, s.turn, s.size)
  return { ...t, in: to(t.in), out: to(t.out), ...(t.via && { via: t.via.map(to) }), ...(t.look && { look: Array.isArray(t.look[0]) ? (t.look as Vec3[]).map(to) : to(t.look as Vec3) }) }
}
const usual = (c: Ctx): Sphere => {
  const { outer, middle: [x, z] } = circle(c, { ...c.b, scene: { ...c.b.scene, shift: c.e.scene?.shift, clean: undefined, sphere: undefined } })
  const s = c.e.scene?.shift
  return { c: unspun([x, c.high(x, z), z], s).map((v) => round(v)) as Vec3, r: round(outer / (s?.size ?? 1), 1) }
}
/** e: what is in force, or c.b for what was worked out. */
export function sphere(c: Ctx, e = c.e): Sphere {
  const q = sphereOf(e.scene, usual(c))
  const s = c.e.scene?.shift
  return s?.turn || s?.size ? { c: spun(q.c, s.turn, s.size), r: q.r * (s.size ?? 1) } : q
}
/** The same object for the same settings, so that the curve is worked out once. */
const tracks = new WeakMap<Setup, { t: Track; shift: Shift }>()
let plain: { key: string; t: Track } | undefined
export function track(c: Ctx, e = c.e): Track {
  const s = e.scene
  const had = s && tracks.get(s)
  if (had && had.shift === c.e.scene?.shift) return had.t
  const own = trackOf(s, c.b.scene?.path?.in ? c.b.scene.path as Track : undefined, c.b.scene?.sphere?.c)
  if (own && s) { const { shift } = c.e.scene ?? {}; const t = lies(own, shift); tracks.set(s, { t, shift }); return t }
  // Nobody said anything: the way the walk makes by itself.
  const { track: q } = onScreen(false, () => site.stage!.rig.stopFor(e === c.e ? c.p : { ...c.p, view: e.view, scene: e.scene }))
  const at = [0, 0.5, 1].map((k) => q.at(k))
  const t: Track = { in: cm(at[0].eye), via: [cm(at[1].eye)], out: cm(at[2].eye), look: cm(at[1].look) }
  const key = JSON.stringify([c.id, t])
  if (plain?.key !== key) plain = { key, t }
  return plain.t
}
export function me(c: Ctx, e = c.e): Me | undefined {
  const m = meOf(e.scene)
  const s = c.e.scene?.shift
  return m && (s?.turn || s?.size) ? { ...m, at: spun(m.at, s.turn, s.size) } : m
}
export const fog = (e: Entry) => fogOf(e.scene) || airOf(e.scene)

// ---- in words
export const sureOf = (v: number) => (v >= 0.9 ? 'sure' : v >= 0.5 ? 'about here' : 'only a guess')
export function reads(name: Name, c: Ctx, e = c.e): string {
  if (name === 'sphere') { const { c: m, r } = sphere(c, e); const off = Math.hypot(m[0], m[2]); return `${metres(r)} from its middle${off > Math.max(0.5, r * 0.05) ? `, which lies ${metres(off)} ${wind(m[0], m[2])}` : ''}` }
  if (name === 'path') { const n = track(c, e).via?.length ?? 0; const m = targets(c, e).length; return `In, ${n ? `${n} dot${n > 1 ? 's' : ''} between` : 'straight'}, out${m > 1 ? `, looking at ${m} things` : ''}` }
  if (name === 'me') { const m = me(c, e); return m ? `${metres(Math.hypot(m.at[0], m.at[2]))} ${wind(m.at[0], m.at[2])} of the middle, ${sureOf(m.sure)}` : 'Not known yet' }
  const f = fog(e)
  return name === 'fog' ? (f ? `${Math.round(f * 100)}%${airOf(e.scene) ? ', only in the low view' : ''}` : 'None') : ''
}

// ---- how it is written down
function cm(p: Vec3 | THREE.Vector3): Vec3 { return (Array.isArray(p) ? p : p.toArray()).map((v) => round(Math.max(-5000, Math.min(5000, v)))) as Vec3 }
/** Where it lies now, as it is kept. */
const back = (c: Ctx, p: Vec3 | THREE.Vector3) => cm(unspun(Array.isArray(p) ? p : p.toArray(), c.e.scene?.shift))
/** How low and how high its middle may go: one radius from the worked-out one, or as far as it is already. */
export function heights(c: Ctx): [number, number] {
  const [{ c: [, mid], r }, { c: [, is] }] = [sphere(c, c.b), sphere(c)]
  return [Math.min(is, round(mid - r)), Math.max(is, round(mid + r))]
}
/** Its middle goes there, but never so far that the scan is out of it: a small pull towards the horizon can mean hundreds of metres. */
export function putSphere(c: Ctx, [x, y, z]: Vec3): Part {
  const [low, high] = heights(c)
  const [a, b] = [sphere(c, c.b), sphere(c)]
  const [dx, dz] = [x - a.c[0], z - a.c[2]]
  const k = Math.min(1, Math.max(1.5 * a.r, c.size, Math.hypot(b.c[0] - a.c[0], b.c[2] - a.c[2])) / Math.max(Math.hypot(dx, dz), 1e-6))
  return setSphere(c, { c: [a.c[0] + dx * k, Math.min(high, Math.max(low, y)), a.c[2] + dz * k] })
}
export const setSphere = (c: Ctx, to: Partial<Sphere>): Part => { const s = { ...sphere(c), ...to }; return { scene: { sphere: { c: back(c, s.c), r: round(Math.min(2000, Math.max(c.drone ? 3 : 0.5, s.r)) / (c.e.scene?.shift?.size ?? 1)) } } } }
/** An old camera path, which plays after the place was pressed, stays beside it. */
function setPath(c: Ctx, t: Track): Part {
  const { seconds, loop, keys } = c.own.scene?.path ?? {}
  const { look } = t
  const kept: Track = { ...t, in: back(c, t.in), out: back(c, t.out), via: t.via?.map((p) => back(c, p)), ...(look && { look: Array.isArray(look[0]) ? (look as Vec3[]).map((p) => back(c, p)) : back(c, look as Vec3) }) }
  return { scene: { path: { ...(keys && { seconds, loop, keys }), ...kept, via: kept.via ?? [] } } } as Part
}
/** A whole new path that looks at one spot (path/whole.ts). */
export const pathOf = (c: Ctx, pts: Vec3[], at: Vec3) => setPath(c, made(track(c), pts, pts.map(() => at)))
const same = (l: Vec3[]) => l.every((p) => p.every((v, i) => Math.abs(v - l[0][i]) < 0.02))
/** The path with these points and spots looked at. */
const made = (t: Track, pts: Vec3[], at: Vec3[]): Track => ({ ...t, in: cm(pts[0]), via: pts.slice(1, -1).map(cm), out: cm(pts[pts.length - 1]), look: same(at) ? cm(at[0]) : at.map(cm) })
const seen = (c: Ctx, t: Track) => looks(t, sphere(c).c)
export const pointsOf = (c: Ctx) => points(track(c))
export const lookAt = (c: Ctx, i: number): Vec3 => { const l = seen(c, track(c)); return l[Math.min(i, l.length - 1)] }
export const movePoint = (c: Ctx, i: number, p: THREE.Vector3) => { const t = track(c); return setPath(c, made(t, points(t).map((q, k) => (k === i ? cm(p) : q)), seen(c, t))) }

// ---- what it looks at: A, B, C... Nothing of this is saved, a target is nothing but equal spots in path.look.
export const targets = (c: Ctx, e = c.e): Target[] => { const t = track(c, e); return lettered(c.id, looks(t, sphere(c, e).c), e === c.e) }
/** That of this dot. */
export const targetOf = (c: Ctx, i: number, l = targets(c)) => l.find((q) => q.dots.includes(i)) ?? l[0]
const looking = (c: Ctx, dots: number[], p: Vec3) => { const t = track(c); return setPath(c, made(t, points(t), seen(c, t).map((q, k) => (dots.includes(k) ? cm(p) : q)))) }
/** May these dots look there? Not where one of them would stand in it. */
export const allowed = (c: Ctx, dots: number[], p: Vec3) => { const l = pointsOf(c); return dots.every((i) => l[i] && away(l[i], cm(p)) > NEAR) }
/** Moves a target, for exactly those dots that look at it. */
export const moveTarget = (c: Ctx, dots: number[], p: THREE.Vector3) => (allowed(c, dots, p.toArray()) ? looking(c, dots, p.toArray()) : undefined)
/** This dot looks there from now on: at one that is there already, or at a new one. */
export const assign = (c: Ctx, i: number, p: Vec3) => (allowed(c, [i], p) ? looking(c, [i], p) : undefined)
/** All dots look at this one. */
export const lookAll = (c: Ctx, t: Target) => { const all = pointsOf(c).map((_, i) => i); return allowed(c, all, t.at) ? looking(c, all, t.at) : undefined }
/** Without this one: its dots look at the nearest of the others that they may look at. */
export function dropTarget(c: Ctx, t: Target): Part | undefined {
  const left = targets(c).filter((q) => q.key !== t.key).sort((a, b) => away(a.at, t.at) - away(b.at, t.at))
  const to = left.find((q) => allowed(c, t.dots, q.at))
  return to && looking(c, t.dots, to.at)
}

/** What is on screen becomes this dot. It goes on looking at what it looked at, or at another target, if that is where one looks; else there is a new one. */
export function pointFrom(c: Ctx, i: number, eye: THREE.Vector3, look: THREE.Vector3): Part {
  const was_ = track(c)
  // A dot with a lens of its own gets the one that the picture was seen with.
  const t = was_.lens === undefined ? was_ : lensed(was_, i, { lens: Math.round(held()) })
  const l = seen(c, t)
  const to = look.clone().sub(eye)
  const off = (p: Vec3) => (away(p, cm(eye)) > NEAR ? new THREE.Vector3(...p).sub(eye).angleTo(to) : 9)
  const best = [l[i], ...targets(c).map((q) => q.at).sort((a, b) => off(a) - off(b))].find((p) => off(p) < 0.06)
  return setPath(c, made(t, points(t).map((q, k) => (k === i ? cm(eye) : q)), l.map((q, k) => (k === i ? best ?? cm(look) : q))))
}
/** The lens or the blur of one dot. The same for all is written as one number, and what is as usual not at all. */
function lensed(t: Track, i: number, to: Partial<Glass>): Track {
  const l = (each(t, points(t).length) ?? points(t).map((): Glass => ({ lens: USUAL, blur: 0 }))).map((q, k) => (k === i ? { ...q, ...to } : q))
  const as = (v: number[], usual: number) => (v.some((q) => q !== v[0]) ? v : v[0] === usual ? undefined : v[0])
  const { lens: _, blur: _b, fog: _f, ...rest } = t
  // The fog belongs to the low view: with the usual lens there is none.
  const [lens, blur, fog] = [as(l.map((q) => q.lens), USUAL), as(l.map((q) => q.blur), 0), as(l.map((q) => (q.lens === USUAL ? 0 : q.fog ?? 0)), 0)]
  return { ...rest, ...(lens !== undefined && { lens }), ...(blur !== undefined && { blur }), ...(fog !== undefined && { fog }) }
}
export const setGlass = (c: Ctx, i: number, to: Partial<Glass>): Part => setPath(c, lensed(track(c), i, to))
/** Dots between In and Out. pipeline/progress.py says the same. */
export const MOST = 8
/** A new dot after the i-th. It looks at what the nearer of its neighbours looks at, or there would be one target more that nobody asked for. */
export function addPoint(c: Ctx, i: number, p: THREE.Vector3): Part {
  const t = track(c)
  const [a, l] = [points(t), seen(c, t)]
  const at = cm(p)
  const [near, far] = away(at, a[i]) <= away(at, a[i + 1]) ? [l[i], l[i + 1]] : [l[i + 1], l[i]]
  const between = away(at, near) > NEAR ? near : far
  return setPath(c, made(grown(t, i), [...a.slice(0, i + 1), at, ...a.slice(i + 1)], [...l.slice(0, i + 1), between, ...l.slice(i + 1)]))
}
export const dropPoint = (c: Ctx, i: number) => { const t = track(c); return setPath(c, made(shrunk(t, i), points(t).filter((_, k) => k !== i), seen(c, t).filter((_, k) => k !== i))) }
export function setMe(c: Ctx, at?: THREE.Vector3, sure = me(c)?.sure ?? 1): Part {
  const m = me(c)
  if (!at && !m) return {}
  return { scene: { me: { at: back(c, at ?? m!.at), sure, from: sure < 0.5 ? 'guess' : 'seen' } } }
}
/** From the slider. An old value of one's own gives way to it. */
export const setFog = (v: number): Part => ({ scene: { fog: round(v) } })

/** Back to what was worked out. What was saved in the old words goes too, or it would come back. */
export const reset = (name: Name): Part => ({
  scene: name === 'sphere' ? { sphere: null, clean: { reach: null, middle: null } }
    : name === 'path' ? { path: null, move: null, walk: null }
    : name === 'me' ? { me: null, dan: null }
    : name === 'fog' ? { fog: null, look: { haze: null } }
    : { water: null },
})
/** Which suggestion of the night belongs here, said as one of these parts. */
const FROM: Record<Name, string> = { sphere: 'circle', path: 'arrive', me: 'dan', water: 'waters', fog: 'fog' }
export function offer(name: Name, c: Ctx, tips: Tip[]): { part: Part; from: string } | undefined {
  const tip = tips.find((t) => t.key === FROM[name] && t.part)
  const s = tip?.part?.scene as Setup | undefined
  if (!tip || !s) return
  const from = tip.from
  if (name === 'sphere') { return { part: setSphere(c, sphere(c, { ...c.b, scene: s })), from } }
  if (name === 'path') { const t = trackOf(s, c.b.scene?.path?.in ? c.b.scene.path as Track : undefined, c.b.scene?.sphere?.c); return t && { part: setPath(c, lies(t, c.e.scene?.shift)), from } }
  if (name === 'me') return s.dan && { part: setMe(c, new THREE.Vector3(...s.dan.at), tip.sure === 'guess' ? 0.3 : 0.7), from }
  if (name === 'fog') return s.look?.haze === undefined ? undefined : { part: setFog(s.look.haze), from }
  return { part: { scene: { water: s.water } } as Part, from }
}
