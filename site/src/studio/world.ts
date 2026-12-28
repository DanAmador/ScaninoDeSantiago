import * as THREE from 'three'
import { create } from 'zustand'
import { PHONE } from '../config'
import { type Building, type Place, type PlaceNode, type SplatInfo, type World, house, meet } from '../journey'
import { get, set } from '../store'
import { type Stage, api, onView } from '../world/Scene'
import { houses } from '../world/inside'
import { U } from '../world/shared'
import { moor } from '../world/shift'
import { footing } from '../world/splats'
import { ballOf } from '../world/setup'
import { waters } from '../world/water/waters'
import { API, type Answer, type Change, type Entry, type Ground, type Row, type Scenes, type Stored, type Tell } from './api'
import * as camera from './camera'
import { carry } from './carry'
import * as clean from './clean/live'
import { favourites, order, refresh, useDesk } from './desk'
import { ground, here, lay, live, site } from './frame'
import { choose, is } from './handles/store'
import type { Ask } from './order'
import { cut, yields } from './handles/simple'
import * as photos from './photos'
import { type Bag, changes, equal, own, put, rejoin } from './settings'
import { first as overview, now, running, tell, useStudio } from './state'
import * as versions from './versions'
import * as views from './views'

/** In the address: the file that is on the site now. Other names are versions. */
export const ONLINE = 'on-the-site'
const DRAFTS = 'camino-studio-drafts'
const RAW = new THREE.Color('#2a2d3f')

/** What is going on besides loading, in words, and the places whose saved view should be looked at again. */
export const useWork = create<{ line: string; trouble: string; moved: string[] }>(() => ({ line: '', trouble: '', moved: [] }))
const say = (line: string, trouble = '') => useWork.setState({ line, trouble })

let world: World
/** Every place as the laptop gave it. The nodes of the world take their numbers from here when a version is chosen. */
const given = new Map<string, Place>()
/** What stands in the world now: a version, ONLINE, or '' for nothing yet. */
const shown = new Map<string, string>()
/** Where a link leads, until the world is there. */
let first: { id: string; way?: string } | undefined

const fetched = async <T,>(what: string): Promise<T> => {
  const r = await fetch(API + what, { cache: 'no-store' })
  if (!r.ok) throw new Error(`${what}: ${r.status}`)
  return r.json()
}
const assets = (id: string) => given.get(id)?.assets ?? []
/** A version, cut to the square that visitors see. That is the file the site would get, so its size and look are honest. */
const assetOf = (id: string, way: string) => {
  const a = assets(id).find((a) => a.way === way)
  if (!a) return
  const url = new URL(`${API}cut?id=${id}&way=${way}&at=${a.at}`, location.href).href
  return { ...a, url: inHand.get(url)?.url ?? url }
}
/** On phones: the files of the present and the next one of the review, by their address. Browsers there do not reliably keep files this large. */
const inHand = new Map<string, { id: string; url: string }>()
const online = (p?: Place) => p?.studio?.published?.assets.find((a) => a.type === 'splat')

// ---- settings
const pick = ({ view, scene }: Entry): Entry => ({ ...(view && { view }), ...(scene && { scene }) })

/** The place without anything saved, for "Reset". */
export const base = (id: string): Entry => pick(given.get(id)?.studio?.base ?? given.get(id) ?? {})
/** What it is drawn with now, or would be: the place itself with what was saved, or changed since, on top. */
export function entry(id: string): Entry {
  const [b, own] = [base(id), peeked?.id === id ? peeked.entry : now().drafts[id] ?? now().saved[id]]
  const e = put({ ...b, scene: yields(b.scene, own?.scene) }, own) as Entry
  return e.scene ? { ...e, scene: cut(e.scene, own?.scene, now().id === id ? now().only : undefined) } : e
}
/** Shows a place for a moment as if this were chosen, without changing anything. Nothing: back to what is. */
export function peek(id: string, as?: Entry) {
  if (!as && !peeked) return
  const was = peeked?.id
  peeked = as && { id, entry: as }
  // Also the one that was looked at before, if the place has changed meanwhile.
  for (const i of new Set([was, id])) {
    const p = i && world.byId.get(i)
    if (p && editable(p.id)) dress(p)
  }
}
let peeked: { id: string; entry: Entry } | undefined
/** What was chosen here, saved or not. */
export const chosen = (id: string): Entry => now().drafts[id] ?? now().saved[id] ?? {}
/** Takes a whole set of choices back, for undo. */
export const restore = (id: string, was: Entry) => redraft(id, was)
/** Phone scans can always be changed; of a drone splat only the versions, because the site's own is what visitors see. */
export const editable = (id: string) => !given.get(id)?.studio?.state || shown.get(id) !== ONLINE

