import { PagedSplats, SparkRenderer, SplatAccumulator, SplatFileType, SplatMesh } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { create } from 'zustand'
import { PHONE, REDUCED_MOTION, SPLAT_BUDGET, splatUrl } from '../config'
import type { Splats } from '../world/splats'
import { ballCut } from '../world/ball'
import { Pieces } from '../world/splats'
import { get } from '../store'
import { site } from './frame'
import { tell } from './state'

// Several versions of the open place, standing in the same spot at the same time. They share one group, one ground and one
// set of settings (the modifier of the scan), so only their points differ. What is on screen is a share for each version,
// and all shares together are always one. Changing them needs no sorting and no loading: they are applied while drawing.

/** How many can be drawn at once, on the way from one to the next. */
const MOST = 8
/** Seconds from one version to another. */
const TURN = 0.55
/** How much is kept, in points as they are on the site. The one on screen and the one before it always stay. */
const ROOM = PHONE ? { ways: 2, points: 2.5e6 } : (navigator as { deviceMemory?: number }).deviceMemory! < 8 ? { ways: 3, points: 3e6 } : { ways: 6, points: 5e6 }

type Modifier = Live['fx']['modifier']
type Live = Splats['live'] extends Map<string, infer L> ? L : never
/** What to fetch for a version. Without an address: the streamed file of the site itself. */
export interface Source {
  id: string
  way: string
  raw: boolean
  url?: string
  points: number
  /** Where it stands, if it was trained in other axes than the rest: turn, size and metres from the place. */
  own?: { rotation: THREE.Quaternion; scale: number; offset: THREE.Vector3 }
}
interface Held {
  key: string
  from: Source
  mesh?: SplatMesh
  abort: AbortController
  share: number
  state: 'loading' | 'ready' | 'failed'
  /** In the scene, so that it can be drawn. */
  up: boolean
  weight: number
  used: number
  /** Streamed ones come coarse first: points so far, and since when. */
  grown: { n: number; at: number; done?: boolean }
  shaders: Set<object>
  /** When something last came of it. */
  heard: number
}

/** For the screens. a and b are the two being compared, `at` how far from a (0) to b (1). */
export const useVersions = create<{
  held: Record<string, { share: number; state: Held['state'] }>
  a?: string
  b?: string
  at: number
  /** A line down the picture instead of a mixture: a on its left, b on its right. */
  line: boolean
  blink: boolean
  /** Asked for, but not ready to be shown. */
  coming?: string
  /** Small pictures, and the view they were taken from. */
  pictures: Record<string, { url: string; view: string }>
  view: string
}>(() => ({ held: {}, at: 1, line: false, blink: false, pictures: {}, view: '' }))
const show = useVersions.setState
const now = useVersions.getState

let place: { id: string; live: Live; held: Map<string, Held> } | undefined
/** What is wanted on screen, and how the shares get there. */
let goal: { key: string; from: Map<string, number>; t: number; quick: boolean } | undefined
let next: { key: string; quick: boolean } | undefined
let main = ''
/** From world.ts: what to fetch for a version, as the picture is set now, and what to do when another one is on screen. */
let desk: { source: (way: string) => Source; changed: (way: string) => void }
export const wire = (d: typeof desk) => void (desk = d)

const keyOf = (way: string, raw: boolean) => (raw ? way + '*' : way)
const keyNow = (way: string) => keyOf(way, desk.source(way).raw)
const wayOf = (key: string) => key.replace(/\*$/, '')

// ---- drawing
const uWays = { value: Array.from({ length: MOST }, () => new THREE.Vector4()) }
const uLine = { value: new THREE.Vector2() }
/** Teaches Spark's shader to draw each version with its share. A share s lets the light through that many times as if only
 *  that part of the matter were there: 1 - (1 - a)^s. With shares that add up to one, what lies behind shines through
 *  exactly as much as before, so nothing gets see-through or dark on the way. */
