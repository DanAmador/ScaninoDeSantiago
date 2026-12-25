import { dyno } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { create } from 'zustand'
import type { PlaceNode } from '../../journey'
import { splatUrl } from '../../config'
import type { Shape } from '../../world/setup'
import type { Splats } from '../../world/splats'
import { here, site } from '../frame'
import { is } from '../handles/store'
import { now } from '../state'
import { EDGE, MOST, inside, limit, table } from './cut.js'
import type { Ask, Count } from './cut.worker'

// The clean-up of a scan as one sees it at once: the graphics card asks for every point whether a shape takes it, with the same
// rule as cut.js. Only the studio does this. For visitors the points are taken out of the file (pipeline/compress.py).

type Live = NonNullable<ReturnType<Splats['live']['get']>>
type Modifier = Live['fx']['modifier']

export interface Clean {
  count?: Count
  /** Waiting for a press on the picture that says where this one goes. */
  arming?: Shape['kind']
  /** What the chosen shape takes is shown red, or gone already. */
  show: 'red' | 'gone'
  /** What went wrong, or was not found. */
  said: string
  /** The floaters of this file are known, so what the picture shows and what is counted are the same. */
  found?: string
}
export const useClean = create<Clean>(() => ({ show: 'red', said: '' }))

export const shapesOf = (p?: { scene?: PlaceNode['scene'] }) => p?.scene?.clean?.shapes ?? []
export const numberOf = (key?: string) => (key?.startsWith('shape-') ? +key.slice(6) : -1)

// ---- on the graphics card
const W = 2048
const RULE = /* glsl */ `
/** 0: stays, 1: stays, but red, 2: gone. See inside() and sift() in cut.js. */
int caminoCut(vec3 p, int index, sampler2D list, int n, sampler2D score, vec3 loose) {
  bool gone = false, red = false, kept = false, keepers = false, chosen = false;
  for (int i = 0; i < n; i++) {
    vec4 a = texelFetch(list, ivec2(0, i), 0), b = texelFetch(list, ivec2(1, i), 0), c = texelFetch(list, ivec2(2, i), 0), d = texelFetch(list, ivec2(3, i), 0);
    vec3 q = vec3(dot(a.xyz, p) + a.w, dot(b.xyz, p) + b.w, dot(c.xyz, p) + c.w);
    const float e = ${EDGE.toExponential()};
    bool within = d.x > 2.5 ? q.y <= e
      : d.x < 0.5 ? dot(q, q) <= 1.0 + 2.0 * e
      : d.x < 1.5 ? max(abs(q.x), max(abs(q.y), abs(q.z))) <= 1.0 + e
      : dot(q.xz, q.xz) <= 1.0 + 2.0 * e && abs(q.y) <= 1.0 + e;
    bool keep = d.y > 0.5;
    if (keep && d.x < 2.5) { keepers = true; kept = kept || within; chosen = chosen || d.w > 0.5; }
    else if (within != keep) { if (d.w > 0.5) red = true; else gone = true; }
  }
  if (keepers && !kept) { if (chosen) red = true; else gone = true; }
  if (loose.x < 256.0 && float(index) < loose.y && round(texelFetch(score, ivec2(index % ${W}, index / ${W}), 0).r * 255.0) >= loose.x) { if (loose.z > 0.5) red = true; else gone = true; }
  return gone ? 2 : red ? 1 : 0;
}`

/** The file whose points are drawn. With several versions beside each other it is that of the one on screen, see INSTALL-HANDLES.md. */
export const file = { of: (p: PlaceNode) => splatUrl(p.splat!.url) }