function dress(p: PlaceNode) {
  const e = entry(p.id)
  const shift = p.scene?.shift
  const laid = (s?: typeof p.scene) => JSON.stringify([s?.clean?.reach, s?.clean?.middle, s?.clean?.soft, ballOf(s), s?.shift, s?.water])
  // All that says where the walk comes down, from how far it looks and where Dan stands meanwhile.
  const walked = () => JSON.stringify([p.s, p.x, p.z, p.view, p.scene?.walk, p.scene?.path, p.scene?.sphere, p.scene?.shift, p.scene?.clean?.reach, p.scene?.clean?.middle, p.scene?.limits?.yaw, p.scene?.dan])
  const reach = p.scene?.clean?.reach
  const was = laid(p.scene)
  const before = walked()
  p.view = e.view
  p.scene = e.scene
  p.name = e.scene?.about?.name ?? given.get(p.id)?.name ?? p.name
  const { stage } = site
  berth(p)
  if (!stage) return
  if (walked() !== before) stage.rig.replan()
  const next = p.scene?.shift
  if (next?.turn !== shift?.turn || next?.size !== shift?.size || reach !== p.scene?.clean?.reach) stage.splats.reseat(p.id)
  // The scan moves over the land, and whoever looks at it stays where he is.
  const d = new THREE.Vector3((shift?.east ?? 0) - (next?.east ?? 0), (shift?.up ?? 0) - (next?.up ?? 0), (shift?.south ?? 0) - (next?.south ?? 0))
  if (d.lengthSq() && now().id === p.id) camera.nudge(d)
  stage.splats.foot(p).entry = footing(p, p.splat && world.info[p.splat.url]).entry
  if (was === laid(p.scene)) return
  // The ground is laid again once the slider has been let go.
  clearTimeout(resting)
  resting = window.setTimeout(() => stage.splats.relay(p.id), 250)
}
let resting = 0
/** Where it stands on the map and on the walk, from where it was measured and what was changed by hand. */
function berth(p: PlaceNode) {
  const T = world.terrain
  moor(p, (p.position[0] - T.origin[0]) * T.mPerLon, -(p.position[1] - T.origin[1]) * T.mPerLat, world.route, world.route.stages.findIndex((s) => s.id === p.stage))
}
/** Is what lies outside of the sphere cut away in the picture now? */
export const cuts = (id: string) => !!ballOf(editable(id) ? entry(id).scene : world.byId.get(id)?.scene)
/** What is online stays as it was published, but for that switch. */
const asked = (id: string, s: Entry['scene']) => cut(s, s?.clean?.ball ? s : undefined, now().id === id ? now().only : undefined)
/** Puts the settings of a place on it once more: the switch "Only inside the sphere" says something else for the open one. */
function again(id?: string) {
  const p = id ? world?.byId.get(id) : undefined
  if (!p?.splat) return
  if (editable(p.id)) return dress(p)
  p.scene = asked(p.id, given.get(p.id)?.studio?.published?.scene)
  if (site.stage) site.stage.splats.relay(p.id)
}
useStudio.subscribe((a, b) => {
  if (a.only === b.only && a.id === b.id) return
  if (a.id !== b.id && b.only !== undefined) again(b.id)
  if (a.only !== b.only || a.only !== undefined) again(a.id)
})
function redraft(id: string, next: Entry | undefined, saved = now().saved[id] ?? {}) {
  // Whatever is changed now is what one wants to see.
  if (peeked?.id === id) peeked = undefined
  tell((q) => {
    const drafts = { ...q.drafts }
    if (!next || equal(next, saved)) delete drafts[id]
    else drafts[id] = next
    return { drafts, saved: { ...q.saved, [id]: saved } }
  })
  const p = world.byId.get(id)
  if (p && editable(id)) dress(p)
}
/** Changes how a place is shown, at once and only here. null takes a value away. */
export function draft(id: string, change: Omit<Change, 'id'>) {
  const next = put(now().drafts[id] ?? now().saved[id], change) as Entry
  const mine = own(next, base(id))
  // The worked-out sphere, taken as it is, says something: from then on it cuts.
  const sphere = next.scene?.sphere
  redraft(id, (sphere ? put(mine, { scene: { sphere } }) : mine) as Entry)
}
/** Back to what is saved. */
export const undo = (id: string) => redraft(id, undefined)
/** Something was saved, perhaps on another device. What was changed here since `from` stays changed. */
function settled(id: string, saved: Entry, from = now().saved[id] ?? {}) {
  const mine = now().drafts[id]
  if (!mine && equal(saved, now().saved[id])) return
  const next = mine && (rejoin(saved, from, mine) as Entry)
  redraft(id, next, saved)
  // Another device's shapes stand before one's own now, so the number of the chosen one may be another's.
  if (next && !equal(next.scene?.clean?.shapes, mine.scene?.clean?.shapes)) choose()
}
/** Kept for this window, so that a reload loses nothing. */
function remember() {
  const { drafts, saved } = now()
  try {
    sessionStorage.setItem(DRAFTS, JSON.stringify(Object.fromEntries(Object.entries(drafts).map(([id, d]) => [id, changes(d, saved[id])]))))
    sessionStorage.setItem(DRAFTS + '-from', JSON.stringify(Object.fromEntries(Object.keys(drafts).map((id) => [id, middle(id)]))))
  } catch {
    // Without it, only a reload loses them.
  }
}
/** What all points of a place count from here. */
const middle = (id: string) => given.get(id)?.transform?.offset
/** What the laptop has, counted from where the scan stands on this page: it may have been trained again since. */
const fitted = (id: string, s: Stored = {}) => pick(carry(s, s.seat?.offset, middle(id)))
/** Which state of a place the last answer was. */
const revs = new Map<string, number>()
const stored = async () => {
  const { places } = await fetched<Scenes>('scenes')
  return (id: string) => {
    revs.set(id, places[id]?.rev ?? 0)
    return fitted(id, places[id])
  }
}
/** Writes the changes down on the laptop. '' when it is done, else what to say. */
export async function save(id: string): Promise<string> {
  for (let go = 0; ; go++) {
    if (!now().drafts[id]) return ''
    // What another device has saved since comes first; one's own goes on top.
    const there = await stored().then((of) => of(id), () => undefined)
    const from = now().saved[id] ?? {}
    if (there && !equal(there, from)) {
      const [a, b, c] = [there, from, now().drafts[id] ?? from].map((e) => e.scene?.path?.keys)
      settled(id, there)
      if (!equal(a, b) && !equal(b, c) && !equal(a, c)) return 'Not saved yet: the camera path was changed on another device too. Save once more to keep yours.'
    }
    const sent = now().drafts[id]
    if (!sent) return ''
    const body = changes(sent, now().saved[id])
    let r: Response
    try {
      r = await fetch(API + 'scenes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body, offset: middle(id), ...(there && { rev: revs.get(id) }) }) })
    } catch {
      return 'Not saved. Is the laptop still on?'
    }
    // Somebody else saved in this very moment: once more, on top of theirs.
    if (r.status === 409 && go < 8) {
      await wait(50 + Math.random() * 200)
      continue
    }
    const got = (await r.json().catch(() => ({}))) as Stored & { error?: string }
    if (!r.ok) return got.error ? `Not saved: ${got.error}` : 'Not saved. The laptop had a problem.'
    settled(id, fitted(id, got), sent)
    if (!got.seat?.look) useWork.setState((q) => ({ moved: q.moved.filter((m) => m !== id) }))
    return ''
  }
}

/** What was answered about the buildings, and which state that was. */
export const useAnswers = create<{ all: Record<string, Answer>; n: number }>(() => ({ all: {}, n: 0 }))
export const answers = async () => {
  const all = (await fetched<Scenes>('scenes')).buildings ?? {}
  useAnswers.setState({ all })
  return all
}
/** Saves an answer about a building at once: it is never a draft. The rooms on this page move to where it belongs now. '' when it is done. */
export async function answer(body: Tell): Promise<string> {
  let r: Response
  try {
    const rev = (await answers())[body.id]?.rev ?? 0
    r = await fetch(API + 'building', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, rev }) })
  } catch {
    return 'Not saved. Is the laptop still on?'
  }
  const got = (await r.json().catch(() => ({}))) as { error?: string; answers: Record<string, Answer>; buildings: Building[]; inside: Record<string, string>; base: Record<string, Entry>; places: Scenes['places'] }
  if (!r.ok) return got.error ? `Not saved: ${got.error}` : 'Not saved. The laptop had a problem.'
  for (const [id, e] of Object.entries(got.base)) {
    const g = given.get(id)
    if (g?.studio) given.set(id, { ...g, studio: { ...g.studio, base: e } })
  }
  for (const p of world.places) p.inside = got.inside[p.id]
  const T = world.terrain
  world.buildings = house(got.buildings, world.places, world.route, world.route.stages, (lon, lat) => [(lon - T.origin[0]) * T.mPerLon, -(lat - T.origin[1]) * T.mPerLat])
  // Rooms in another order: so they are in their visit.
  world.visits = meet(world.journey.paths.find((q) => q.type === 'guided') ?? world.journey.paths[0], world.hubs, world.stops, world.route.stages)
  for (const [id, s] of Object.entries(got.places)) {
    revs.set(id, s.rev ?? 0)
    settled(id, fitted(id, s))
  }
  for (const id of Object.keys(got.inside)) if (editable(id)) dress(world.byId.get(id)!)
  site.stage?.rig.replan()
  useAnswers.setState((q) => ({ all: got.answers, n: q.n + 1 }))
  return ''
}

