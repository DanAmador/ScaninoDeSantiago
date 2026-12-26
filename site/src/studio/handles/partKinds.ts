import * as THREE from 'three'
import type { Vec3 } from '../../journey'
import { ndc, site } from '../frame'
import * as scan from '../move/scan'
import { change } from './history'
import { type Grip, type Ray, type Seg, add, along, flat, nearest, ring, side } from './kinds'
import { type Ctx, V, ctx } from './look'
import { MOST, addPoint, dropPoint, lookAt, me, moveLook, movePoint, pointsOf, setMe, setSphere, sphere, track } from './parts'
import { ride } from './simple'
import { is, put } from './store'

// Sphere, path and "Where I was" in the scene. Water has its own in water.ts, fog has none.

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
/** A press on the line makes a dot there. True when it was one. */
export function pressLine(e: PointerEvent) {
  const c = ctx()
  if (!c || (track(c).via?.length ?? 0) >= MOST) return false
  const pts = line(c)
  const k = nearest(pts, ndc(e))
  if (k <= 0 || k >= N) return false
  const v = scan.world(pts[k]).project(site.cam!)
  const p = ndc(e)
  const { width, height } = site.gl!.domElement.getBoundingClientRect()
  if (Math.hypot(((v.x - p.x) * width) / 2, ((v.y - p.y) * height) / 2) > (e.pointerType === 'mouse' ? 16 : 30)) return false
  const i = stretch(c, k, pts)
  change(c.id, addPoint(c, i, pts[k]))
  put({ dot: i + 1, aim: false })
  return true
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
    grips: (c) => {
      const s = sphere(c)
      const m = V(s.c)
      const n = beside()
      return [
        { id: 'middle', at: m, icon: 'move', form: 'round', name: 'Move the sphere', word: 'Middle', drag: ({ ray }) => { const p = slide(m, ray); return p && setSphere(c, { c: p.toArray() as Vec3 }) } },
        { id: 'edge', at: m.clone().addScaledVector(n, s.r), icon: 'across', form: 'square', name: 'Larger or smaller', word: 'Edge', drag: ({ ray }) => { const t = along(ray, m, n); return t === undefined ? undefined : setSphere(c, { r: Math.abs(t) }) } },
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
      return i > 0 && i < n - 1 && !is().aim ? [{ id: 'drop', at: V(pointsOf(c)[i]), icon: 'bin', name: 'Remove this dot', go: () => { change(c.id, dropPoint(c, i)); put({ dot: i - 1 }) } }] : []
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
    grips: (c) => { const m = me(c); return m ? [{ id: 'pin', at: V(m.at), icon: 'person', form: 'pin', name: 'Where you were', word: 'I was here', drag: ({ px, ray }) => { const b = scan.spot(px) ?? flat(ray, m.at[1]); return b && b.length() < c.size * 8 ? setMe(c, b) : undefined } }] : [] },
  },
)
