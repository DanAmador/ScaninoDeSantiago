import * as THREE from 'three'
import { lookFrom } from '../camera'
import { shut } from '../../world/splats'
import { live, site } from '../frame'
import { type Ctx, V, beat, ctx, strip } from '../handles/look'
import { pointsOf, lookAt, me, sphere, track } from '../handles/parts'
import { ride } from '../handles/simple'
import { useHandles } from '../handles/store'
import { back } from '../move/body'
import { body, jumpTo } from '../move/move'
import * as scan from '../move/scan'
import { first, now } from '../state'
import { after } from '../world'
import { hang, leaveOut, useFront } from './front'
import { type DOMRectLike, type Glass, type Room, beside, fit, onPicture } from './overlook'

// How a scan opens: from a standpoint that shows the whole path, what it looks at, the sphere and the thing itself, in the part of the
// picture that nothing covers. At first only from the numbers, so that it stands there at once; when the scan is here, once more with its
// trees and walls. Whoever has moved meanwhile is left alone.

let wanted: { id: string; since: number; key: string; stood?: number; /** The camera has been put there. */ mine?: boolean } | undefined
const box = (s: string) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.width && r.height ? r : undefined }
/** The part of the picture between the bars and the panel, in pixels of the page. */
function free(): { all: DOMRectLike; rooms: DOMRectLike[] } {
  const g = site.gl!.domElement.getBoundingClientRect()
  const small = matchMedia('(max-width: 800px)').matches
  const [bar, panel, peek] = [box('.picture > .bar') ?? strip(), box('.panel'), box('.peek')]
  const top = Math.max(g.top + 66, box('.tools')?.bottom ?? 0)
  const end = Math.min(g.bottom, bar ? bar.top : g.bottom, small && panel ? panel.top : g.bottom)
  const all = { left: g.left, right: g.right, top, bottom: Math.max(end, top + 120) }
  return { all: g, rooms: small && peek ? [{ ...all, top: Math.min(peek.bottom, all.bottom - 100) }] : beside(all, peek) }
}
const toRoom = (r: DOMRectLike, g: DOMRectLike): Room => {
  // Handles are some pixels wide, and names stand below them.
  const [x, y] = [Math.min(44, (r.right - r.left) * 0.12), Math.min(40, (r.bottom - r.top) * 0.12)]
  const [w, h] = [g.right - g.left, g.bottom - g.top]
  return { left: ((r.left + x - g.left) / w) * 2 - 1, right: ((r.right - x - g.left) / w) * 2 - 1, top: 1 - ((r.top + y - g.top) / h) * 2, low: 1 - ((r.bottom - y - g.top) / h) * 2 }
}
/** What has to be in the picture: the way and what it looks at, the thing itself, and as much of the sphere as fits without all else becoming tiny. */
function spots(c: Ctx) {
  const [t, s] = [track(c), sphere(c)]
  const m = V(s.c)
  const way = Array.from({ length: 25 }, (_, i) => ride(t, i / 24, s.c).eye)
  const looks = pointsOf(c).map((_, i) => V(lookAt(c, i)))
  const core = [...way, ...looks]
  const at = looks[looks.length >> 1]
  // The thing itself is about as large as the lens takes in from the nearest spot of the way.
  const near = Math.min(...way.map((p) => p.distanceTo(at)))
  const r = Math.min(near * 0.36, s.r)
  const body = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => at.clone().add(new THREE.Vector3(x, y, z).multiplyScalar(r)))
  core.push(...body)
  const ring = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return new THREE.Vector3(m.x + Math.sin(a) * s.r, m.y, m.z + Math.cos(a) * s.r) })
  return { way, looks, core, ring, at, body, size: r }
}
interface Stand { eye: THREE.Vector3; look: THREE.Vector3; az: number; pitch: number; good: number; /** Only good without what stands before the path: this far around the thing itself all stays. */ room?: number }
/** How much of the thing itself is hidden from there, 0 to 1. near: metres before the eye that are left out. */
function hidden(eye: THREE.Vector3, q: ReturnType<typeof spots>, near = 0) {
  const side = new THREE.Vector3(eye.z - q.at.z, 0, q.at.x - eye.x).normalize().multiplyScalar(0.5 * q.size)
  const up = new THREE.Vector3(0, 0.5 * q.size, 0)
  const all = [q.at, q.at.clone().add(side), q.at.clone().sub(side), q.at.clone().add(up)]
  return all.reduce((n, p) => n + scan.hidden(eye, p, q.size, near), 0) / all.length
}
/** Inside of a room, or between walls: from close behind the way and a little above it, where the scan is as sharp as for visitors. From
 *  farther off one would look at the back of its walls, or stand in what floats around it. */
