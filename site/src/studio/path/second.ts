import { SparkRenderer } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { create } from 'zustand'
import { PHONE, REDUCED_MOTION } from '../../config'
import { get } from '../../store'
import { softly as softOf } from '../../world/focus'
import { U } from '../../world/shared'
import { gaps } from '../../world/shapes'
import { lens, smooth } from '../../world/way'
import { ground, live, site } from '../frame'
import { camera } from '../handles/kinds'
import { hold } from '../handles/glass'
import { type Ctx, beat, ctx } from '../handles/look'
import { dotOf } from '../handles/partKinds'
import { sphere, track } from '../handles/parts'
import { useRide } from '../handles/ride'
import { useRun } from '../handles/run'
import { sharesOf } from '../handles/simple'
import { group as lines } from '../handles/stage'
import { is, useHandles } from '../handles/store'
import type { Stand } from '../move/body'
import { take } from '../move/handover'
import { body, holding } from '../move/move'
import { inWay, now, tell, useStudio } from '../state'
import { after, editable } from '../world'
import * as around from './around'
import { type At, ends, seconds, stand } from './visit'

// "What visitors see": a small second picture beside the big one that plays the whole visit, and the camera it is taken with as a small
// figure on the line. Both follow one slider. One press swaps them: then the big one plays, and the small one shows the scan from outside.
//
// Spark sorts the points for one view. So the small picture has a Spark of its own, which shares the loaded points and their levels
// of detail but keeps its own order, and is only asked when something has changed. It is drawn into a corner of the same canvas just
// before the big picture and copied out at once; the big one then paints over it, so nothing of this is ever seen there.

export interface Peek {
  /** The moment of the visit, see visit.ts. */
  t: number
  playing: boolean
  speed: number
  tall: boolean
  /** The visit plays in the big picture. */
  big: boolean
  shut: boolean
  /** Where the window stands, as a share of the room there is, and how wide it is, as a share of the picture. */
  x: number
  y: number
  wide: number
  /** Whose picture is in the window. None: nothing has been drawn yet. */
  of?: string
}
const KEPT = 'camino-studio-peek'
const own = ({ speed, tall, shut, x, y, wide }: Peek) => ({ speed, tall, shut, x, y, wide })
const usual: Peek = { t: 0, playing: false, speed: 1, tall: false, big: false, shut: false, x: 0, y: 0, wide: 1 / 3 }
export const usePeek = create<Peek>(() => {
  try {
    return { ...usual, ...JSON.parse(localStorage.getItem(KEPT) ?? '{}') }
  } catch {
    return usual
  }
})
const say = usePeek.setState
const q = usePeek.getState
let kept_ = JSON.stringify(own(q()))
usePeek.subscribe((a) => {
  const next = JSON.stringify(own(a))
  if (next === kept_) return
  try {
    localStorage.setItem(KEPT, (kept_ = next))
  } catch {
    // Then the window stands as usual next time.
  }
})
export const slide = (t: number) => say({ t, playing: false })
export const play = () => say((s) => ({ playing: !s.playing, ...(!s.playing && s.t >= ends()[1] - 0.005 && { t: ends()[0] }) }))
let canvas: HTMLCanvasElement | null = null
export const frame = (el: HTMLCanvasElement | null) => {
  canvas = el
  // A new window is empty until something is drawn in it.
  if (drawnOf) drawnOf = '', say({ of: undefined })
  shown = ''
}

/** A scan is there whose visit can be shown, and nothing else needs the picture. */
export const open = (s = now()) => s.screen === 'place' && !!s.id && !is().hidden && !s.raw && !s.bare && !s.pointing && !is().preview && !inWay(s) && editable(s.id) && !useRun.getState().on