/** with: the same shapes as in another one. */
function wrap(inner?: Modifier, same?: { list: ReturnType<typeof tableOf>; n: ReturnType<typeof dyno.dynoInt> }) {
  const list = same?.list ?? tableOf()
  const none = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat)
  none.needsUpdate = true
  const score = dyno.dynoSampler2D<THREE.Texture>(none)
  const n = same?.n ?? dyno.dynoInt(0)
  /** From which score on, how many points have one, and whether they are shown red. */
  const loose = dyno.dynoVec3(new THREE.Vector3(999, 0, 0))
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    // Asked before the site moves and colours the points, answered after it: what goes must not depend on that.
    const { cut } = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, list: 'sampler2D', n: 'int', score: 'sampler2D', loose: 'vec3' },
      outTypes: { cut: 'int' },
      globals: () => [RULE],
      statements: ({ inputs: i, outputs: o }) => [`${o.cut} = caminoCut(${i.gsplat}.center, ${i.gsplat}.index, ${i.list}, ${i.n}, ${i.score}, ${i.loose});`],
    }).apply({ gsplat, list, n, score, loose })
    const as = inner ? inner.apply({ gsplat }).gsplat : gsplat
    return {
      gsplat: dyno.dyno({
        inTypes: { gsplat: dyno.Gsplat, cut: 'int' },
        outTypes: { gsplat: dyno.Gsplat },
        statements: ({ inputs: i, outputs: o }) => dyno.unindentLines(`
          ${o.gsplat} = ${i.gsplat};
          if (${i.cut} == 1) {
            ${o.gsplat}.rgba.rgb = mix(${i.gsplat}.rgba.rgb, vec3(1.0, 0.06, 0.22), 0.8);
            ${o.gsplat}.rgba.a = min(1.0, ${i.gsplat}.rgba.a * 1.8);
          } else if (${i.cut} == 2) ${o.gsplat}.rgba.a = 0.0;
        `),
      }).apply({ gsplat: as, cut }).gsplat,
    }
  }) as Modifier
  return { modifier, list, score, n, loose }
}
function tableOf() {
  const list = dyno.dynoSampler2D(new THREE.DataTexture(new Float32Array(MOST * 16), 4, MOST, THREE.RGBAFormat, THREE.FloatType))
  list.value.needsUpdate = true
  return list
}
interface Worn extends ReturnType<typeof wrap> {
  /** For other files that stand in the same spot: the shapes, but not the floaters, which are known by their number in one file. */
  plain?: Modifier

  state: string
  shapes?: Shape[]
  rows?: Float32Array
  transform?: object
  url: string
  /** Of these points the score is known. */
  scored: number
  asked: boolean
}
/** Milliseconds after which an answer that did not come is asked for once more. */
const AGAIN = 4000
const worn = new WeakMap<Live, Worn>()
/** Which of the two ways of looking counts now for the open place. */
const red = (id: string) => { const q = is(); return id === now().id && !q.preview && !q.before && !q.hidden && !now().bare && useClean.getState().show === 'red' ? q.key : undefined }
const searching = (p: PlaceNode) => (p.scene?.clean?.loose ?? 0) > 0

/** Once a frame for every scan that stands: the modifier it is drawn with. all: every single point has to be drawn, because the
 *  floaters are known by their number in the file. */
