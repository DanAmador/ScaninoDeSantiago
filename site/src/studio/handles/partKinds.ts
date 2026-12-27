import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import { ndc, site } from '../frame'
import * as scan from '../move/scan'
import { change } from './history'
import { type Grip, type Press, type Ray, type Seg, add, along, flat, kind, nearest, ring, side } from './kinds'
import { type Ctx, V, ahead, ctx } from './look'
import { MOST, addPoint, allowed, assign, dropTarget, fog, dropPoint, lookAt, me, moveTarget, movePoint, pointsOf, putSphere, setFog, setMe, setSphere, sphere, targetOf, targets, track } from './parts'
import { leads, ride, sharesOf } from './simple'
import { type Target, NEAR, away, letter, tint } from './targets'
import { is, put } from './store'
import { visible } from '../path/around'

// Sphere, path, "Where I was" and fog in the scene. Water has its own in water.ts.

const UP = new THREE.Vector3(0, 1, 0)
const beside = () => new THREE.Vector3(Math.sin(side.az + Math.PI / 2), 0, Math.cos(side.az + Math.PI / 2))
/** Where a spot goes that is dragged: seen from above it slides level, seen from the side also up and down. Both with one handle. */
export function slide(at: THREE.Vector3, ray: Ray) {
  const { d: mid } = scan.ray(0, 0)
  if (mid.y < -0.42) return flat(ray, at.y)
  const n = mid.setY(0).normalize()
  const t = at.clone().sub(ray.o).dot(n) / ray.d.dot(n)
  return t > 0 && t < 4000 ? ray.o.clone().addScaledVector(ray.d, t) : undefined
}