function within(c: Ctx, q: ReturnType<typeof spots>, own: number, glass: Glass, sure: boolean): Stand | undefined {
  const { all, rooms } = free()
  const s = sphere(c)
  const near = q.way.map((p) => p.distanceTo(q.at)).sort((a, b) => a - b)[q.way.length >> 1]
  const roof = Math.max(...q.way.map((p) => p.y))
  const list: Stand[] = []
  for (const r of rooms) {
    const room = toRoom(r, all)
    for (const by of [0, 0.2, -0.2, 0.45, -0.45, 0.75, -0.75, 1.1, -1.1, 1.5, -1.5]) for (const pitch of [0.12, 0.22, 0.34, 0.48, 0.64]) {
      const az = own + by
      const eye = fit([...q.way, q.at], az, pitch, room, glass)
      // Not under the floor. What lies higher than the way itself is a roof or a tree.
      const under = Math.min(c.high(eye.x, eye.z), roof) + 0.3 - eye.y
      if (under > 0) eye.y += under
      const seen = q.way.map((p) => onPicture(p, eye, az, pitch, glass))
      const to = onPicture(q.at, eye, az, pitch, glass)
      if (!to || seen.some((p) => !p)) continue
      // What it is about belongs in the middle, not into a corner.
      const aside = Math.hypot((to.x - (room.left + room.right) / 2) * glass.aspect, to.y - (room.low + room.top) / 2)
      const line = seen.map((p) => new THREE.Vector2(p!.x * glass.aspect, p!.y))
      const long = Math.max(...line.map((p) => p.distanceTo(line[0])))
      const off = Math.min(...q.way.map((p) => p.distanceTo(eye))) / near
      const out = Math.max(0, eye.distanceTo(V(s.c)) / s.r - 0.9)
      list.push({ eye, look: q.at, az, pitch, good: 0.35 * Math.min(long, 1) - 0.6 * aside - 2 * Math.max(0, aside - 0.45) - 1.1 * off - 2 * out - 0.5 * pitch - 0.1 * Math.abs(by) - (under > 0 ? 1 : 0) })
    }
  }
  if (sure) for (const p of list) {
    const to = [q.at, q.at.clone().lerp(p.eye, 0.25), ...q.way.filter((_, i) => i % 8 === 0)]
    p.good -= (1.5 * to.filter((v) => scan.wall(p.eye, v)).length) / to.length + 1.5 * Math.min(1.5, scan.tight(p.eye)) + (scan.wall(p.eye, p.eye) ? 2 : 0)
  }
  list.sort((x, y) => y.good - x.good)
  return list[0] && aimed(list[0])
}
/** From close behind the way, on the side the visitors look from, and without what stands before it. For scans of which one sees nothing but
 *  what stands in front, or a blur, from anywhere the whole way can be seen. */