function teach(spark: SparkRenderer) {
  const m = spark.material
  const swaps: ['vertexShader' | 'fragmentShader', string, string][] = [
    ['vertexShader', 'flat out float adjustedStdDev;', `flat out float adjustedStdDev;\nuniform vec4 uWays[${MOST}];\nuniform vec2 uLine;\nflat out vec2 vWay;`],
    ['vertexShader', 'ivec3 texCoord = splatTexCoord(int(splatIndex));', `vWay = vec2(1.0, 0.0);
      for (int i = 0; i < ${MOST}; i++) if (float(splatIndex) >= uWays[i].x && float(splatIndex) < uWays[i].y) vWay = uWays[i].zw;
      if (vWay.x <= 0.0 && (uLine.y < 0.5 || vWay.y < 0.5)) return;
      ivec3 texCoord = splatTexCoord(int(splatIndex));`],
    ['fragmentShader', 'flat in float adjustedStdDev;', 'flat in float adjustedStdDev;\nflat in vec2 vWay;\nuniform vec2 uLine;'],
    ['fragmentShader', 'if (rgba.a < minAlpha) {', `float part = vWay.x;
      if (uLine.y > 0.5 && vWay.y > 0.5) part = (gl_FragCoord.x < uLine.x) == (vWay.y < 1.5) ? 1.0 : 0.0;
      if (part <= 0.0) discard;
      if (part < 1.0) rgba.a = 1.0 - pow(max(1.0 - rgba.a, 0.002), part);
      if (rgba.a < minAlpha) {`],
  ]
  if (swaps.some(([k, at]) => m[k].split(at).length !== 2)) return void console.warn('Spark has changed: versions change without a transition')
  for (const [k, at, to] of swaps) m[k] = m[k].replace(at, () => to)
  Object.assign(m.uniforms, { uWays, uLine })
  m.needsUpdate = true
  const own = spark.onBeforeRender.bind(spark)
  spark.onBeforeRender = (...a: Parameters<typeof own>) => {
    own(...a)
    const { line: cut, at, a: left, b: right } = now()
    const line = cut && !solo
    // A version stays in the sorted picture for some frames after it was let go; it has no share then.
    const list = mapping().filter((m) => m.count > 0 && all.has(m.node))
    uWays.value.forEach((v, i) => {
      const m = list[i]
      const h = m && all.get(m.node)!
      if (h) v.set(m.base, m.base + m.count, solo ? +(h === solo) : h.weight, !line || h.key !== keyNow(h.from.way) ? 0 : h.from.way === left ? 1 : h.from.way === right ? 2 : 0)
      else v.set(0, 0, 0, 0)
    })
    uLine.value.set(at * site.gl!.domElement.width, +(line && !!left && !!right))
  }
  // Its tree of details is kept while a version waits its turn.
  spark.lodCleanupTimeoutMs = 20000
}
/** Where its points lie in the picture that is drawn now. Only sorted ones are in it. */
/** The small picture beside the big one has an order of its own (path/second.ts). */
const mapping = () => ((SparkRenderer.sparkOverride ?? site.stage!.splats.spark).display as unknown as { mapping: { node: object; base: number; count: number }[] }).mapping
const inPicture = (h: Held) => mapping().find((m) => m.node === h.mesh && m.count > 0)
/** Every version by its points. */
const all = new WeakMap<object, Held>()
/** Only this one is drawn, for its small picture. */
let solo: Held | undefined
function sorted(h: Held) {
  const m = inPicture(h)
  if (!m) return false
  if (!h.mesh!.paged || h.grown.done) return true
  const t = performance.now()
  if (m.count > h.grown.n * 1.03) h.grown = { n: m.count, at: t }
  // The first blocks are coarse. From close by, all of them may never be asked for.
  return (h.grown.done = m.count > 0.85 * Math.min(h.from.points, SPLAT_BUDGET) || t - h.grown.at > 4000)
}