/** Takes back what was saved: on the laptop it is again as in `was`, and what was changed then is here once more, not saved. What was
 *  changed since stays. '' when it is done. */
export async function unsave(id: string, was: Entry, is: Entry): Promise<string> {
  const mine = chosen(id)
  redraft(id, rejoin(now().saved[id] ?? {}, is, was) as Entry)
  const put_ = chosen(id)
  const wrong = await save(id)
  // Somebody may have pulled at something in this moment.
  redraft(id, rejoin(mine, put_, chosen(id)) as Entry)
  return wrong
}

// ---- versions
/** Places that stand where all their versions stand, on the same ground, so that these can be compared. */
const even = new Set<string>()
/** What splat-info.json says about the ones online. */
const told = new Map<string, SplatInfo>()
/** Gives a place its splat: a version, the one on the site (ONLINE), or none (''). open: ready to be compared, so the one on
 *  the site stands on the ground of the versions too, and not on its own as visitors see it. */
function seat(id: string, way: string, open = false) {
  const p = world.byId.get(id)!
  const g = given.get(id)!
  const trained = !!g.studio?.state
  const now_ = trained && way === ONLINE ? online(g) : undefined
  if (now_) {
    if (!told.has(id) && world.info[now_.url]) told.set(id, world.info[now_.url])
    const info = told.get(id)
    if (info) world.info[now_.url] = open ? { ...grounds.get(id)!, points: info.points, bytes: info.bytes } : info
  }
  const from = now_ && !open ? g.studio!.published! : g
  if (trained && way && from === g) even.add(id)
  else even.delete(id)
  const was = new THREE.Vector3(p.x, 0, p.z).add(new THREE.Vector3(...(p.transform?.offset ?? [0, 0, 0])))
  const old = new THREE.Vector3(...(p.transform?.offset ?? [0, 0, 0]))
  p.position = from.position
  p.transform = from.transform
  p.fitted = from.fitted
  p.assets = g.assets
  p.studio = g.studio
  p.splat = undefined
  if (way === ONLINE) p.splat = trained ? online(g) : g.assets.find((a) => a.type === 'splat')
  else if (way) p.splat = { ...assetOf(id, way)!, source: 'run' }
  shown.set(id, way)
  if (editable(id) || from === g) dress(p)
  else {
    p.view = from.view
    p.scene = asked(p.id, from.scene)
    berth(p)
  }
  if (!trained && p.splat && clean.needsOriginal(p, g.studio?.cleaned)) p.splat = { ...p.splat, source: 'run' }
  site.stage?.rig.replan()
  // Two versions may stand some metres apart. The camera moves along, so that the picture stays.
  const to = new THREE.Vector3(...(p.transform?.offset ?? [0, 0, 0]))
  if (now().screen === 'place' && now().id === id && site.stage) {
    camera.nudge(to.clone().sub(old))
    const d = new THREE.Vector3(p.x, 0, p.z).add(to).sub(was)
    for (const q of [site.stage.rig.pose, site.stage.rig.goal]) {
      q.x += d.x
      q.z += d.z
    }
  }
}
/** The ground of a place: that of its recommended version, for all of them. So land, edge, height and cut stay the same
 *  when another version comes. */