function past(c: Ctx, q: ReturnType<typeof spots>, own: number, glass: Glass): Stand | undefined {
  const { all, rooms } = free()
  const near = q.way.map((p) => p.distanceTo(q.at)).sort((a, b) => a - b)[q.way.length >> 1]
  // Where the pilgrim stood is taken in too where that is not far off, so that this mark can be dragged at once like the others.
  const own_ = me(c)
  const him = own_ && V(own_.at)
  const list: Stand[] = []
  for (const r of rooms) for (const too of him && him.distanceTo(q.at) < 2.5 * near ? [[him], []] : [[]]) {
    const room = toRoom(r, all)
    for (const by of [0, 0.15, -0.15, 0.35, -0.35, 0.6, -0.6, 0.9, -0.9]) for (const pitch of [0.16, 0.24, 0.32, 0.42, 0.54]) {
      const az = own + by
      const eye = fit([...q.way, ...q.body, ...too], az, pitch, room, glass)
      const under = c.high(eye.x, eye.z) + 0.3 - eye.y
      if (under > 0) eye.y += under
      const seen = q.way.map((p) => onPicture(p, eye, az, pitch, glass))
      const to = onPicture(q.at, eye, az, pitch, glass)
      if (!to || seen.some((p) => !p)) continue
      const flat = (p: THREE.Vector2) => new THREE.Vector2(p.x * glass.aspect, p.y)
      const [a, line] = [flat(to), seen.map((p) => flat(p!))]
      const long = Math.max(...line.map((p) => p.distanceTo(line[0])))
      const apart = Math.min(...line.map((p) => p.distanceTo(a)))
      // What it is about belongs in the middle, not to the edge.
      const aside = Math.hypot((to.x - (room.left + room.right) / 2) * glass.aspect, to.y - (room.low + room.top) / 2)
      // All of the way stays, and the thing itself with some room around it.
      const far = eye.distanceTo(q.at)
      const stays = 0.92 * Math.min(...q.way.map((p) => p.distanceTo(eye)), far - 1.3 * q.size)
      // The nearer, the larger is the thing itself. Seen from as low as the visitors do, it is as sharp as for them.
      list.push({ eye, look: q.at, az, pitch, room: far - stays, good: 0.35 * Math.min(long, 1) + 0.5 * Math.min(apart, 0.4) - 0.3 * aside - 2 * Math.max(0, aside - 0.45) - (0.12 * far) / near - 0.8 * Math.max(0, pitch - 0.24) - 0.2 * Math.abs(by) + (too.length ? 0.1 : 0) - (under > 0 ? 1 : 0) })
    }
  }
  for (const s of list.sort((x, y) => y.good - x.good).slice(0, 24)) s.good -= 1.5 * hidden(s.eye, q, s.eye.distanceTo(q.at) - s.room!)
  return list.slice(0, 24).sort((x, y) => y.good - x.good)[0]
}
/** Where to stand. sure: the scan is here, so what stands in the way counts too. */
export function best(c: Ctx, sure = scan.ready()): Stand | undefined {
  const s = open(c, sure)
  if (!s || !sure || c.drone) return s
  const q = spots(c)
  const covered = hidden(s.eye, q)
  if (covered < COVERED) return s
  const { cam } = site
  const near = past(c, q, Math.atan2(q.way[12].x - q.at.x, q.way[12].z - q.at.z), { half: Math.tan(THREE.MathUtils.degToRad(cam!.fov / 2)), aspect: cam!.aspect })
  return near && hidden(near.eye, q, near.eye.distanceTo(q.at) - near.room!) < covered - 0.2 ? aimed(near) : s
}
/** From this share on the thing itself counts as not seen. */
const COVERED = 0.5
/** The side the visitors look from. */
function facing(q: ReturnType<typeof spots>) {
  const mean = q.way.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(q.way.length).sub(q.at)
  return Math.hypot(mean.x, mean.z) > 0.15 * q.way[0].distanceTo(q.at) ? Math.atan2(mean.x, mean.z) : Math.atan2(q.way[0].x - q.at.x, q.way[0].z - q.at.z)
}
/** With all that stands there, sure or not. */
function open(c: Ctx, sure = scan.ready(), inside = c.e.scene?.setting === 'indoor' || shut(c.p)): Stand | undefined {
  const { cam, gl } = site
  if (!cam || !gl) return
  const q = spots(c)
  const glass: Glass = { half: Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), aspect: cam.aspect }
  const { all, rooms } = free()
  // Behind the way, so that it lies before the thing it looks at.
  const own = facing(q)
  if (inside) return within(c, q, own, glass, sure)
  const list: Stand[] = []
  for (const r of rooms) {
    const room = toRoom(r, all)
    const [w, h] = [(room.right - room.left) * glass.aspect, room.top - room.low]
    for (const by of [0.5, -0.5, 0.25, -0.25, 0.8, -0.8, 1.15, -1.15, 0, 1.6, -1.6]) for (const pitch of [0.38, 0.52, 0.68, 0.86, 1.08]) {
      const az = own + by
      const b = back(az, pitch)
      let eye = fit(q.core, az, pitch, room, glass)
      const wide = fit([...q.core, ...q.ring], az, pitch, room, glass)
      // All of the sphere, or part of it where that would make the way tiny.
      const [d0, d1] = [eye.clone().sub(q.at).dot(b), wide.clone().sub(q.at).dot(b)]
      eye = d1 <= d0 * 1.5 ? wide : eye.lerp(wide, (0.5 * d0) / Math.max(d1 - d0, 1e-6))
      // Never lower than the ground there. From higher up it is seen from steeper above, which is only for want of anything better.
      const under = c.high(eye.x, eye.z) + Math.max(0.5, 0.05 * d0) - eye.y
      if (under > 0) eye.y += under
      const seen = q.way.map((p) => onPicture(p, eye, az, pitch, glass))
      const to = onPicture(q.at, eye, az, pitch, glass)
      if (!to || seen.some((p) => !p)) continue
      const flat = (p: THREE.Vector2) => new THREE.Vector2(p.x * glass.aspect, p.y)
      const [a, line] = [flat(to), seen.map((p) => flat(p!))]
      const long = Math.max(...line.map((p) => p.distanceTo(line[0])), line[0].distanceTo(line[line.length - 1]))
      const apart = Math.min(...line.map((p) => p.distanceTo(a)))
      // A long line, well away from what it looks at, in a large room, from not too high up.
      list.push({ eye, look: q.at, az, pitch, good: long + 0.7 * Math.min(apart, 0.7) + 0.12 * Math.min(w, h) - 0.45 * Math.abs(pitch - 0.52) - 0.05 * Math.abs(by) - (under > 0 ? 1.5 : 0) })
    }
  }
  list.sort((x, y) => y.good - x.good)
  if (!sure || !list.length) return list[0] && aimed(list[0])
  // What stands in the way is dear to find out: only for the best of them.
  const over = (a: THREE.Vector3, b: THREE.Vector3) => { for (let i = 1; i < 9; i++) { const p = a.clone().lerp(b, i / 10); if (p.y < c.high(p.x, p.z) - 0.3) return true } return false }
  for (const s of list.slice(0, 16)) {
    const look = [...q.way.filter((_, i) => i % 6 === 0), q.at.clone().addScaledVector(back(s.az, s.pitch), 0.3 * Math.min(...q.way.map((p) => p.distanceTo(q.at))))]
    const hidden = look.filter((p) => scan.wall(s.eye, p) || over(s.eye, p)).length / look.length
    s.good -= 1.1 * hidden + 1.2 * Math.min(1.5, scan.tight(s.eye)) + (scan.wall(s.eye, s.eye) ? 2 : 0)
  }
  return aimed(list.slice(0, 16).sort((x, y) => y.good - x.good)[0])
}
/** The spot straight ahead at the distance of what is looked at: the camera turns about it, and its direction stays as worked out. */
function aimed(s: Stand): Stand {
  const b = back(s.az, s.pitch)
  return { ...s, look: s.eye.clone().addScaledVector(b, -Math.max(0.5, s.eye.clone().sub(s.look).dot(b))) }
}
/** All of it once more, for whoever has moved away. */
export function overview() {
  const c = ctx()
  const s = c && best(c)
  if (!s) return
  jumpTo(s.eye, s.look)
  before(c, s)
}
first.home = overview
/** What stands before the path is not drawn, where it has to be so. */
const before = (c: Ctx, s: Stand) => leaveOut(s.room === undefined ? undefined : { id: c.id, at: spots(c).at, room: s.room })
const done = () => void (wanted = undefined)
/** Opened just now: as soon as something is known of it, one stands there. */
first.open = (id) => {
  wanted = { id, since: performance.now(), key: '' }
  step()
}
export const opening = () => !!wanted
function step() {
  hang()
  if (!wanted) return
  const { id, screen, camera, blind } = now()
  if (id !== wanted.id || screen !== 'place' || camera === 'photo' || blind || performance.now() - wanted.since > 60000) return done()
  // Somebody else has taken the camera meanwhile.
  if (wanted.mine && (camera !== 'free' || useHandles.getState().dragging)) return done()
  const c = ctx()
  if (!c) return
  const l = live()
  const sure = !!l?.ready && l.land > 0.98 && scan.ready()
  const { all, rooms } = free()
  const key = [sure, beat(), all.left, all.right, all.bottom, site.cam!.fov.toFixed(1), ...rooms.flatMap((r) => [r.left, r.right, r.top, r.bottom].map(Math.round)), sphere(c).r, ...pointsOf(c).flat()].join()
  if (l?.ready && !wanted.stood) wanted.stood = performance.now()
  if (key === wanted.key) return
  const s = best(c, sure)
  if (s) {
    // Before the scan is there nobody sees it jump. After that it glides, and only for a better place.
    const late = wanted.stood && performance.now() - wanted.stood > 500
    if (late) { if (s.eye.distanceTo(body.bound().at) > 0.12 * s.eye.distanceTo(s.look)) body.flyTo(s.eye, s.look) }
    else lookFrom(s.eye.toArray(), s.look.toArray())
    wanted.mine = true
    before(c, s)
  }
  wanted.key = key
  if (sure && s) done()
}
after.add(step)
// The hand on the picture ends it.
for (const t of ['pointerdown', 'wheel'] as const) addEventListener(t, (e) => { if (wanted && (e.target as Element).closest?.('.glass, .views, .hands')) done() }, { capture: true, passive: true })
addEventListener('keydown', (e) => { if (wanted && /^(Arrow|Key[WASDF])/.test(e.code) && (e.target as Element) === document.body) done() }, true)
Object.assign(window, { opening: { best, open, spots, hidden, front: useFront } })