// ---- keeping
const tellHeld = () => show({ held: Object.fromEntries([...(place?.held.values() ?? [])].filter((h) => !h.from.raw || h.key === next?.key).map((h) => [h.from.way, { share: h.share, state: h.state }])) })
const bump = SplatMesh.prototype.updateVersion
function stand(h: Held) {
  const { mesh, from } = h
  const f = place!.live.foot
  all.set(mesh!, h)
  mesh!.quaternion.copy(from.own?.rotation ?? f.rotation)
  mesh!.scale.setScalar(from.own?.scale ?? f.scale)
  mesh!.position.copy(from.own?.offset ?? f.offset)
  // The scan is told when its light or the eye has moved; the others standing with it have to know as well.
  mesh!.updateVersion = () => {
    for (const o of place?.held.values() ?? []) if (o.up && o.mesh) bump.call(o.mesh)
    if (!place?.held.has(h.key)) bump.call(mesh!)
  }
}
/** Nothing came for so long: the connection hangs, and is given up. The first bytes may take longer, when the laptop still has to cut the file. */
const QUIET = { first: 60000, next: 25000 }
async function original(h: Held, url: string) {
  for (let go = 0; ; go++) {
    try {
      return await download(h, url)
    } catch (e) {
      if (h.abort.signal.aborted || go === 1) throw e
      h.share = 0
      tellHeld()
    }
  }
}
async function download(h: Held, url: string) {
  const stop = new AbortController()
  const end = () => stop.abort()
  h.abort.signal.addEventListener('abort', end)
  let quiet = setTimeout(end, QUIET.first)
  const heard = () => {
    clearTimeout(quiet)
    quiet = setTimeout(end, QUIET.next)
    h.heard = performance.now()
  }
  try {
    const res = await fetch(url, { signal: stop.signal })
    if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`)
    heard()
    const size = Number(res.headers.get('content-length')) || 1e7
    const out = new Uint8Array(size)
    const reader = res.body.getReader()
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done && got < size && res.headers.has('content-length')) throw new Error(`cut short: ${url}`)
      if (done) return out.subarray(0, got)
      heard()
      out.set(value, got)
      const was = h.share
      h.share = Math.min(0.9, ((got += value.length) / size) * 0.9)
      if (Math.floor(was * 20) !== Math.floor(h.share * 20)) tellHeld()
    }
  } finally {
    clearTimeout(quiet)
    h.abort.signal.removeEventListener('abort', end)
  }
}
function bring(from: Source): Held {
  const h: Held = { key: keyOf(from.way, from.raw), from, abort: new AbortController(), share: 0, state: 'loading', up: false, weight: 0, used: performance.now(), grown: { n: 0, at: 0 }, shaders: new Set(), heard: performance.now() }
  const at = place!
  at.held.set(h.key, h)
  tellHeld()
  const { fx, group } = at.live
  const over = () => h.abort.signal.aborted
  void (async () => {
    try {
      const pieces = from.url ? undefined : new Pieces(splatUrl(`${from.id}.rad`))
      // The ball of the sphere cuts every version, also the one as it was trained. One with other axes needs a ball of its own.
      const cut = from.own ? ballCut() : at.live.cut!
      const looks = { objectModifiers: from.raw ? [cut.modifier] : [cut.modifier, fx.modifier] }
      if (pieces && (await pieces.exists(h.abort.signal))) h.mesh = new SplatMesh({ paged: new PagedSplats({ fetchSource: pieces, fileType: SplatFileType.RAD }), ...looks })
      else {
        const fileBytes = await original(h, from.url ?? splatUrl(`${from.id}.spz`))
        if (over()) return
        h.mesh = new SplatMesh({ fileBytes, fileType: SplatFileType.SPZ, lod: !(PHONE || from.raw), ...(!PHONE && !from.raw && { nonLod: true }), ...looks })
      }
      await h.mesh.initialized
      if (over()) return h.mesh.dispose()
      if (from.own) at.live.cuts.push({ cut, foot: from.own, mesh: h.mesh })
      stand(h)
      h.mesh.visible = false
      group.add(h.mesh)
      Object.assign(h, { share: 1, state: 'ready' })
    } catch (e) {
      if (over()) return
      console.warn('version did not load', from.id, from.way, e)
      h.state = 'failed'
      if (next?.key === h.key) next = undefined
      show({ coming: next && wayOf(next.key) })
    }
    tellHeld()
  })()
  return h
}
function release(h: Held, l: Live) {
  h.abort.abort()
  const { mesh } = h
  if (!mesh) return
  if (mesh === l.mesh) {
    // It goes on as the only one, and belongs to the site again.
    mesh.updateVersion = bump
    return void all.delete(mesh)
  }
  h.weight = 0
  l.cuts = l.cuts.filter((q) => q.mesh !== mesh)
  l.group.remove(mesh)
  mesh.paged?.abortController.abort()
  // Spark may still be working on it, see drop() in splats.ts.
  setTimeout(() => {
    mesh.dispose()
    for (const g of h.shaders) SplatAccumulator.generatorProgram.get(g as never)?.prepareMaterial().dispose()
  }, 5000)
}
const kept = () => new Set([main, next?.key, goal?.key, ...(PHONE ? [] : [now().a, now().b]).map((w) => w && keyNow(w))])
const used = () => [...(place?.held.values() ?? [])].reduce((n, h) => n + h.from.points, 0)
/** Is there room for so many more points without letting go of one that is needed? */
function clear(points: number, firm: boolean, more = 1) {
  const keep = kept()
  const old = () => [...place!.held.values()].filter((h) => !keep.has(h.key) && !h.weight).sort((a, b) => a.used - b.used)[0]
  const full = () => place!.held.size + more > ROOM.ways || used() + points > ROOM.points
  if (!firm) return !full()
  for (let h = old(); full() && h; h = old()) {
    release(h, place!.live)
    place!.held.delete(h.key)
  }
  tellHeld()
  return true
}

// ---- asking
/** Is something of this place on screen, so that another version can stand beside it? */
export const holds = (id: string) => !!place && place.id === id && site.stage?.splats.live.get(id) === place.live && !!place.live.ready
/** Fetches a version for later, if there is room. */
export function ahead(way: string) {
  const from = desk.source(way)
  const key = keyOf(from.way, from.raw)
  if (!place || place.id !== from.id || place.held.has(key)) return false
  if ([...place.held.values()].some((h) => h.state === 'loading') || !clear(from.points, false)) return false
  bring(from)
  return true
}
/** Did not come, or nothing has been heard of it for a while: asked for again, it starts afresh. */
const stuck = (h: Held) => h.state === 'failed' || (h.state === 'loading' && h.share < 0.9 && performance.now() - h.heard > 8000)
function forget(h: Held) {
  release(h, place!.live)
  place!.held.delete(h.key)
}
/** Fetches those of the two that did not come once more. */
export function again() {
  const { a, b } = now()
  for (const h of [...(place?.held.values() ?? [])]) if ((h.from.way === a || h.from.way === b) && stuck(h)) forget(h)
  both()
}
/** Turns what is on screen into this version, as soon as it is loaded and sorted. Until then nothing changes. */
export function to(way: string, quick = false) {
  if (!place) return
  wish = undefined
  const from = desk.source(way)
  const key = keyOf(from.way, from.raw)
  let h = place.held.get(key)
  if (h && stuck(h)) forget(h), (h = undefined)
  next = { key, quick }
  if (!h) {
    clear(from.points, true)
    h = bring(from)
  }
  h.used = performance.now()
  show({ coming: way })
}
/** Stops anywhere between the two. */
export function hold(at: number) {
  const { a, b, line } = now()
  if (!place || !a || !b) return
  tell({ judging: true })
  // On a phone the other one was put away and takes a moment.
  if (!both()) return void (wish = at)
  wish = undefined
  next = goal = undefined
  show({ at, coming: undefined, blink: false })
  if (!line) share()
  mainIs(at < 0.5 ? a : b)
}
let wish: number | undefined
/** Are the two in the picture, so that they can be mixed? If not, the missing one is fetched. */
export function both() {
  const { a, b } = now()
  if (!place || !a || !b) return false
  const ready = (w: string) => {
    const h = place!.held.get(keyNow(w))
    return !!h?.up && !!inPicture(h)
  }
  if (ready(a) && ready(b)) return true
  still = 0
  for (const w of [a, b]) {
    const old = place!.held.get(keyNow(w))
    if (!old) {
      clear(desk.source(w).points, true)
      bring(desk.source(w))
    }
  }
  return false
}
function share() {
  const { a, b, at } = now()
  for (const h of place!.held.values()) h.weight = h.key === keyNow(b!) ? at : h.key === keyNow(a!) ? 1 - at : 0
}
/** Puts a line between the two, or takes it away. */
export function divide(line: boolean) {
  const { a, b, at } = now()
  if (!place || (line && !both())) return
  next = goal = undefined
  if (line) tell({ judging: true })
  show({ line, blink: false, at: line ? 0.5 : at < 0.5 ? 0 : 1 })
  if (!line) {
    share()
    mainIs(at < 0.5 ? a! : b!)
  }
}
export const blink = (on: boolean) => {
  if (on && now().line) divide(false)
  clock = 0
  if (on) tell({ judging: true })
  show({ blink: on })
}
/** The other one of the two. */
export const other = () => {
  const { a, b } = now()
  const w = wayOf(goal?.key ?? main)
  return w === b ? a : b
}
/** Shows the other one as long as `on`, then the same again. */
export function peek(on: boolean) {
  if (on) {
    const w = other()
    if (!w || peeking) return
    tell({ judging: true })
    peeking = wayOf(goal?.key ?? main)
    to(w, true)
  } else if (peeking) {
    to(peeking, true)
    peeking = undefined
  }
}
let peeking: string | undefined
/** Two versions side by side from now on, whichever is on screen. */
export const pair = (a: string, b: string) => show({ a, b, at: wayOf(main) === b ? 1 : 0 })

function mainIs(way: string, key = keyNow(way)) {
  const h = place!.held.get(key)
  if (!h?.mesh || main === h.key) return
  main = h.key
  place!.live.mesh = h.mesh
  h.used = performance.now()
  desk.changed(way)
}

// ---- every frame
let taught: SparkRenderer | undefined
let clock = 0
let still = 0
let seen = new Float64Array(17)
/** The scan of the open place, once it stands. way: what it was loaded as. */
export function join(id: string, live: Live, from: Source) {
  if (place?.live === live) return
  leave()
  const h: Held = { key: keyOf(from.way, false), from: { ...from, raw: false }, mesh: live.mesh, abort: new AbortController(), share: 1, state: 'ready', up: true, weight: 1, used: performance.now(), grown: { n: 0, at: 0 }, shaders: new Set(), heard: 0 }
  if (from.own && live.mesh) {
    const cut = ballCut()
    live.cuts.push({ cut, foot: from.own, mesh: live.mesh })
    live.mesh.objectModifiers = [cut.modifier, ...(live.mesh.objectModifiers ?? []).slice(1)]
    live.mesh.updateGenerator()
  }
  place = { id, live, held: new Map([[h.key, h]]) }
  main = h.key
  points = 0
  show({ pictures: album(id) })
  stand(h)
  tellHeld()
}
/** What the points wear. main: the version on screen, for which the floaters are known; others: the same shapes without them.
 *  whole: every point of the one on screen is drawn, not a coarser picture of it. */
export function wear(main: Modifier, others: Modifier, whole: boolean) {
  for (const h of place?.held.values() ?? []) {
    if (!h.mesh || h.from.raw) continue
    const on = h.mesh === place!.live.mesh
    const m = on ? main : others
    if (h.mesh.objectModifiers?.[1] !== m) {
      h.mesh.objectModifiers = [h.mesh.objectModifiers![0], m]
      h.mesh.updateGenerator()
    }
    const lod = on && whole && h.from.url ? false : undefined
    if (h.mesh.enableLod !== lod) h.mesh.enableLod = lod
  }
}
/** Lets go of all but the one on screen. */
export function leave() {
  if (place) {
    const { live, held } = place
    for (const h of held.values()) release(h, live)
    if (live.mesh) live.mesh.visible = true
  }
  place = next = goal = peeking = wish = sitting = undefined
  main = ''
  if (site.stage) site.stage.splats.spark.lodSplatCount = SPLAT_BUDGET
  show({ held: {}, a: undefined, b: undefined, at: 1, line: false, blink: false, coming: undefined, pictures: {}, view: '' })
}
export function step(dt: number, hidden = false) {
  const { spark, live } = site.stage!.splats
  if (taught !== spark) teach((taught = spark))
  if (!place) return
  if (live.get(place.id) !== place.live) return leave()
  const { held } = place
  const s = now()
  if (s.blink && !next && !goal && (clock += dt) > 0.9 && s.a && s.b) to(other()!, true)
  if (wish !== undefined && !next && !goal && both()) hold(wish)
  // Ready to begin?
  const h = next && held.get(next.key)
  if (next && h?.state === 'ready') {
    h.up = true
    if (sorted(h)) {
      const { quick } = next
      const [was, will] = [wayOf(main), h.from.way]
      clock = 0
      if (h.key === main && !goal && h.weight === 1 && !s.line) next = undefined
      else {
        goal = { key: h.key, from: new Map([...held].map(([k, o]) => [k, o.weight])), t: REDUCED_MOTION ? 1 : 0, quick }
        next = undefined
        // The line goes: from what is mostly on screen.
        if (s.line) for (const [k] of goal.from) goal.from.set(k, +(k === main))
        const known = s.a && s.b && (will === s.a || will === s.b)
        show({ line: false, coming: undefined, ...(!known && was !== will && { a: was, b: will }) })
        mainIs(will, h.key)
      }
      if (!next) show({ coming: undefined })
    }
  }
  if (goal) {
    goal.t = Math.min(1, goal.t + dt / (goal.quick ? 0.14 : TURN))
    const k = goal.t * goal.t * (3 - 2 * goal.t)
    let sum = 0
    for (const o of held.values()) sum += o.weight = o.key === goal.key ? 0 : (goal.from.get(o.key) ?? 0) * (1 - k)
    held.get(goal.key)!.weight = 1 - sum
    if (goal.t === 1) {
      goal = undefined
      // On the way three may have been needed: the one that was left goes now.
      clear(0, true, 0)
    }
  }
  const two = now()
  if (two.b && !two.line && two.a) {
    const at = [...held.values()].reduce((n, o) => n + (o.from.way === two.b ? o.weight : 0), 0)
    if (at !== two.at) show({ at })
  }
  // The two being compared stay ready, so that going back is immediate. On phones only for a while: both cost twice the work.
  const busy = !!goal || !!next || two.line || two.blink || (two.at > 0 && two.at < 1)
  still = busy ? 0 : still + dt
  let n = 0
  for (const o of held.values()) {
    const wanted = o.weight > 0 || o.key === main || o.key === next?.key || (o.key === keyNow(o.from.way) && (o.from.way === two.a || o.from.way === two.b) && (!PHONE || still < 4)) || o === sitting
    o.up = o.state === 'ready' && wanted
    if (!o.mesh) continue
    o.mesh.visible = o.up && !hidden
    if (o.mesh.generator) o.shaders.add(o.mesh.generator)
    if (o.up) {
      n++
      o.used = Math.max(o.used, o.weight ? performance.now() : 0)
    }
  }
  spark.lodSplatCount = SPLAT_BUDGET * Math.max(1, n)
}

// ---- small pictures
const small = Object.assign(document.createElement('canvas'), { width: 224, height: 140 })
/** Takes the picture that has just been drawn, once the camera and the points have come to rest. */
export function look(cam: THREE.PerspectiveCamera, dt: number) {
  const e = [...cam.matrixWorld.elements, cam.projectionMatrix.elements[5]]
  if (e.some((v, i) => Math.abs(v - seen[i]) > 1e-3)) {
    seen = new Float64Array(e)
    rest = 0
  } else rest += dt
  // Not while the points or the land are still coming.
  const drawn = place && inPicture(place.held.get(main)!)?.count
  if (!get().ready || !drawn || Math.abs(drawn - points) > points * 0.02) {
    if (!get().ready || !points) rest = -2
    points = drawn || 0
  }
  if (sitting && (rest < 0.4 || goal || next || now().line || now().blink || !place?.held.has(sitting.key))) sitting = undefined
  if (rest < 0.4 || !place || goal || next || now().line) return
  const view = Array.from(seen, (v) => v.toFixed(2)).join()
  if (now().view !== view) show({ view })
  const h = place.held.get(main)
  if (!h || h.weight < 1 || h.from.raw) return
  const { pictures, blink } = now()
  if (pictures[h.from.way]?.view !== view) return void (wanted = { h, view })
  // The others that are here already sit for theirs one after the other, unseen. Not on phones: it takes both in the picture.
  if (PHONE || blink || rest < 1.2) return
  sitting ??= [...place.held.values()].find((o) => o.state === 'ready' && !o.from.raw && pictures[o.from.way]?.view !== view)
  if (sitting && sitting.up && sorted(sitting)) wanted = { h: sitting, view, cam }
}
let sitting: Held | undefined
let rest = 0
let points = 0
let wanted: { h: Held; view: string; cam?: THREE.PerspectiveCamera } | undefined
export function taken(gl: THREE.WebGLRenderer, scene: THREE.Scene) {
  if (!wanted || gl.getRenderTarget()) return
  const { h, view, cam } = wanted
  wanted = undefined
  if (!cam) return keep(gl, h, view)
  // After this drawing is done, and before anybody sees the canvas: drawn alone, and then as it was.
  queueMicrotask(() => {
    if (!place?.held.has(h.key) || sitting !== h) return
    sitting = undefined
    solo = h
    try {
      gl.render(scene, cam)
      keep(gl, h, view)
    } finally {
      solo = undefined
      gl.render(scene, cam)
    }
  })
}
function keep(gl: THREE.WebGLRenderer, h: Held, view: string) {
  const { width: W, height: H } = gl.domElement
  const k = Math.min(W / small.width, H / small.height)
  const [w, t] = [small.width * k, small.height * k]
  small.getContext('2d')!.drawImage(gl.domElement, (W - w) / 2, (H - t) / 2, w, t, 0, 0, small.width, small.height)
  const pictures = { ...now().pictures, [h.from.way]: { url: small.toDataURL('image/jpeg', 0.75), view } }
  show({ pictures })
  if (!place) return
  // Kept in this browser, so that the strip has pictures from the start next time.
  const mine = Object.fromEntries(Object.entries(pictures).map(([way, { url }]) => [way, url]))
  for (const all of [{ ...albums(), [place.id]: mine }, { [place.id]: mine }]) {
    try {
      return localStorage.setItem(ALBUM, JSON.stringify(all))
    } catch {
      // Full: only this place then.
    }
  }
}
const ALBUM = 'camino-studio-pictures'
function albums(): Record<string, Record<string, string>> {
  try {
    return JSON.parse(localStorage.getItem(ALBUM) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const album = (id: string) => Object.fromEntries(Object.entries(albums()[id] ?? {}).map(([way, url]) => [way, { url, view: '' }]))
/** For tests: how things stand. */
export const inside = () => ({ main, goal, next, held: [...(place?.held.values() ?? [])].map((h) => ({ key: h.key, state: h.state, up: h.up, weight: h.weight, drawn: inPicture(h)?.count ?? 0 })) })