const grounds = new Map<string, SplatInfo>()
/** Measures it, if that has not been done yet. Without it the land could not join the scan. */
async function measure(id: string, way: string) {
  const a = way === ONLINE ? undefined : assetOf(id, way)
  if (!a && way !== ONLINE) throw new Error(`no version ${way} of ${id}`)
  let g = grounds.get(id)
  if (!g) {
    const ask = (w: string) => fetched<Ground>(`ground?id=${id}&way=${w}`)
    const best = footed(now().rows.find((r) => r.id === id)) ?? given.get(id)!.studio!.way!
    const got = await ask(best).catch((e) => (a && way !== best ? ask(way) : Promise.reject(e)))
    g = { ...got, patch: got.patch && { ...got.patch, url: new URL(API + got.patch.url, location.href).href } }
    grounds.set(id, g)
  }
  const cut = facts(id, way)?.cut
  if (a) world.info[a.url] = { ...g, points: cut?.points ?? g.points, bytes: cut?.bytes ?? g.bytes }
}
const facts = (id: string, way: string) => now().rows.find((r) => r.id === id)?.ways.find((w) => w.way === way)
/** What versions.ts has to fetch. */
export function source(id: string, way: string): versions.Source {
  // One that was finished after the page was opened is not in the journey yet, only in the list.
  const file = (what: string) => new URL(`${API}${what}?id=${id}&way=${way}&at=${facts(id, way)?.at ?? ''}`, location.href).href
  const raw = now().raw && way !== ONLINE
  const w = facts(id, way)
  if (way === ONLINE) return { id, way, raw, points: told.get(id)?.points ?? 6e5, own: apart(id) }
  return { id, way, raw, url: file(raw ? 'splat' : 'cut'), points: (raw ? w?.cut?.all : w?.cut?.points) ?? (w?.megabytes ?? 18) * 54000 }
}
/** The one online may have been lined up anew since, with other axes. Then it is laid in by its place on the map; else the
 *  axes are the same, and walls lie on top of each other best without that detour. */
