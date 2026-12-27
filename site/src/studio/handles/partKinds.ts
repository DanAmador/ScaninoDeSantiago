import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import { ndc, site } from '../frame'
import * as scan from '../move/scan'
import { change } from './history'
import { type Grip, type Ray, type Seg, add, along, flat, kind, nearest, ring, side } from './kinds'
import { type Ctx, V, ctx } from './look'
import { MOST, addPoint, fog, dropPoint, lookAt, me, moveLook, movePoint, pointsOf, putSphere, setFog, setMe, setSphere, sphere, track } from './parts'
import { ride } from './simple'
import { is, put } from './store'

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
const N = 96
function line(c: Ctx, e = c.e) {
  const [t, mid] = [track(c, e), sphere(c, e).c]
  return Array.from({ length: N + 1 }, (_, i) => ride(t, i / N, mid).eye)
}
/** Which stretch of the way this spot lies on: that between dot i and the next. */
function stretch(c: Ctx, k: number, pts: THREE.Vector3[]) {
  let i = 0
  const dots = pointsOf(c)
  for (let j = 1; j < dots.length - 1; j++) {
    const p = V(dots[j])
    let near = 0
    pts.forEach((q, n) => { if (q.distanceTo(p) < pts[near].distanceTo(p)) near = n })
    if (k > near) i = j
  }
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
  const i = stretch(c, k, pts)
  change(c.id, addPoint(c, i, pts[k]))
  put({ dot: i + 1, aim: false, at: undefined })
}
/** In the middle of the longest stretch, for the button. */
export function addDot(c: Ctx) {
  const pts = line(c)
  const long = pointsOf(c).slice(1).map((p, i) => V(p).distanceTo(V(pointsOf(c)[i])))
  const i = long.indexOf(Math.max(...long))
  const own = pts.map((_, k) => k).filter((k) => k > 0 && k < N && stretch(c, k, pts) === i)
  change(c.id, addPoint(c, i, pts[own[own.length >> 1] ?? N >> 1]))
  put({ dot: i + 1, aim: false })
}
/** The chosen dot, if there still is one with that number. */
export const dotOf = (c: Ctx) => Math.min(is().dot, pointsOf(c).length - 1)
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
      for (const k of [0.17, 0.5, 0.83]) {
        const i = Math.round(k * N)
        const f = pts[i + 1].clone().sub(pts[i - 1]).normalize()
        const s = new THREE.Vector3().crossVectors(f, UP).normalize().multiplyScalar(long * 0.018)
        const back = pts[i].clone().addScaledVector(f, -long * 0.03)
        out.push({ pts: [back.clone().add(s), pts[i], back.clone().sub(s)] })
      }
      const i = dotOf(c)
      const [eye, look] = [V(pointsOf(c)[i]), V(lookAt(c, i))]
      return [...out, { pts: [eye, look] }]
    },
    calm: {
      // The line itself is as strong as ever: everything else is about it.
      lines: (c) => kind('path')!.lines!(c, c.e).slice(0, -1),
      grips: (c) => kind('path')!.grips!(c).map((g) => ({ ...g, picked: undefined, ...(g.id === 'look' && { word: undefined }) })),
    },
    faint: (c) => pointsOf(c).map((p, i) => ({ pts: [V(p), V(lookAt(c, i))] })),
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
        { id: 'look', at: V(lookAt(c, i)), icon: 'eye', form: 'diamond', name: 'What it looks at', word: 'Looks here', picked: is().aim, hold: () => put({ aim: true }), drag: ({ ray }) => { const b = slide(V(lookAt(c, i)), ray); return b && b.distanceTo(V(pts[i])) > 0.2 ? moveLook(c, i, b) : undefined } },
      ]
    },
    presses: (c) => {
      const i = dotOf(c)
      const n = pointsOf(c).length
      const { at } = is()
      const here = at === undefined || n - 2 >= MOST ? [] : [{ id: 'here', at: line(c)[Math.round(at * N)].clone(), icon: 'dot' as const, name: '+ Dot here', go: () => dotAt(c, at) }]
      return i > 0 && i < n - 1 && !is().aim && !here.length ? [{ id: 'drop', at: V(pointsOf(c)[i]), icon: 'bin', name: 'Remove this dot', go: () => { change(c.id, dropPoint(c, i)); put({ dot: i - 1 }) } }] : here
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