let had: { key: string; draft: unknown; c: Ctx } | undefined
/** Worked out once for the same settings. */
function here_(): Ctx | undefined {
  const { id, drafts, saved } = now()
  const draft = drafts[id!] ?? saved[id!]
  const key = beat() + is().before
  if (had?.key !== key || had.draft !== draft) {
    const c = ctx()
    had = c && { key, draft, c }
  }
  return had?.c
}
// ---- the figure of the camera
const figure = new THREE.Group()
figure.renderOrder = 30
const pens = [new LineMaterial({ color: '#10121c', linewidth: 6.5, opacity: 0.85 }), new LineMaterial({ color: '#ffffff', linewidth: 2.6 })]
const bodies: LineSegments2[] = []
for (const [i, m] of pens.entries()) {
  Object.assign(m, { transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
  const l = new LineSegments2(new LineSegmentsGeometry(), m)
  l.renderOrder = 30 + i
  l.frustumCulled = false
  l.raycast = () => {}
  figure.add(l)
  bodies.push(l)
}
const pane = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ffc078', transparent: true, opacity: 0.4, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }))
pane.renderOrder = 29
pane.frustumCulled = false
pane.raycast = () => {}
figure.add(pane)
let drawn = ''
/** One figure of one metre, which is moved, turned and scaled. */
function shape(tall: boolean) {
  if (drawn === (drawn = String(tall))) return
  const segs = camera(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 1, tall)
  const p: number[] = []
  for (const s of segs) { const l = s.loop ? [...s.pts, s.pts[0]] : s.pts; for (let i = 1; i < l.length; i++) p.push(...l[i - 1].toArray(), ...l[i].toArray()) }
  for (const b of bodies) {
    b.geometry.dispose()
    b.geometry = new LineSegmentsGeometry().setPositions(p)
  }
  pane.geometry.dispose()
  pane.geometry = new THREE.BufferGeometry().setFromPoints(segs[0].pts).setIndex([0, 1, 2, 0, 2, 3])
}
const v = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
function place(at: At, from: THREE.Vector3, tall: boolean) {
  if (figure.parent !== ground) ground.add(figure)
  shape(tall)
  figure.position.copy(at.eye)
  const m = new THREE.Matrix4().lookAt(at.eye, at.look, UP)
  figure.quaternion.setFromRotationMatrix(m)
  // Always about as large in the picture, whether one stands near or far.
  const far = v.copy(at.eye).applyMatrix4(ground.matrixWorld).distanceTo(from)
  figure.scale.setScalar(Math.min(far * 0.05, at.eye.distanceTo(at.look) * 0.3))
  // From inside, its lines would only cross the picture.
  figure.visible = far > at.eye.distanceTo(at.look) * 0.06
}

// ---- the second picture
let pip: SparkRenderer | undefined
const eye = new THREE.PerspectiveCamera(42, 1.6, 0.1, 90000)
/** What the small picture shows now, what it is being sorted for, and whether that is ready to be drawn. */
let shown = ''
let busy = false
let ready: { key: string; soft: string; of: string } | undefined
let soft = ''
let since = 0
let rest = 0
/** For tests, and to see what it costs, in milliseconds. */
export const cost = { times: 0, begin: 0, sort: 0, draw: 0, wide: 0, high: 0 }
Object.assign(window, { peek: { use: usePeek, cost, stand, pace: () => pace, swap } })
const mean = (a: number, b: number) => (a ? a * 0.8 + b * 0.2 : b)

function let_go() {
  if (!pip || busy) return
  // They belong to the big picture.
  pip.lodInstances = new Map()
  pip.dispose()
  pip = undefined
  ready = undefined
  around.clear()
  shown = soft = ''
}
function aim(at: At, tall: boolean) {
  const aspect = tall ? 0.46 : 1.6
  eye.fov = lens(tall, at.close, at.lens)
  eye.aspect = aspect
  const far = at.eye.distanceTo(at.look)
  eye.near = Math.min(3000, Math.max(0.04, far * 0.02))
  // The words of the site: below on upright screens, on the left of wide ones. The subject makes room for them, see rig.ts.
  const [dx, dy] = tall ? [0, 150 * at.close] : [-0.09 * aspect * 1000 * at.close, 0]
  eye.setViewOffset(aspect * 1000, 1000, dx, dy, aspect * 1000, 1000)
  eye.position.copy(ground.localToWorld(at.eye.clone()))
  eye.lookAt(ground.localToWorld(at.look.clone()))
  eye.updateMatrixWorld()
}
/** The scan from outside, from where one stood before the two were swapped. */
function outside(s: Stand) {
  const { cam } = site
  eye.fov = cam!.fov
  eye.aspect = 1.6
  eye.near = Math.min(2, Math.max(0.05, s.dist * 0.01))
  eye.clearViewOffset()
  eye.updateProjectionMatrix()
  eye.position.copy(ground.localToWorld(s.at.clone()))
  eye.quaternion.setFromEuler(new THREE.Euler(-s.pitch, s.az, 0, 'YXZ'))
  eye.updateMatrixWorld()
}
/** The same for what stands around. */
function viewOf(at: At): around.View {
  const [e, look] = [ground.localToWorld(at.eye.clone()), ground.localToWorld(at.look.clone())]
  return { eye: e, look, dist: e.distanceTo(look), on: at.on, close: at.close, form: at.form, ...(at.lens && { film: film(at, e.distanceTo(look)) }) }
}
/** What is sharp, as in rig.ts, sharp(). */
function film({ close, blur = 0, fog = 0 }: At, dist: number) {
  const v = site.stage!.rig.stopOf(now_()!.p)
  const film = v ? smooth(0.5, 1, close) * (1 - smooth(25, 45, dist)) : 0
  return { half: Math.max(0.2 * dist, v ? Math.min(0.55 * v.shape.across, 0.5 * dist) : 0), blur: blur * film, film, fog: fog * film }
}
const now_ = () => had?.c
/** The picture is sharp where the walk is, for as long as `f` takes. */
function focused<T>(f: () => T): T {
  const was = U.uFocus.value.clone()
  const q = seat?.film
  U.uFocus.value.set(seat?.dist ?? 1, q?.half ?? 1, softOf(q?.blur ?? 0), q?.film ?? 0)
  try { return f() } finally { U.uFocus.value.copy(was) }
}
let seat: around.View
/** How much of the scan stands there at that moment. */
let form = 1
/** The scan as visitors have it: no wider than on the walk, and things right before the eye step aside. For as long as `f` takes. */
function worn<T>(c: Ctx, f: () => T): T {
  const l = live()!
  if (q().big) return f()
  const { eye: e, nearCut, t, subject, kept } = l.fx
  const was = [e.value.clone(), nearCut.value, t.value, subject.value.clone(), kept.value.clone()] as const
  const back = around.points(l, c, seat)
  l.mesh!.worldToLocal(e.value.copy(eye.position))
  site.stage!.splats.aim(l, seat.look, site.stage!.origin)
  nearCut.value = (gaps(c.p).front * seat.close) / l.foot.scale
  t.value = form
  try {
    return focused(f)
  } finally {
    e.value.copy(was[0])
    nearCut.value = was[1]
    t.value = was[2]
    subject.value.copy(was[3])
    kept.value.copy(was[4])
    back()
  }
}
async function sort(c: Ctx, scene: THREE.Scene, key: string, softly: string) {
  const { spark } = site.stage!.splats
  const { gl } = site
  busy = true
  const t0 = performance.now()
  try {
    if (!pip) {
      pip = new SparkRenderer({ renderer: gl!, autoUpdate: false, enableDriveLod: false, maxStdDev: spark.maxStdDev, blurAmount: spark.blurAmount, extraUniforms: U })
      // The air of the land and the soft picture of a path are on the points as well, or a low view would look like another one here.
      site.stage!.splats['mistify'](pip.material)
    }
    // Which points are drawn is chosen for the big picture. Choosing anew for this one would fetch and sort all levels twice.
    pip.lodInstances = spark.lodInstances
    pip.maxStdDev = spark.maxStdDev
    const own = pip
    const work = worn(c, () => own.update({ scene, camera: eye }))
    cost.begin = mean(cost.begin, performance.now() - t0)
    await work
    cost.sort = mean(cost.sort, performance.now() - t0)
    ready = { key, soft: softly, of: c.id }
  } catch (e) {
    console.warn('no small picture', e)
    shown = key
  } finally {
    busy = false
    since = performance.now()
    rest = since - t0
  }
}
function paint(c: Ctx, scene: THREE.Scene) {
  const { gl, stage } = site
  const t0 = performance.now()
  const el = gl!.domElement
  const k = Math.min(1, el.width / canvas!.width, el.height / canvas!.height)
  const [w, h] = [Math.floor(canvas!.width * k), Math.floor(canvas!.height * k)]
  const r = gl!.getPixelRatio()
  const [port, cut, cuts] = [gl!.getViewport(new THREE.Vector4()), gl!.getScissor(new THREE.Vector4()), gl!.getScissorTest()]
  const inv = (stage!.sky.material as THREE.ShaderMaterial).uniforms.uInv.value as THREE.Matrix4
  const { big } = q()
  const [was, view, signs, told] = [inv.clone(), U.uView.value.clone(), ground.visible, scene.onAfterRender]
  gl!.setViewport(0, 0, w / r, h / r)
  gl!.setScissor(0, 0, w / r, h / r)
  gl!.setScissorTest(true)
  inv.copy(eye.projectionMatrixInverse)
  U.uView.value.set(w / r / 2, h / r / 2)
  // No handles for whoever visits; from outside all their lines. And it is not the picture that versions.ts waits for.
  ground.visible = big
  lines.visible = figure.visible = big
  scene.onAfterRender = () => {}
  const back = big ? () => {} : around.surroundings(live()!, c, seat)
  try {
    if (big) pip!.render(scene, eye)
    else focused(() => pip!.render(scene, eye))
    canvas!.getContext('2d')!.drawImage(el, 0, el.height - h, w, h, 0, 0, canvas!.width, canvas!.height)
  } finally {
    back()
    gl!.setViewport(port)
    gl!.setScissor(cut)
    gl!.setScissorTest(cuts)
    inv.copy(was)
    U.uView.value.copy(view)
    ground.visible = signs
    if (big) lines.visible = figure.visible = false
    scene.onAfterRender = told
  }
  painted = performance.now()
  cost.draw = mean(cost.draw, performance.now() - t0)
  Object.assign(cost, { times: cost.times + 1, wide: w, high: h })
}
/** As sharp as it is shown, but no sharper than it is worth. */
function fit() {
  const { clientWidth: w, clientHeight: h } = canvas!
  if (!w || !h) return false
  const k = Math.min(devicePixelRatio, PHONE ? 1.2 : 1.5, 800 / w) * pace.sharp
  const [x, y] = [Math.round(w * k), Math.round(h * k)]
  if (canvas!.width !== x || canvas!.height !== y) {
    Object.assign(canvas!, { width: x, height: y })
    shown = ''
  }
  return true
}
const points = () => (site.stage!.splats.spark.display as unknown as { mapping: { count: number }[] }).mapping.reduce((n, m) => n + m.count, 0)
let moved = { key: '', at: 0 }
let painted = 0
/** What this device can do beside the big picture, found out while it runs: the least time between two small pictures, and how sharp they
 *  are. The big one never gives way to the small one. */
const pace = { gap: PHONE ? 90 : 33, sharp: 1, frame: 16, alone: 16, since: 0 }
function weigh(dt: number) {
  const t = performance.now()
  const ms = dt * 1000
  if (ms > 400) return
  pace.frame += (ms - pace.frame) * 0.06
  // Long after the last small picture (in the breath before it starts again) a frame costs what the big one costs by itself.
  if (t - painted > 300 && !busy) pace.alone += (ms - pace.alone) * 0.1
  // A slow processor shows at once in what a small picture takes: at most a tenth of the time is for them.
  pace.gap = Math.max(PHONE ? 70 : 33, Math.min(320, 10 * cost.draw), pace.gap)
  if (t - pace.since < 700) return
  pace.since = t
  const most = Math.max(19, pace.alone * 1.15)
  if (pace.frame > most) {
    // First less often, then less sharp, then much less often.
    if (pace.gap < 125 || (pace.sharp <= 0.6 && pace.gap < 280)) pace.gap *= 1.3
    else pace.sharp = Math.max(0.6, pace.sharp - 0.14)
  } else if (pace.frame < most * 0.93) {
    if (pace.sharp < 1 && !PHONE) pace.sharp = Math.min(1, pace.sharp + 0.02)
    else pace.gap *= 0.96
  }
}
function picture(c: Ctx, at: At, tall: boolean) {
  const l = live()
  if (!canvas || q().shut || !l?.ready || !l.mesh || !get().ready || l.land < 0.98 || !fit()) return
  const scene = site.stage!.splats.group.parent as THREE.Scene
  const t = performance.now()
  const { big } = q()
  const key = [...(big && kept ? [...kept.stand.at.toArray(), kept.stand.az, kept.stand.pitch] : [...at.eye.toArray(), ...at.look.toArray(), at.form, at.lens ?? 0, at.blur ?? 0, at.fog ?? 0]), tall, big, canvas.width, canvas.height, l.mesh.uuid, serial(c)].map((x) => (typeof x === 'number' ? x.toFixed(3) : x)).join()
  // More or other points, or land that came meanwhile: once that has calmed down. It changes all the time while the big picture moves.
  const softly = `${points()}|${site.stage!.splats.base(c.p).toFixed(1)}|${Math.min(3, Math.floor((t - moved.at) / 1500))}`
  if (moved.key !== key) moved = { key, at: t }
  if (soft !== softly) [soft, calm] = [softly, t]
  // Its trees are planted a little in every picture.
  if (!big && around.grow(c, viewOf(at))) shown = ''
  // Sorted for the scan before, which is not there any more.
  if (ready && ready.of !== c.id) ready = undefined
  if (ready) {
    // Sorted for where the camera was a moment ago: drawn from there, so that near points never lie behind far ones.
    paint(c, scene)
    if (drawnOf !== c.id) say({ of: (drawnOf = c.id) })
    shown = ready.key
    last = ready.soft
    ready = undefined
  } else if (big && !busy && shown === key && t - painted > pace.gap) paint(c, scene)
  if (busy || waits() || (shown === key && (last === softly || t - calm < 400))) return
  // While the hand moves the big picture that one counts.
  if (t - since < Math.max(pace.gap * (body.moving || holding()?.busy ? 2 : 1), rest * (shown === key ? 6 : PHONE ? 0.8 : 0.15))) return
  if (big && kept) outside(kept.stand)
  else aim(at, tall)
  seat = viewOf(at)
  form = at.form
  void sort(c, scene, key, softly)
}
let calm = 0
/** A slow device has nothing to spare while the hand moves the big picture: the visit stands still until it has come to rest. */
const waits = () => pace.gap > 100 && !q().big && (body.moving || !!holding()?.busy)
/** Whose picture has been there already. */
let drawnOf = ''
let last = ''
const serials = new WeakMap<object, number>()
let count = 0
/** A number for each set of settings. */
const serial = (c: Ctx) => { if (!serials.has(c)) serials.set(c, ++count); return serials.get(c)! }

let follow = false
/** At which share of the way the camera passes this dot. */
export function shareOf(c: Ctx, i: number) {
  const l = sharesOf(track(c), sphere(c).c)
  return l[Math.min(Math.max(0, i), l.length - 1)]
}
let gone = 0
/** It starts by itself as soon as its first picture is there. */
let due = false
/** Did it play before a dot was taken hold of? */
let went = false
let pause = 0
let kept: { id: string; stand: Stand; shape: 'wide' | 'phone' } | undefined
/** The visit in the big picture and the scan from outside in the small one, or the other way round. stay: one stays where the visit has led. */
export function swap(big = !q().big, stay = false) {
  if (big === q().big) return
  if (big) {
    if (!open() || !here_() || !take(true)) return
    kept = { id: now().id!, stand: body.copy(), shape: now().shape }
    if (q().tall) tell({ shape: 'phone' })
  } else {
    if (!stay && kept && kept.id === now().id && now().camera === 'free') body.set(kept.stand)
    if (kept && kept.shape !== now().shape) tell({ shape: kept.shape })
    kept = undefined
    hold()
  }
  if (!big && site.stage) site.stage.splats.walked = undefined
  shown = ''
  ready = undefined
  say({ big })
}
after.add((dt, cam) => {
  const on = open() && !useRide.getState().on
  if (!on) {
    figure.visible = false
    if (q().big) swap(false)
    // Its lists of points take room. Whoever only looked aside for a moment has them still.
    if (pip && (gone += dt) > 12) let_go()
    return
  }
  gone = 0
  const c = here_()
  if (!c) return void (figure.visible = false)
  weigh(dt)
  const { tall, shut, speed } = q()
  const [from, end] = ends()
  if (due && drawnOf === c.id) {
    due = false
    say({ playing: !REDUCED_MOTION })
  }
  if (follow) {
    if (is().key === 'path' && !is().aim) {
      const t = shareOf(c, dotOf(c))
      // Let go of, it plays on from a little before that dot.
      say(is().dragging || !went ? { t, playing: false } : { t: Math.max(from, t - 0.06), playing: true })
    } else if (went && !is().dragging) say({ playing: true })
    if (!is().dragging) follow = went = false
  }
  const { playing, big } = q()
  if (playing && (!shut || big) && !waits()) {
    // Once through, a breath, and again from the walk.
    if (q().t >= end) { if ((pause += dt) > 0.7) { pause = 0; say({ t: from }) } }
    else say({ t: Math.min(end, Math.max(from, q().t) + (Math.min(dt, 0.1) * speed) / seconds(c)) })
  }
  const at = stand(c, Math.min(end, Math.max(from, q().t)), tall)
  if (big) {
    if (now().camera !== 'free') return swap(false)
    // In the big picture the land lies as in the free view, where it can be higher than on the walk.
    const { terrain, splats } = site.stage!
    const eye = at.eye.clone()
    eye.y = Math.max(eye.y, terrain.height(c.p.x + eye.x, c.p.z + eye.z) - splats.base(c.p) + 0.2)
    body.look(eye, at.look)
    hold(at, eye.distanceTo(at.look))
    // As much of the scan as visitors get, and what stands in the way steps aside as for them.
    const w = viewOf(at)
    splats.walked = { look: w.look, open: around.opened(c, w) }
    if (kept) seen_.copy(ground.localToWorld(kept.stand.at.clone()))
  }
  place(at, big ? seen_ : cam.position, tall)
  figure.visible &&= !big && !is().hidden && !is().before
  picture(c, at, tall)
})
const seen_ = new THREE.Vector3()
useStudio.subscribe((a, b) => {
  if (a.id === b.id) return
  if (q().big) swap(false)
  had = undefined
  shown = drawnOf = ''
  ready = undefined
  // Or the scan before would stand under the new name.
  canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
  went = follow = false
  pause = 0
  due = !!a.id
  say({ t: REDUCED_MOTION ? 0 : a.id ? -1 : 0, playing: false, of: undefined })
})
// Whoever takes hold of the big picture while the visit plays in it goes on from there by hand.
for (const t of ['pointerdown', 'wheel'] as const) addEventListener(t, (e) => { if (q().big && (e.target as Element).closest?.('.glass, .views')) swap(false, true) }, { capture: true, passive: true })
// Taken hold of or chosen, a dot is what one wants to see from: the slider goes there.
useHandles.subscribe((a, b) => {
  if (a.dragging && !b.dragging) { follow = true; went = q().playing }
  else if (a.dot !== b.dot && a.key === 'path' && b.key === 'path' && !a.dragging) follow = true
})
/** A press on the drawn line: the visit goes on from there. */
export const goTo = (t: number) => say({ t })