/** From no fog to all of it: behind what is looked at, seen from where the path stands, and as wide as half the way there. */
function rule(c: Ctx) {
  const t = track(c)
  const [eye, look] = [ride(t, 0.5, sphere(c).c).eye, V(lookAt(c, pointsOf(c).length >> 1))]
  const away = look.clone().sub(eye).setY(0)
  const far = Math.max(1, away.length())
  if (away.lengthSq() < 1e-4) away.set(0, 0, -1)
  away.normalize()
  const m = look.clone().addScaledVector(away, Math.min(far * 0.7, sphere(c).r))
  m.y = c.high(m.x, m.z) + far * 0.12
  const n = beside().multiplyScalar(far * 0.22)
  const [a, b] = [m.clone().sub(n), m.clone().add(n)]
  return { a, b, at: a.clone().lerp(b, fog(c.e)) }
}
/** The line of the way, and which dot each piece of it follows. */
const N = 240
function line(c: Ctx, e = c.e) {
  const [t, mid] = [track(c, e), sphere(c, e).c]
  return Array.from({ length: N + 1 }, (_, i) => ride(t, i / N, mid).eye)
}
/** Which stretch of the way this spot lies on: that between dot i and the next. */
function stretch(c: Ctx, k: number) {
  const l = sharesOf(track(c), sphere(c).c)
  let i = 0
  while (i < l.length - 2 && k / N > l[i + 1]) i++
  return i
}
/** Where on the line a press fell, as a share of the way. Undefined: beside it. */
export function onLine(e: PointerEvent): number | undefined {
  const c = ctx()
  if (!c) return
  const pts = line(c)
  const k = nearest(pts, ndc(e))
  if (k < 0) return
  const v = scan.world(pts[k]).project(site.cam!)
  const p = ndc(e)
  const { width, height } = site.gl!.domElement.getBoundingClientRect()
  return Math.hypot(((v.x - p.x) * width) / 2, ((v.y - p.y) * height) / 2) > (e.pointerType === 'mouse' ? 16 : 30) ? undefined : k / N
}
/** A new dot at this share of the way. */
export function dotAt(c: Ctx, share: number) {
  const pts = line(c)
  const k = Math.min(N - 1, Math.max(1, Math.round(share * N)))
  const i = stretch(c, k)
  change(c.id, addPoint(c, i, pts[k]))
  put({ dot: i + 1, aim: false, at: undefined })
}
/** In the middle of the longest stretch, for the button. */
export function addDot(c: Ctx) {
  const pts = line(c)
  const long = pointsOf(c).slice(1).map((p, i) => V(p).distanceTo(V(pointsOf(c)[i])))
  const i = long.indexOf(Math.max(...long))
  const own = pts.map((_, k) => k).filter((k) => k > 0 && k < N && stretch(c, k) === i)
  change(c.id, addPoint(c, i, pts[own[own.length >> 1] ?? N >> 1]))
  put({ dot: i + 1, aim: false })
}
/** The chosen dot, if there still is one with that number. */
export const dotOf = (c: Ctx) => Math.min(is().dot, pointsOf(c).length - 1)
// ---- what the dots look at
/** What was refused, for the panel. */
const close = (i: number, n: number, t: Target) => `${dotName(i, n)} stands in ${letter(t)}. It has to be ${NEAR * 100} cm away.`
/** The chosen dot looks at this target from now on. Says why not, and when nothing is left that looks at the one before. */
export function look(c: Ctx, i: number, t: Target) {
  const was = targetOf(c, i)
  const part = assign(c, i, t.at)
  put({ placing: undefined, aim: false, note: undefined })
  if (!part) return put({ note: { text: close(i, pointsOf(c).length, t) } })
  change(c.id, part)
  if (was.key !== t.key && was.dots.length === 1) put({ note: { text: `${letter(was)} is gone: only ${lower(dotName(i, pointsOf(c).length))} looked at it.`, undo: true } })
}
const lower = (s: string) => s.replace('Dot', 'dot')
/** Metres: how near the way comes to a target between two dots that both stand further away. There the picture whirls round. */
export function crossing(c: Ctx): { t: Target; dots: [number, number]; none: boolean } | undefined {
  const all = targets(c)
  if (all.length < 2) return
  const [pts, l, way, mid] = [pointsOf(c), sharesOf(track(c), sphere(c).c), track(c), sphere(c).c]
  for (const t of all) {
    const least = Math.min(...pts.map((p) => away(p, t.at)))
    for (let k = 0; k <= N; k++) {
      if (ride(way, k / N, mid).eye.distanceTo(V(t.at)) > Math.min(0.5, 0.6 * least)) continue
      let i = 0
      while (i < l.length - 2 && k / N > l[i + 1]) i++
      return { t, dots: [i, i + 1], none: !leads(way, mid) }
    }
  }
}
/** Whoever walks by never gets to see what lies there. */
export const hidden = (c: Ctx, t: Target) => !visible(c, t.at)
/** A new target for this dot: what lies in the middle of the picture, or beside what is there already. The next press on the scan puts it elsewhere. */
export function newTarget(c: Ctx, i: number) {
  const eye = V(pointsOf(c)[i])
  const all = targets(c)
  const from = V(targetOf(c, i, all).at)
  const far = Math.max(0.6, eye.distanceTo(from))
  const free = (p: THREE.Vector3) => p.distanceTo(eye) > 0.4 * far && allowed(c, [i], p.toArray() as Vec3) && all.every((t) => away(t.at, p.toArray() as Vec3) > 0.12 * far)
  const mid = ahead()
  // What it looked at so far, as seen from the big picture: a step to its right, or to its left.
  const step = beside().multiplyScalar(0.4 * far)
  // Not up into a tree or a lamp, where the dot would see nothing but sky.
  const level = (p: THREE.Vector3) => Math.abs(p.y - eye.y) < 0.6 * Math.hypot(p.x - eye.x, p.z - eye.z)
  const spots = [...(mid && level(mid) && mid.distanceTo(from) < Math.max(3 * far, 2 * c.size) ? [mid] : []), from.clone().add(step), from.clone().sub(step), from.clone().addScaledVector(step, 2)]
  const p = spots.find(free) ?? spots[spots.length - 1]
  const part = assign(c, i, p.toArray() as Vec3)
  if (!part) return
  change(c.id, part)
  put({ dot: i, aim: true, placing: 'new', note: undefined })
}
export function removeTarget(c: Ctx, t: Target) {
  const part = dropTarget(c, t)
  put({ placing: undefined, aim: false, note: part ? undefined : { text: `The dots of ${letter(t)} stand too near to the other targets. Move them first.` } })
  if (part) change(c.id, part)
}
/** A press on the scan while a target waits for its place. True: it was meant for that. */
export function placed(e: PointerEvent) {
  const c = ctx()
  if (!is().placing || !c) return false
  const t = targetOf(c, dotOf(c))
  const p = scan.spot(ndc(e))
  // Beside the scan there is nothing to look at: it goes on waiting, and says so.
  const there = p && p.distanceTo(c.mid) < c.size * 8
  const part = there ? moveTarget(c, t.dots, p) : undefined
  if (part) { change(c.id, part); put({ placing: undefined, note: undefined }) }
  else put({ note: { text: there ? `Too near to a dot that looks at ${letter(t)}. Press further away.` : 'Nothing of the scan there. Press on the scan.' } })
  return true
}
/** "In, 1 and 2 look at it" */
export function whoLooks(t: Target, n: number) {
  const l = t.dots.map((i) => (i === 0 ? 'In' : i === n - 1 ? 'Out' : String(i)))
  return l.length === n ? 'all dots look at it' : `${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]} look` : `${l[0] === 'In' || l[0] === 'Out' ? l[0] : `dot ${l[0]}`} looks`} at it`
}
export const dotName = (i: number, n: number) => (i === 0 ? 'In' : i === n - 1 ? 'Out' : `Dot ${i}`)

const level = (m: THREE.Vector3, y: number, r: number): Seg => ({ loop: true, pts: Array.from({ length: 72 }, (_, i) => new THREE.Vector3(m.x + Math.cos((i / 36) * Math.PI) * r, y, m.z + Math.sin((i / 36) * Math.PI) * r)) })
add(
  {
    key: 'sphere',
    spot: (c) => V(sphere(c).c),
    lines: (c, e) => {
      const s = sphere(c, e)
      const m = V(s.c)
      const turn = (f: (a: number) => number[]): Seg => ({ loop: true, pts: Array.from({ length: 72 }, (_, i) => V(f((i / 72) * Math.PI * 2)).multiplyScalar(s.r).add(m)) })
      // Indoors and close by, boats and tables would bend it.
      const drop = m.y - c.high(m.x, m.z)
      const foot = s.r ** 2 - drop ** 2
      // Where it meets the ground, and once round its waist where that is somewhere else.
      return [...(foot > 0 ? [c.drone ? ring(c, m.x, m.z, Math.sqrt(foot), 128) : level(m, m.y - drop, Math.sqrt(foot))] : []), ...(Math.abs(drop) > s.r * 0.12 ? [turn((a) => [Math.cos(a), 0, Math.sin(a)])] : [])]
    },
    calm: {
      lines: (c) => { const s = sphere(c); const m = V(s.c); const drop = m.y - c.high(m.x, m.z); const foot = s.r ** 2 - drop ** 2; return [foot > 0 ? (c.drone ? ring(c, m.x, m.z, Math.sqrt(foot), 128) : level(m, m.y - drop, Math.sqrt(foot))) : level(m, m.y, s.r)] },
      grips: (c) => kind('sphere')!.grips!(c).filter((g) => g.id !== 'height').map((g) => ({ ...g, word: g.id === 'edge' ? 'Sphere' : undefined })),
    },
    grips: (c) => {
      const s = sphere(c)
      const m = V(s.c)
      const n = new THREE.Vector3(Math.sin(side.az + Math.PI / 2 + side.rim), 0, Math.cos(side.az + Math.PI / 2 + side.rim))
      return [
        { id: 'middle', at: m, icon: 'move', form: 'round', name: 'Move the sphere', word: 'Middle', drag: ({ ray }) => { const p = slide(m, ray); return p && putSphere(c, p.toArray() as Vec3) } },
        // Seen from above, up and down is hardly a way on the picture. The slider stays.
        ...(side.steep ? [] : [{ id: 'height', at: m.clone().addScaledVector(UP, s.r * 0.5), icon: 'up', form: 'diamond', name: 'Move the sphere up or down', word: 'Up, down', drag: ({ c, e0, ray, from }) => { const was = sphere(c, e0).c; const [a, b] = [along(from, V(was), UP), along(ray, V(was), UP)]; return a === undefined || b === undefined ? undefined : putSphere(c, [was[0], was[1] + b - a, was[2]]) } } satisfies Grip]),
        { id: 'edge', at: m.clone().addScaledVector(n, s.r), icon: 'across', form: 'square', name: 'Sphere larger or smaller', word: 'Edge', drag: ({ ray }) => { const t = along(ray, m, n); return t === undefined ? undefined : setSphere(c, { r: Math.abs(t) }) } },
      ]
    },
  },
  {
    key: 'path',
    spot: (c) => V(pointsOf(c)[0]),
    lines: (c, e) => {
      const pts = line(c, e)
      if (e !== c.e) return [{ pts }]
      const long = pts.reduce((a, p, i) => a + (i ? p.distanceTo(pts[i - 1]) : 0), 0)
      const out: Seg[] = [{ pts }]
      // Which way it goes.
      let gone = 0
      const marks = [0.17, 0.5, 0.83]
      for (let i = 1; i < N; i++) {
        gone += pts[i].distanceTo(pts[i - 1])
        // By how far it has gone, not by its pace: where the head turns, the eye hardly moves.
        if (!marks.length || gone < marks[0] * long) continue
        marks.shift()
        const f = pts[Math.min(N, i + 2)].clone().sub(pts[Math.max(0, i - 3)]).normalize()
        const s = new THREE.Vector3().crossVectors(f, UP).normalize().multiplyScalar(long * 0.018)
        const back = pts[i].clone().addScaledVector(f, -long * 0.03)
        out.push({ pts: [back.clone().add(s), pts[i], back.clone().sub(s)] })
      }
      const i = dotOf(c)
      const t = targetOf(c, i)
      return [...out, { pts: [V(pointsOf(c)[i]), V(t.at)], tint: tint(t) }]
    },
    calm: {
      // The line itself is as strong as ever: everything else is about it.
      lines: (c) => kind('path')!.lines!(c, c.e).slice(0, -1),
      grips: (c) => kind('path')!.grips!(c).map((g) => ({ ...g, picked: undefined, ...(g.letter && { word: undefined }) })),
    },
    // Every dot and what it looks at.
    faint: (c) => { const pts = pointsOf(c); return targets(c).flatMap((t) => t.dots.map((i) => ({ pts: [V(pts[i]), V(t.at)], tint: tint(t) }))) },
    grips: (c) => {
      const pts = pointsOf(c)
      const i = dotOf(c)
      const last = pts.length - 1
      return [
        ...pts.map((p, k): Grip => ({
          id: 'dot' + k, at: V(p), icon: k === 0 ? 'in' : k === last ? 'out' : 'dot', form: k === 0 ? 'in' : k === last ? 'square' : 'round', name: `${dotName(k, pts.length)}: drag it`, word: k === 0 ? 'In' : k === last ? 'Out' : String(k),
          picked: k === i && !is().aim, hold: () => put({ dot: k, aim: false }),
          drag: ({ ray }) => { const b = slide(V(p), ray); return b && b.distanceTo(V(lookAt(c, k))) > 0.2 ? movePoint(c, k, b) : undefined },
        })),
        ...targets(c).map((t, _, all): Grip => ({
          // The first keeps the name it had when there was only one.
          id: t.key ? 'look' + letter(t) : 'look', at: V(t.at), icon: 'eye', form: 'diamond', letter: letter(t), tint: tint(t),
          name: `Target ${letter(t)}, ${whoLooks(t, pts.length)}: drag it`, word: hidden(c, t) ? 'Not seen by visitors' : all.length > 1 ? undefined : 'Looks here', picked: is().aim && t.dots.includes(i),
          // The visit shows it from a dot that looks at it.
          hold: () => put({ aim: true, placing: undefined, ...(!t.dots.includes(i) && { dot: t.dots[0] }) }),
          // On its way it may run over another one: it never stops right on it, or the two would be one from then on.
          drag: ({ ray }) => { const b = slide(V(t.at), ray); return b && !all.some((q) => q.key !== t.key && away(q.at, b.toArray() as Vec3) < 0.05) ? moveTarget(c, t.dots, b) : undefined },
        })),
      ]
    },
    presses: (c) => {
      const i = dotOf(c)
      const n = pointsOf(c).length
      const { at } = is()
      const here = at === undefined || n - 2 >= MOST ? [] : [{ id: 'here', at: line(c)[Math.round(at * N)].clone(), icon: 'dot' as const, name: '+ Dot here', go: () => dotAt(c, at) }]
      if (is().aim || here.length) return here
      // Beside the chosen dot: what else it could look at, and away with it.
      const at_ = V(pointsOf(c)[i])
      const who = dotName(i, n)
      return [
        ...targets(c).filter((t) => !t.dots.includes(i)).slice(0, 5).map((t): Press => ({ id: 'to' + letter(t), at: at_, icon: 'eye', letter: letter(t), tint: tint(t), name: `${who} looks at ${letter(t)}`, go: () => void look(c, i, t) })),
        { id: 'new', at: at_, icon: 'aim', name: `New target for ${who}`, go: () => newTarget(c, i) },
        ...(i > 0 && i < n - 1 ? [{ id: 'drop', at: at_, icon: 'bin' as const, name: 'Remove this dot', go: () => { change(c.id, dropPoint(c, i)); put({ dot: i - 1 }) } }] : []),
      ]
    },
  },
  {
    key: 'me',
    spot: (c) => { const m = me(c); return m && V(m.at) },
    lines: (c, e) => {
      const m = me(c, e)
      if (!m) return []
      const p = V(m.at)
      const g = c.high(p.x, p.z)
      // The less sure, the wider the ring.
      const r = Math.max(c.size * 0.012, 0.25) + (1 - m.sure) * c.size * 0.16
      return [ring(c, p.x, p.z, r, 48), ...(Math.abs(p.y - g) > 0.1 ? [{ pts: [p, p.clone().setY(g)] }] : [])]
    },
    calm: {
      lines: (c) => { const m = me(c); return m ? [ring(c, m.at[0], m.at[2], Math.max(c.size * 0.012, 0.25), 32)] : [] },
      grips: (c) => kind('me')!.grips!(c).map((g) => ({ ...g, word: 'You' })),
    },
    grips: (c) => { const m = me(c); return m ? [{ id: 'pin', at: V(m.at), icon: 'person', form: 'pin', name: 'Where you were', word: 'I was here', drag: ({ px, ray }) => { const b = scan.spot(px) ?? flat(ray, m.at[1]); return b && b.length() < c.size * 8 ? setMe(c, b) : undefined } }] : [] },
  },
  {
    // It has no place of its own: a small rule on the far side, where it lies, with a knob.
    key: 'fog',
    spot: (c) => rule(c).at,
    lines: (c) => { const { a, b } = rule(c); return [{ pts: [a, b] }] },
    calm: { lines: (c) => { const { a, b } = rule(c); return [{ pts: [a, b] }] }, grips: (c) => kind('fog')!.grips!(c) },
    grips: (c) => { const { a, b, at } = rule(c); const f = fog(c.e); return [{ id: 'much', at, icon: 'fog', form: 'round', name: 'More or less fog', word: f ? `Fog ${Math.round(f * 100)}%` : 'No fog', drag: ({ ray, c }) => { const n = b.clone().sub(a); const l = n.length(); const t = along(ray, a, n.normalize()); return t === undefined ? undefined : setFog(Math.min(1, Math.max(0, t / l))) } }] },
  },
)
