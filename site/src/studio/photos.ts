import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { REDUCED_MOTION } from '../config'
import { API, type Cameras, type Comment, type Note, type Shot } from './api'
import { lookFrom, seen } from './camera'
import { axes, ground, here as place, live, ndc, reach, site, stood } from './frame'
import { deep, fit, frame, fromOld, nearest as closest, pose, seat, sheet, spread, straight, toOld } from './geo'
import { first, now, tell } from './state'
import { put } from './handles/store'
import { ONLINE, show, showWay } from './world'

// The real photos, standing where the drone took them.

const frames = new THREE.Group()
/** The photo you look through. */
const big = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
big.renderOrder = 10
big.visible = false
axes.add(frames, big)

const loader = new THREE.TextureLoader()
const picture = async (id: string, name: string, w: number) => {
  const at = now().rows.find((r) => r.id === id)?.ways.at(-1)?.at ?? 0
  const map = await loader.loadAsync(`${API}photo?id=${id}&name=${encodeURIComponent(name)}&w=${w}&v=${at}`)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
/** Where a photo was taken, in the world as it is drawn. */
function stand(s: Shot) {
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  axes.matrixWorld.clone().multiply(pose(s)).decompose(position, quaternion, new THREE.Vector3())
  return { position, quaternion }
}

// ---- the frames
// Every camera is a bright frame with a dark edge, drawn over everything so that none gets lost. A line joins them in
// the order they were flown.
const ink = (color: string, linewidth: number, opacity = 1) => new LineMaterial({ color, linewidth, opacity, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
const PENS = { edge: ink('#10121c', 6, 0.85), rim: ink('#ffd23f', 2.6), far: ink('#ffd23f', 1.4, 0.75), way: ink('#ffffff', 1.6, 0.6), hot: ink('#ffffff', 5) }
let hot: LineSegments2 | undefined
let hotAt = -1
let gap = 2
let picked: number[] = []
/** Whose photos are here. */
let of: string | undefined
let small = false

function draw(points: number[], pen: LineMaterial, order: number) {
  const m = new LineSegments2(new LineSegmentsGeometry().setPositions(points), pen)
  m.renderOrder = order
  m.raycast = () => {}
  frames.add(m)
  return m
}
const rim = (i: number, k = 1) => {
  const { shots, lenses } = now()
  return frame(shots[i], lenses[shots[i].lens], deep(lenses[shots[i].lens], gap) * k)
}

export function clear() {
  drop()
  for (const m of frames.children as THREE.Mesh[]) {
    m.geometry.dispose()
    if (m instanceof LineSegments2) continue
    const paint = m.material as THREE.MeshBasicMaterial
    paint.map?.dispose()
    paint.dispose()
  }
  frames.clear()
  hot = of = undefined
  hotAt = -1
  small = false
  tell({ shots: [], lenses: {} })
}

let coming: Promise<void> = Promise.resolve()
/** Fetches the cameras of a place. Phone scans have none. */
export function hang(id: string) {
  if (of === id) return coming
  clear()
  of = id
  return (coming = (async () => {
    const r = await fetch(`${API}cameras?id=${id}`).catch(() => undefined)
    const got: Cameras | undefined = r?.ok ? await r.json().catch(() => undefined) : undefined
    if (of !== id) return
    // Without them, opening the place again asks once more.
    if (!got?.shots.length) return void (r?.ok || (of = undefined))
    tell(got)
    ;({ gap, picked } = spread(got.shots))
    const chosen = new Set(picked)
    const near = picked.flatMap((i) => rim(i))
    const rest = got.shots.flatMap((_, i) => (chosen.has(i) ? [] : rim(i, 0.3)))
    const flown = got.shots.flatMap((s, i) => (i && got.shots[i - 1].name.slice(0, 4) === s.name.slice(0, 4) ? [...got.shots[i - 1].at, ...s.at] : []))
    if (flown.length) draw(flown, PENS.way, 6)
    if (rest.length) draw(rest, PENS.far, 7)
    draw(near, PENS.edge, 8)
    draw(near, PENS.rim, 9)
    hot = draw(rim(picked[0]), PENS.hot, 10)
    hot.visible = false
  })())
}
/** The small pictures in the frames, fetched when the frames are first shown. */
function fill() {
  small = true
  const id = of!
  const { shots, lenses } = now()
  const jobs = [...picked]
  const one = async () => {
    for (let i: number | undefined; (i = jobs.shift()) !== undefined && of === id; ) {
      const s = shots[i]
      const map = await picture(id, s.name, 256).catch(() => undefined)
      if (!map) continue
      if (of !== id) return map.dispose()
      const l = lenses[s.lens]
      // Transparent only so that it is drawn after the splat.
      const m = new THREE.Mesh(sheet(l, deep(l, gap), 4), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
      m.applyMatrix4(pose(s))
      m.renderOrder = 5
      m.userData.i = i
      frames.add(m)
    }
  }
  void one()
  void one()
  void one()
}
/** Which small picture lies under the pointer. The nearest one, though they are drawn over everything. */
function under(e: PointerEvent): number | undefined {
  if (!frames.visible) return
  const ray = new THREE.Raycaster()
  ray.setFromCamera(ndc(e), site.cam!)
  return ray.intersectObjects(frames.children, false)[0]?.object.userData.i
}
/** The frame under the pointer lights up. */
export function point(e: PointerEvent, el: HTMLElement) {
  if (e.pointerType !== 'mouse' || e.buttons || !hot) return
  const i = under(e)
  if (now().camera === 'free') el.style.cursor = i === undefined ? '' : 'pointer'
  else if (i !== undefined) el.style.cursor = 'pointer'
  hot.visible = i !== undefined
  if (i === undefined || i === hotAt) return
  hotAt = i
  hot.geometry.dispose()
  hot.geometry = new LineSegmentsGeometry().setPositions(rim(i))
}

// ---- inside a photo
let from: 'visitor' | 'free' = 'free'
let far = 60
let zoom = 1
const pan = new THREE.Vector2()
/** Where the middle of the free part of the picture lies: on phones the panel covers the lower half. */
const middle = new THREE.Vector2()
let flight: { eye: THREE.Vector3; turn: THREE.Quaternion; fov: number; t: number } | undefined
let asked = 0

export async function enter(i: number) {
  const { shots, lenses, camera } = now()
  const s = shots[i]
  const { cam } = site
  const id = of
  if (!s || !cam || !id || !place()) return
  if (camera !== 'photo') {
    from = camera
    const v = seen()
    if (v) far = v.eye.distanceTo(v.look)
  }
  const mine = ++asked
  zoom = 1
  pan.set(0, 0)
  big.visible = false
  flight = { eye: ground.worldToLocal(cam.position.clone()), turn: cam.quaternion.clone(), fov: cam.fov, t: REDUCED_MOTION ? 1 : 0 }
  tell({ camera: 'photo', shot: i, blank: false, ...(camera !== 'photo' && { fade: 1 }) })
  const map = await picture(id, s.name, 2400).catch(() => undefined)
  if (mine !== asked) return map?.dispose()
  if (!map) return tell({ blank: true })
  big.geometry.dispose()
  big.geometry = sheet(lenses[s.lens], 1, 24)
  big.material.map?.dispose()
  big.material.map = map
  big.material.needsUpdate = true
  pose(s).decompose(big.position, big.quaternion, big.scale)
  big.visible = true
}
/** Lets go of the photo without moving the camera anywhere. */
export function drop() {
  asked++
  flight = undefined
  big.visible = false
  if (now().shot >= 0) tell({ shot: -1 })
}
/** Back to where you came from. Moving freely goes on from the photo. */
export function leave(to = from) {
  if (now().camera !== 'photo') return
  // Turning goes on around what is in the middle of the picture.
  const { cam } = site
  if (cam) far = reach(new THREE.Raycaster(cam.position.clone(), cam.getWorldDirection(new THREE.Vector3())), 1) ?? Math.min(far, 200)
  const s = seen(far)
  if (to === 'free' && s) return lookFrom(s.eye.toArray(), s.look.toArray())
  drop()
  tell({ camera: 'visitor' })
}
export function hop(d: number) {
  const { shot, shots } = now()
  if (shot >= 0) void enter((shot + d + shots.length) % shots.length)
}
/** The photo most like the view on screen, for enter(). */
export function nearest() {
  const s = seen()
  return s ? closest(now().shots, seat(stood(place())), s.eye, s.look) : -1
}

/** Looks through the lens of the photo. Called after the rig, in every frame. */
export function look(dt: number, cam: THREE.PerspectiveCamera) {
  const { shots, lenses, shot, fade } = now()
  const s = shots[shot]
  if (!s) return
  const { position, quaternion } = stand(s)
  const a = site.gl!.domElement.getBoundingClientRect()
  const panel = document.querySelector('.panel')?.getBoundingClientRect()
  middle.y = panel && panel.top > a.top + 1 && panel.left <= a.left ? (a.bottom - panel.top) / a.height : 0
  let k = 1
  if (flight) {
    flight.t = Math.min(1, flight.t + dt / 0.8)
    k = flight.t * flight.t * (3 - 2 * flight.t)
  }
  cam.position.copy(position)
  cam.quaternion.copy(quaternion)
  cam.fov = fit(lenses[s.lens], cam.aspect)
  if (flight) {
    cam.position.lerp(ground.localToWorld(flight.eye.clone()), 1 - k)
    cam.quaternion.slerp(flight.turn, 1 - k)
    cam.fov = flight.fov + (cam.fov - flight.fov) * k
    if (flight.t === 1) flight = undefined
  }
  big.material.opacity = fade * Math.max(0, k * 4 - 3)
  if (cam.view?.enabled) cam.clearViewOffset()
  cam.near = 0.3
  cam.far = 90000
  cam.zoom = zoom
  cam.updateProjectionMatrix()
  cam.zoom = 1
  cam.projectionMatrix.elements[8] -= pan.x
  cam.projectionMatrix.elements[9] -= pan.y + middle.y * k
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
  cam.updateMatrixWorld()
}
/** Zooms towards a point of the picture, up to twelve times. */
export function closer(at: THREE.Vector2, by: number) {
  const z = Math.min(12, Math.max(1, zoom * by))
  const to = at.clone().sub(middle)
  pan.sub(to).multiplyScalar(z / zoom).add(to)
  zoom = z
  if (z === 1) pan.set(0, 0)
}
export const slide = (d: THREE.Vector2) => void (zoom > 1 && pan.add(d))

// ---- views
const starts: Record<string, { eye: THREE.Vector3; look: THREE.Vector3 }> = {}
/** Where the drone really was, at the photo that sees most of what the others look at. Just above its own frame;
 *  further back could be inside a hill. */
export function start() {
  const { shots, lenses, id, way } = now()
  const key = `${id} ${way}`
  if (starts[key]) return starts[key]
  if (!shots.length || of !== id || !live()?.ready) return
  const n = Math.min(18, shots.length)
  const ray = new THREE.Raycaster()
  const looks = Array.from({ length: n }, (_, k) => shots[Math.floor(((k + 0.5) * shots.length) / n)]).flatMap((s) => {
    const at = stand(s)
    // A little below the middle, where the ground is rather than the sky.
    const d = new THREE.Vector3(0, -0.12, -1).normalize().applyQuaternion(at.quaternion)
    ray.set(at.position, d)
    const h = reach(ray, 2)
    return h && h < 900 ? [{ s, ...at, h, to: at.position.clone().addScaledVector(d, h) }] : []
  })
  if (!looks.length) return
  const mid = looks.map((l) => l.h).sort((a, b) => a - b)[looks.length >> 1]
  let best = looks[0]
  let top = -Infinity
  for (const l of looks) {
    const back = l.quaternion.clone().invert()
    const e = lenses[l.s.lens]
    const down = new THREE.Vector3(0, 0, -1).applyQuaternion(l.quaternion).y
    const sees = looks.filter((k) => {
      const v = k.to.clone().sub(l.position).applyQuaternion(back)
      return v.z < 0 && Math.abs(v.x / v.z) < e.w / 2 / e.fx && Math.abs(v.y / v.z) < e.h / 2 / e.fy && -v.z < mid * 4
    }).length
    const score = sees / looks.length - 0.25 * Math.abs(Math.log(l.h / mid)) - (down > -0.1 || down < -0.9 ? 0.3 : 0)
    if (score > top) {
      top = score
      best = l
    }
  }
  const up = new THREE.Vector3(0, 2.2 * deep(lenses[best.s.lens], gap), 0)
  return (starts[key] = { eye: ground.worldToLocal(best.position.clone().add(up)), look: ground.worldToLocal(best.to.clone()) })
}
/** Steps back until every camera is in the picture. */
export function everyCamera() {
  const { shots } = now()
  const v = seen()
  if (!shots.length || !v || !site.cam) return
  const box = new THREE.Box3()
  for (const s of shots) box.expandByPoint(ground.worldToLocal(stand(s).position))
  const known = start()
  if (known) box.expandByPoint(known.look)
  const ball = box.getBoundingSphere(new THREE.Sphere())
  const way = v.eye.sub(v.look).setY(0)
  if (way.lengthSq() < 1e-6) way.set(0, 0, 1)
  way.normalize().setY(0.75).normalize()
  const { aspect } = site.cam
  const half = THREE.MathUtils.degToRad((aspect < 0.8 ? 56 : 42) / 2)
  lookFrom(ball.center.clone().addScaledVector(way, (Math.max(ball.radius, 3) * 1.25) / Math.sin(half) / Math.min(1, aspect)).toArray(), ball.center.toArray())
  tell({ frames: true })
}

// ---- marks and comments
/** A press without a drag: on a frame it opens that photo, elsewhere it marks a spot. */
export function press(e: PointerEvent) {
  const { cam, gl } = site
  if (!place() || !cam || !gl) return
  const { camera, shots, shot, blind, way, mark } = now()
  // With the box open, another press moves its spot.
  const pointing = now().pointing || !!mark?.box
  // While two are judged: the left half shows A, the right half B.
  if (blind) return showWay(ndc(e).x < 0 ? blind.a : blind.b)
  // While a problem is pointed out nothing else takes the press.
  if (!pointing && first.press?.(e)) return
  if (camera !== 'photo' && !pointing) {
    const i = under(e)
    if (i !== undefined) return void enter(i)
  }
  const ray = new THREE.Raycaster()
  const c = ndc(e)
  let photo: { name: string; x: number; y: number } | undefined
  if (camera === 'photo' && big.visible) {
    ray.setFromCamera(c, cam)
    const h = ray.intersectObject(big)[0]
    if (!h?.uv && !pointing) return
    if (h?.uv) photo = { name: shots[shot].name, x: h.uv.x, y: 1 - h.uv.y }
  }
  // Leaves and thin things leave gaps, so look a little around the press as well.
  const H = gl.domElement.clientHeight
  const near = camera === 'photo' ? 1 : 0.3
  let spot: THREE.Vector3 | undefined
  for (const r of [0, 8, 24]) {
    const all: number[] = []
    for (let k = 0; k < (r ? 4 : 1); k++) {
      ray.setFromCamera(new THREE.Vector2(c.x + (Math.cos(k * 1.571) * r * 2) / H / cam.aspect, c.y + (Math.sin(k * 1.571) * r * 2) / H), cam)
      const d = reach(ray, near, !r)
      if (d !== undefined) all.push(d)
    }
    if (!all.length) continue
    ray.setFromCamera(c, cam)
    spot = ray.ray.at(all.sort((a, b) => a - b)[all.length >> 1], new THREE.Vector3())
    break
  }
  if (pointing && !spot) {
    // A hole is a problem too: then the spot is as far away as what one looks at.
    const s = seen(far)
    ray.setFromCamera(c, cam)
    spot = ray.ray.at(s ? s.eye.distanceTo(s.look) : far, new THREE.Vector3())
  }
  if (spot || photo) tell({ mark: { spot: spot && axes.worldToLocal(spot).toArray(), photo, ...(pointing && { box: true, view: sight(), way: way ?? ONLINE }) }, pointing: false })
}
/** Something is wrong with all of it: no spot, only the view. */
export const whole = () => tell({ mark: { box: true, view: sight(), way: now().way ?? ONLINE }, pointing: false })
/** What is on screen, as comments keep it. */
function sight(): Comment['view'] {
  const { id, rows } = now()
  const p = place()
  const old = rows.find((r) => r.id === id)?.transform ?? p?.transform ?? {}
  const at = seat(stood(p))
  const s = seen(far) ?? { eye: new THREE.Vector3(0, 40, 80), look: new THREE.Vector3() }
  return { from: toOld(s.eye, old, at), to: toOld(s.look, old, at) }
}

/** What a new comment needs besides its words: the view, and the spot or photo it is about. */
export function here(): Pick<Extract<Note, { text: string }>, 'view' | 'spot' | 'photo'> {
  const { mark, shot, shots } = now()
  const photo = mark?.photo ?? (!mark?.box && shot >= 0 && shots[shot] ? { name: shots[shot].name, x: 0.5, y: 0.5 } : undefined)
  return { view: mark?.view ?? sight(), ...(mark?.spot && { spot: mark.spot }), ...(photo && { photo }) }
}
/** Shows what a comment is about: its version, then its photo or its view. */
export async function openComment(c: Comment) {
  const { id, rows, way } = now()
  const row = rows.find((r) => r.id === id)
  if (!id || !row) return
  if (c.way !== (way ?? ONLINE)) {
    if (c.way === ONLINE ? place()?.studio?.published : row.ways.some((w) => w.way === c.way)) await show(c.way === ONLINE ? undefined : c.way)
  }
  if (!row.phone) await hang(id)
  const p = place()
  if (now().id !== id || !p) return
  const i = c.photo ? now().shots.findIndex((s) => s.name === c.photo!.name) : -1
  if (i >= 0) return enter(i)
  // About a part: that one is opened, with all of its handles in sight.
  if (c.part) return void (tell({ part: 'look', partOf: id, up: true }), put({ want: c.part }))
  if (!c.view) return
  const at = seat(stood(p))
  lookFrom(fromOld(c.view.from, row.transform, at).toArray(), fromOld(c.view.to, row.transform, at).toArray())
}

let board: HTMLElement | null = null
/** The numbers on the picture: children with data-n, the number of a comment or "new" for the fresh mark. */
export const pins = (root: HTMLElement | null) => void (board = root)
/** Told where the fresh mark is on the picture, so that the box can stand beside it. */
export const beside: { put?: (x: number, y: number) => void } = {}
const v3 = new THREE.Vector3()

/** Once per frame, when the camera stands. */
export function step(cam: THREE.PerspectiveCamera) {
  const { frames: on, camera, id, shots, shot, lenses, mark, rows } = now()
  frames.visible = on && camera !== 'photo' && of === id
  if (frames.visible && !small && shots.length) fill()
  if (hot && !frames.visible) hot.visible = false
  if (!board?.childElementCount) return
  const a = site.gl!.domElement.getBoundingClientRect()
  const b = board.getBoundingClientRect()
  const said = rows.find((r) => r.id === id)?.comments
  const s = camera === 'photo' ? shots[shot] : undefined
  for (const el of board.children as HTMLCollectionOf<HTMLElement>) {
    const c = el.dataset.n === 'new' ? mark : said?.find((q) => String(q.n) === el.dataset.n)
    let ok = false
    if (s && c?.photo?.name === s.name && big.visible) {
      v3.set(...straight(lenses[s.lens], c.photo.x, c.photo.y)).applyMatrix4(big.matrixWorld)
      ok = true
    } else if (c?.spot) {
      v3.set(...c.spot).applyMatrix4(axes.matrixWorld)
      ok = true
    }
    if (ok) {
      v3.project(cam)
      ok = Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1 && Math.abs(v3.z) < 1
    }
    if (el.hidden === ok) el.hidden = !ok
    if (!ok) continue
    const [x, y] = [((v3.x + 1) / 2) * a.width + a.left - b.left, ((1 - v3.y) / 2) * a.height + a.top - b.top]
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    if (el.dataset.n === 'new') beside.put?.(x, y)
  }
}