export function wear(l: Live): { modifier: Modifier; readonly plain: Modifier; all: boolean } {
  const { place: p } = l
  const { shapes, loose = 0 } = p.scene?.clean ?? {}
  let w = worn.get(l)
  if (!w) {
    if (!shapes?.length && !loose) return { modifier: l.fx.modifier, plain: l.fx.modifier, all: false }
    worn.set(l, (w = { ...wrap(l.fx.modifier), state: '', url: '', scored: 0, asked: false }))
  }
  const key = red(p.id)
  if (w.shapes !== shapes || w.transform !== p.transform) {
    w.shapes = shapes
    w.transform = p.transform
    w.rows = table(shapes ?? [], p.transform)
    ;(w.list.value.image.data as unknown as Float32Array).set(w.rows)
    w.list.value.needsUpdate = true
    w.n.value = w.rows.length / 16
    w.state = ''
  }
  const url = file.of(p)
  if (loose && (!w.asked || w.url !== url)) {
    if (w.url !== url) w.scored = 0
    w.asked = true
    w.url = url
    void ask<Uint8Array>({ what: 'score' }, p).then((s) => {
      if (w.url !== url) return
      // The connection was gone for a moment: asked again a little later.
      if (!(s instanceof Uint8Array)) return void setTimeout(() => { if (w.url === url) w.asked = false }, AGAIN)
      useClean.setState({ found: url })
      const data = new Uint8Array(W * Math.ceil(s.length / W))
      data.set(s)
      const t = new THREE.DataTexture(data, W, data.length / W, THREE.RedFormat)
      t.needsUpdate = true
      w.score.value.dispose()
      w.score.value = t
      w.scored = s.length
      w.state = ''
    })
  }
  const state = `${key}|${loose}|${w.scored}`
  if (state !== w.state) {
    w.state = state
    const i = numberOf(key)
    const data = w.list.value.image.data as unknown as Float32Array
    for (let b = 0; b < w.n.value; b++) data[b * 16 + 15] = data[b * 16 + 14] === i ? 1 : 0
    w.list.value.needsUpdate = true
    w.loose.value.set(limit(loose), w.scored, key === 'loose' ? 1 : 0)
    l.mesh?.updateVersion()
  }
  return { modifier: w.modifier, get plain() { return (w!.plain ??= wrap(l.fx.modifier, w!).modifier) }, all: loose > 0 }
}
/** Has a shape taken what lies at this spot of the file? For the hand, which should not touch what one does not see. */
export function hides(l: Live) {
  const w = worn.get(l)
  if (!w?.rows?.length) return
  const { rows } = w
  const skip = numberOf(red(l.place.id))
  const m = rows.length / 16
  return (x: number, y: number, z: number) => {
    let keepers = false
    let kept = false
    for (let b = 0; b < m; b++) {
      if (rows[b * 16 + 14] === skip) continue
      const keep = rows[b * 16 + 13] === 1
      const within = inside(rows, b, x, y, z)
      if (keep && rows[b * 16 + 12] !== 3) {
        keepers = true
        kept ||= within
      } else if (within !== keep) return true
    }
    return keepers && !kept
  }
}
/** The light file of the site can not tell floaters apart, and may have been cleaned already. Then the original is drawn. */
export const needsOriginal = (p: PlaceNode, cleaned?: boolean) => !!cleaned || searching(p)

// ---- counting, away from the page
let worker: Worker | undefined
let jobs = 0
const waiting = new Map<number, (v: unknown) => void>()
type Part<T> = T extends unknown ? Omit<T, 'job' | 'url' | 'transform'> : never
export function ask<T>(q: Part<Ask>, p = here()!): Promise<T | undefined> {
  if (!worker) {
    worker = new Worker(new URL('./cut.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ job: number; answer: unknown }>) => {
      waiting.get(data.job)?.(data.answer)
      waiting.delete(data.job)
    }
  }
  const job = ++jobs
  return new Promise((done) => {
    waiting.set(job, (v) => {
      if (v && typeof v === 'object' && 'error' in v) {
        console.warn('clean-up', v.error)
        useClean.setState({ said: 'The points could not be read just now. It is tried again by itself.' })
        return done(undefined)
      }
      done(v as T)
    })
    worker!.postMessage({ ...q, job, url: new URL(file.of(p), location.href).href, transform: p.transform })
  })
}
let counted = ''
let counting = false
/** Floaters are being looked for, and the picture does not show them yet. */
export const seeking = (p?: PlaceNode) => !!p?.splat && searching(p) && useClean.getState().found !== file.of(p)
/** Counts anew when something changed, one count after the other. told: called when there are new numbers. */
export function count(told: () => void) {
  const p = here()
  const { shapes = [], loose = 0 } = p?.scene?.clean ?? {}
  const wanted = is().group === 'clear' || !!is().key?.startsWith('shape-')
  if (counting || !p?.splat || !p.transform || !wanted || !(shapes.length || loose)) return
  const key = `${file.of(p)}|${JSON.stringify([shapes, loose, p.transform])}`
  if (key === counted) return
  counted = key
  counting = true
  void ask<Count>({ what: 'count', shapes, loose }, p).then((c) => {
    counting = false
    if (here() === p) useClean.setState({ count: c, ...(c && { said: '' }) })
    if (c) return told()
    setTimeout(() => {
      if (counted === key) counted = ''
      told()
    }, AGAIN)
  })
}
/** For tests: the same question without anything of the site around it. */
export const bare = wrap
Object.assign(window, { clean: { use: useClean, ask, wear, bare, table, site, limit } })