function apart(id: string): versions.Source['own'] {
  const was = given.get(id)!.studio?.published
  const p = world.byId.get(id)!
  if (!was?.transform || !p.transform) return
  const turn = (t: typeof was.transform) => new THREE.Quaternion(...(t.rotation ?? [0, 0, 0, 1])).normalize()
  const rotation = turn(was.transform)
  if (rotation.angleTo(turn(p.transform)) < 0.004 && (was.transform.scale ?? 1) === (p.transform.scale ?? 1)) return
  const T = world.terrain
  const offset = new THREE.Vector3(...(was.transform.offset ?? [0, 0, 0]))
  offset.x += (was.position[0] - T.origin[0]) * T.mPerLon - p.x
  offset.z += -(was.position[1] - T.origin[1]) * T.mPerLat - p.z
  return { rotation, scale: was.transform.scale ?? 1, offset }
}
/** Asks for the places again, when a splat was finished after the page was opened. */
async function reread() {
  const j = await fetched<{ places: Place[] }>('camino/data/journey.json')
  for (const p of j.places) {
    const was = middle(p.id)
    given.set(p.id, p)
    // Trained anew, its middle is elsewhere: what was saved or changed here moves along.
    const at = (e?: Entry) => e && carry(e, was, p.transform?.offset)
    const { saved, drafts } = now()
    if (at(saved[p.id]) !== saved[p.id] || at(drafts[p.id]) !== drafts[p.id])
      tell({ saved: { ...saved, ...(saved[p.id] && { [p.id]: at(saved[p.id])! }) }, drafts: { ...drafts, ...(drafts[p.id] && { [p.id]: at(drafts[p.id])! }) } })
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let turn = 0
async function bring(id: string, way: string) {
  const mine = ++turn
  say('')
  const over = () => mine !== turn || now().id !== id
  try {
    const row = now().rows.find((r) => r.id === id)
    const at = row?.ways.find((w) => w.way === way)?.at
    if (at !== undefined && assetOf(id, way)?.at !== at) await reread()
    const trained = !!given.get(id)?.studio?.state
    // The one on screen stays until the other is there.
    gather(id)
    if (even.has(id) && versions.holds(id)) return versions.to(way)
    if (trained && !grounds.has(id)) say('Measuring its ground')
    if (trained) await measure(id, way)
    if (over()) return
    say('')
    const { stage } = site
    if (PHONE && way !== ONLINE && stage?.splats.live.size) {
      // Two trained splats are too much for a phone: the old one is cleared away first, which takes Spark five seconds.
      for (const l of [...stage.splats.live.values()]) {
        if (l.place.id === id) seat(id, '')
        stage.splats.renew(l.place.id)
      }
      say('Making room')
      await wait(5500)
      if (over()) return
      say('')
    }
    seat(id, way, true)
    set((s) => ({ failed: { ...s.failed, [id]: false } }))
    site.stage?.splats.renew(id)
  } catch (e) {
    console.warn('no splat for', id, way, e)
    if (over()) return
    say('', 'This version could not be prepared.')
    set((s) => ({ failed: { ...s.failed, [id]: true } }))
  }
}
/** Shows another version of the open place, from where you stand. None: the one on the site now. The same again: tries once more. */
export async function show(way?: string) {
  const { id } = now()
  if (!id) return
  versions.blink(false)
  // Beside one that stands here, the new one is named when it is seen.
  if (!(even.has(id) && versions.holds(id))) named(way ?? ONLINE)
  await bring(id, way ?? ONLINE)
}
/** This version is the one on screen from now on. */
function named(way: string) {
  const { id, blind } = now()
  if (!id) return
  shown.set(id, way)
  tell({ way: way === ONLINE ? undefined : way })
  if (!blind) address(now().way)
}
versions.wire({ source: (way) => source(now().id!, way), changed: named })
/** Fetches a version before it is asked for. False: no room, or another one is still on its way. */
export const early = (way: string) => !!now().id && versions.ahead(way)
/** What was on screen before two were judged. */
let stood: string | undefined
/** Two versions without their names: both are fetched, and the one that is not on screen yet is shown first. */
export function blind(ask: Ask, from = now().blind ? stood : now().way ?? ONLINE) {
  stood = from
  const first = ask.a === (now().way ?? ONLINE) ? ask.b : ask.a
  tell({ blind: ask, bare: false, pointing: false, mark: undefined })
  if (now().camera === 'photo') photos.leave()
  void look(first).then(() => pair())
}
/** Puts the two side by side. True once both can be seen. */
export function pair(): boolean {
  const { id, blind } = now()
  if (!id || !blind || !versions.holds(id)) return false
  const { a, b } = versions.useVersions.getState()
  if (a !== blind.a || b !== blind.b) versions.pair(blind.a, blind.b)
  return versions.both()
}
const look = (w: string) => show(w === ONLINE ? undefined : w)
/** done: there is a favourite. Else it was stopped. */
export function sighted(done: boolean) {
  if (!now().blind) return
  tell({ blind: undefined, part: 'versions', partOf: now().id, up: true, seek: true, mark: useDesk.getState().marks[now().id!] })
  if (now().id) address(now().way)
  // What was looked at last says nothing: the best comes on screen, or the one that was there before.
  const row = now().rows.find((r) => r.id === now().id)
  const to = (done ? row && order(row).tiers[0]?.[0] : undefined) ?? stood
  // Also when it is still on screen: the other one may be on its way.
  if (to && (to !== (now().way ?? ONLINE) || versions.holds(now().id!))) void look(to)
}
export const showWay = (w: string) => { tell({ judging: true }); void look(w) }

/** The version whose ground all others stand on: Claude's pick, or else the recommended one. */
const footed = (row?: Row) => (row?.pick && row.ways.some((w) => w.way === row.pick!.way) ? row.pick.way : row?.way)
/** The version a place opens with: the one that was kept, else the favourite, else as above. */
const opening = (row?: Row) => (!row?.ways.length ? undefined : row?.verdict === 'keep' && !row.stale && row.ways.some((w) => w.way === row.judged?.way) ? row.judged!.way : favourites(row)[0] ?? footed(row))
/** What stands there already becomes the first of the versions that can be compared. */
function gather(id: string) {
  const l = site.stage?.splats.live.get(id)
  if (even.has(id) && l?.ready && l.mesh && !versions.holds(id)) versions.join(id, l, source(id, shown.get(id)!))
}
/** Opens a place. Without a version, the one most worth seeing. again: the page itself was opened with it. */
export async function open(id: string, way?: string, again = false) {
  const p = world.byId.get(id)
  const row = now().rows.find((r) => r.id === id)
  way ??= opening(row)
  // Finished since the page was opened, and not in its world at all.
  if (!p) return location.assign(`?id=${encodeURIComponent(id)}${way ? `&way=${way}` : ''}`)
  const before = now()
  if (before.id && before.id !== id) back(before.id)
  photos.clear()
  tell({ screen: 'place', ...(before.screen !== 'place' && { from: before.screen }), id, way, blind: undefined, camera: 'visitor', raw: false, shot: -1, pointing: false, mark: useDesk.getState().marks[id] })
  address(way)
  const to = way ?? ONLINE
  const old = shown.get(id)
  // One that is here already stays.
  const ready = old === to && p.splat && !get().failed[id] && (even.has(id) || !given.get(id)?.studio?.state)
  const { stage } = site
  if (!stage) return void (first = { id, way })
  // Only a reload finds the view one had. Whoever opens it sees the whole path first.
  const known = again ? views.last(id) : undefined
  enter(p, true)
  if (known) views.restore(p, known)
  else overview.open?.(id)
  if (given.get(id)?.studio?.state || now().rows.some((r) => r.id === id && !r.phone)) void photos.hang(id)
  // Another device may have saved something meanwhile.
  stored().then((of) => settled(id, of(id)), () => {})
  if (!ready) await bring(id, to)
}
/** The next one of the review (review/queue.ts). */
let then: { id: string; stop: AbortController; asked?: boolean } | undefined
/** This one is looked at next: it is fetched while the present one is on screen. */
export function soon(id?: string) {
  if (then?.id === id) return
  then?.stop.abort()
  then = id ? { id, stop: new AbortController() } : undefined
  for (const [k, f] of inHand)
    if (f.id !== id && f.id !== now().id) {
      URL.revokeObjectURL(f.url)
      delete world.info[f.url]
      inHand.delete(k)
    }
}
/** Asked every frame. The present one comes first: nothing is fetched until all of it is here and one has begun to look at it. */
function fetching(): string | undefined {
  const { id } = now()
  if (!then || then.id === id || !get().ready || live()?.ready !== true || whose !== id) return
  const { held, coming } = versions.useVersions.getState()
  if (!then.asked && (coming || Object.values(held).some((h) => h.state === 'loading') || performance.now() - came < 1200)) return
  if (!then.asked) {
    then.asked = true
    void ready_(then).catch(() => {})
  }
  // A phone has no room for two: there only its file is fetched.
  return PHONE || !world.byId.get(then.id)?.splat ? undefined : then.id
}
/** Since when the present one stands, and which one that is. Nothing yet: 0. */
let came = 0
let whose = ''
export const arrived = () => (whose === now().id ? came : 0)
async function ready_({ id, stop }: NonNullable<typeof then>) {
  const row = now().rows.find((r) => r.id === id)
  const way = opening(row)
  // The phone scans stream, and their first piece is small.
  if (!way || way === ONLINE || !given.get(id)?.studio?.state) return
  // Finished since the page was opened: open() asks for the places again then.
  if (assetOf(id, way)?.at !== row!.ways.find((w) => w.way === way)?.at) return
  await measure(id, way)
  if (stop.signal.aborted || now().id === id) return
  if (!PHONE) {
    if (shown.get(id) !== way && !site.stage?.splats.live.has(id)) seat(id, way, true)
    return
  }
  const { url } = assetOf(id, way)!
  if (inHand.has(url) || url.startsWith('blob:')) return
  const r = await fetch(url, { signal: stop.signal, priority: 'low' } as RequestInit)
  const file = r.ok && (await r.blob())
  if (!file || stop.signal.aborted) return
  const at = URL.createObjectURL(file)
  world.info[at] = world.info[url]
  inHand.set(url, { id, url: at })
}
/** On phones a place that is left gets the light file of the site again. */
function back(id: string) {
  turn++
  say('')
  versions.leave()
  if (!PHONE || !shown.get(id) || shown.get(id) === ONLINE) return
  seat(id, online(given.get(id)) ? ONLINE : '')
  site.stage?.splats.renew(id)
}

/** The version stands in the address, so that a reload or a shared link shows the same. The place itself is the site's own #id. */
function address(way?: string, on = true) {
  const u = new URL(location.href)
  u.searchParams.delete('id')
  if (on) u.searchParams.set('way', way ?? ONLINE)
  else u.searchParams.delete('way')
  history.replaceState(history.state, '', u)
}

// ---- the camera of the site
/** Close to a scan the way a visitor comes who presses it on the walk, from the side the walk stands on. cut: without the flight there. */
function enter(p: PlaceNode, cut = false) {
  const { rig } = site.stage!
  const { az } = rig.pose
  const was = get().mode === 'place'
  rig.pose.az = rig.berth(p).az
  rig.enter(p)
  // Only the arrival faces as the walk does; the flight begins, and later ends, as the camera is now.
  rig.pose.az = az
  const f = rig['flight']!
  f.from.az = az
  if (!was) rig['back']!.pose.az = az
  // Not from the map: then the map is found again high above this place.
  if (was || cut) rig['back'] = { mode: 'free', pose: { ...rig.pose, x: p.x, z: p.z, dist: 9000, pitch: 0.9, lift: 0 } }
  if (cut) f.t = 1
}
/** Flies to what a visitor sees first. A camera path starts to play. */
export const arrive = (p: PlaceNode) => enter(p)

// ---- raw splat
export function setRaw(raw: boolean) {
  tell({ raw })
  const { id, way } = now()
  if (id && even.has(id) && versions.holds(id)) versions.to(way ?? ONLINE)
}
let out = false
let scene: THREE.Object3D | null = null
function drawing(w: Stage, raw: boolean, board: boolean) {
  scene ??= w.terrain.group.parent
  const hide = raw || board
  if (hide !== out && scene) {
    out = hide
    // Taken out and not made invisible: the towns still draw their own group when they prepare their ground.
    for (const o of [w.terrain.group, w.towns.group, w.ribbon.group, w.markers.group, w.sky]) if (hide) scene.remove(o); else scene.add(o)
    ;(scene as THREE.Scene).background = hide ? RAW : null
  }
  const { splats } = w
  // Trees and grass without land would hang in the air.
  w.scenery.bare = raw
  splats.fog = !raw
  // Walking through it freely, nothing makes way for the eye.
  splats.front = now().camera === 'visitor' || !!splats.walked
  waters.bare = raw ? now().id : undefined
  const wide = Math.sqrt(raw ? 8 : 6.5)
  if (splats.spark.maxStdDev !== wide) splats.spark.maxStdDev = wide
  const id = now().id
  for (const l of splats.live.values()) {
    const m = l.mesh
    if (!m) continue
    const own = l.place.id === id
    const cut = m.objectModifiers?.[0] ?? l.cut!.modifier
    // Versions side by side are looked after in versions.ts, and only the one online shows its raw self with the same file.
    const many = own && versions.holds(id!)
    if (!many) m.visible = !board && (!raw || own)
    const bare = raw && own
    const { modifier, plain, all } = clean.wear(l)
    if (many) versions.wear(modifier, plain, all && !PHONE)
    if (many && now().way) continue
    // Every change costs a new shader, so only when something differs.
    if (m.objectModifiers?.[1] !== (bare ? undefined : modifier)) {
      m.objectModifiers = bare ? [cut] : [cut, modifier]
      m.updateGenerator()
    }
    // Floaters are looked for in the original: the light file of the site has other points.
    if (all && own && l.place.splat!.source !== 'run') {
      l.place.splat = { ...l.place.splat!, source: 'run' }
      splats.renew(id)
      continue
    }
    // Every trained point. The site's own files have none but their levels of detail.
    const lod = (bare || all) && l.place.splat?.source === 'run' && !PHONE ? false : undefined
    if (m.enableLod !== lod) m.enableLod = lod
  }
}

// ---- dots
let root: HTMLElement | null = null
/** Moves the children of this element (data-id) to where their places lie on the picture. null to stop. */
export const dots = (el: HTMLElement | null) => void (root = el)
function scatter() {
  if (!root || now().screen !== 'map') return
  for (const el of root.children as HTMLCollectionOf<HTMLElement>) {
    const p = world.byId.get(el.dataset.id!)
    const at = p && api.screen(p, 0)
    if (el.hidden === !!at) el.hidden = !at
    if (at) el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`
  }
}

// ---- every frame
/** What else wants to be told once a frame, after the camera stands. */
export const after = new Set<(dt: number, cam: THREE.PerspectiveCamera) => void>()
/** Where the last picture was taken from. The walk's own camera takes `cam` before that. */
const eyeOf = new THREE.Vector3(1e6, 0, 0)
function view(w: Stage, cam: THREE.PerspectiveCamera, dt: number, gl: THREE.WebGLRenderer) {
  if (site.stage !== w) {
    Object.assign(site, { stage: w, cam, gl })
    // Otherwise a press would only find a coarse tenth of the points.
    w.splats.spark.lodRaycast = 0
    const world_ = w.splats.group.parent as THREE.Scene
    world_.add(ground)
    world_.onAfterRender = (gl) => versions.taken(gl, world_)
    camera.canvas(gl.domElement)
    w.rig.margin = 0
    const ahead = w.rig.ahead.bind(w.rig)
    // While the way in and out is played, the next one along the way stands there in time, as for visitors.
    w.rig.ahead = () => (now().screen === 'place' && !running.on ? fetching() : ahead())
    // While the hand holds the camera the walk's own one rests at the scan. The houses that step aside are those before the eye one looks with.
    const part = w.rig.part
    w.rig.part = (eye, at, wide) => {
      if (!eye || !at || !here() || now().camera === 'visitor') return part(eye, at, wide)
      const far = eyeOf.distanceTo(at as THREE.Vector3)
      part(far < 400 ? eyeOf : undefined, at, far)
    }
    if (first) void open(first.id, first.way, true)
    first = undefined
  }
  let p = here()
  // Zoomed out of the scan, or gone elsewhere with the browser's back button: that is the map again.
  if (p && !running.on && (get().mode !== 'place' || get().active !== p.id)) {
    tell({ screen: 'map' })
    p = undefined
  }
  ground.visible = !!p
  houses.on = !p || running.on || now().camera === 'visitor'
  // The small picture, drawn below, needs them in any case.
  w.towns.group.visible = true
  if (p) {
    lay(p, U.uExag.value)
    const l = live()
    // Versions change without rising out of the ground each time.
    if (l?.ready && whose !== p.id) [whose, came] = [p.id, performance.now()]
    if (l?.ready) {
      l.form = 1
      if (!running.on) l.land = l.slow = 1
      gather(p.id)
    }
    // Only for whoever looks as a visitor does: the words stand on the left there.
    w.rig.margin += (+(now().guest && now().camera === 'visitor') - w.rig.margin) * (1 - Math.exp(-dt * 6))
    camera.step(dt, cam)
    photos.step(cam)
    views.remember(p, !!l?.ready)
    for (const f of after) f(dt, cam)
    eyeOf.set(cam.position.x + w.origin.x, cam.position.y, cam.position.z + w.origin.z)
    // In a room all that is drawn around it has the one dark colour of the background. From outside of its walls a house would be a black
    // wall before the scan and nothing else.
    w.towns.group.visible = now().camera === 'visitor' || w.rig.room < 0.99
  }
  versions.step(dt, now().screen === 'board')
  // A photo over the splat is not the splat.
  if (now().camera !== 'photo' || !now().fade) versions.look(cam, dt)
  drawing(w, !!p && now().raw, now().screen === 'board')
  scatter()
}

/** Leaving a place happens by changing the screen, from wherever. */
function leaving(id: string) {
  back(id)
  photos.clear()
  address(undefined, false)
  tell({ id: undefined, way: undefined, blind: undefined, raw: false, camera: 'visitor', shot: -1, pointing: false, mark: undefined })
  if (get().mode === 'place' && get().active === id) site.stage?.rig.leave()
}

/** Before the world is drawn for the first time: gives every place the splat it is looked at with. Never fails. */
export async function prepare(w: World) {
  // The journey can be fetched more than once, if the connection was lost.
  const again = !!world
  world = site.world = w
  given.clear()
  for (const p of w.journey.places) given.set(p.id, p)
  useWork.setState({ moved: w.places.filter((p) => p.studio?.moved).map((p) => p.id) })
  try {
    const q = new URLSearchParams(location.search)
    if (q.has('id')) history.replaceState(history.state, '', '#' + encodeURIComponent(q.get('id')!))
    let id = ''
    try {
      id = decodeURIComponent(location.hash.slice(1))
    } catch {
      // A broken address leads to the map.
    }
    const wanted = (q.has('id') || q.has('way')) && w.byId.has(id) ? id : undefined
    const asked = q.get('way') ?? undefined
    // What is saved is in the journey too, laid over the place itself.
    const apart = (id: string) => own(pick(given.get(id)!), base(id)) as Entry
    const [of] = await Promise.all([stored().catch(() => apart), refresh()])
    const saved = Object.fromEntries(w.places.map((p) => [p.id, of(p.id)]))
    let kept: Record<string, Bag> = {}
    try {
      const from = JSON.parse(sessionStorage.getItem(DRAFTS + '-from') ?? '{}')
      kept = Object.fromEntries(Object.entries(JSON.parse(sessionStorage.getItem(DRAFTS) ?? '{}') as Record<string, Bag>).map(([id, c]) => [id, carry(c, from[id], middle(id))]))
    } catch {
      // Nothing kept, or not readable.
    }
    tell({ saved, drafts: Object.fromEntries(Object.entries(kept).flatMap(([id, c]) => (saved[id] && Object.keys(c).length ? [[id, put(saved[id], c) as Entry]] : []))) })
    const rows = new Map(now().rows.map((r) => [r.id, r]))
    const trained = w.places.filter((p) => p.studio?.state)
    // A version that was in the address but is gone gives way to the recommended one.
    const wayOf = (p: PlaceNode) => (p.id === wanted && asked && (asked === ONLINE ? online(p) : assetOf(p.id, asked)) ? asked : opening(rows.get(p.id)) ?? p.studio!.way!)
    await Promise.all(
      trained.map(async (p) => {
        const way = wayOf(p)
        const known = way === ONLINE || rows.get(p.id)?.ways.find((x) => x.way === way)?.ground
        const mine = known && (!PHONE || p.id === wanted)
        // The one online stands on its own ground, as visitors see it, until it is compared.
        const ok = mine && (way === ONLINE || (await measure(p.id, way).then(() => true, () => false)))
        seat(p.id, ok ? way : online(p) ? ONLINE : '', !!ok && (way !== ONLINE || (await measure(p.id, way).then(() => true, () => false))))
      }),
    )
    for (const p of w.places) if (!p.studio?.state) seat(p.id, ONLINE)
    // Without a splat it is a dot, and no stop on the walk until the page is loaded again.
    w.stops = w.stops.filter((p) => p.splat || !p.studio?.state)
    if (wanted) {
      const p = w.byId.get(wanted)!
      const way = p.studio?.state ? wayOf(p) : ONLINE
      first = { id: wanted, way: way === ONLINE ? undefined : way }
      tell({ screen: 'place', ...first })
    }
  } catch (e) {
    console.warn('the studio shows only what is online', e)
  }
  onView.current = view
  // For tests and for a look under the hood; this page never leaves the laptop.
  Object.assign(window, { studio: { site, versions, views, setRaw, now, tell, open, show, draft, save, entry, camera, photos, get, set, useWork } })
  if (again) return
  /** Floaters are looked for in the very file that is on screen: another version has other points under the same numbers. */
  const given_ = clean.file.of
  clean.file.of = (p) => {
    const w = shown.get(p.id)
    return w && w !== ONLINE && even.has(p.id) && versions.holds(p.id) ? source(p.id, w).url ?? given_(p) : given_(p)
  }
  // Back from another device or window: what was saved there meanwhile. Not under a hand that is just pulling.
  const look = () => {
    const { id, screen } = now()
    if (id && screen === 'place' && document.visibilityState === 'visible' && !is().dragging) stored().then((of) => now().id === id && !is().dragging && settled(id, of(id)), () => {})
  }
  document.addEventListener('visibilitychange', look)
  addEventListener('focus', look)
  useStudio.subscribe((a, b) => {
    if (a.drafts !== b.drafts) remember()
    if (a.screen !== b.screen && b.screen === 'place' && b.id) leaving(b.id)
  })
}
