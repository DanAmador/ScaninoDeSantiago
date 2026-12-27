import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { get } from '../../store'
import { ballOf } from '../../world/setup'
import type { Entry } from '../api'
import { ground, ndc, site } from '../frame'
import { frameBall } from '../move/move'
import { take } from '../move/handover'
import * as scan from '../move/scan'
import { inWay, now, first as presses, running, tell, useStudio } from '../state'
import { after, editable, entry, peek } from '../world'
import { type Grip, type Icon, type Press, type Seg, kind, moving, scenery, side } from './kinds'
import { count } from '../clean/live'
import { gesture } from './history'
import { type Ctx, beat, ctx, floor as floorOf, viewOf } from './look'
import { choose, is, part, put, useHandles } from './store'
import { goTo, usePeek } from '../path/second'
import { tails } from '../path/visit'
import './water'
import './partLines'
import { onLine, placed } from './partKinds'
import { NAMES, type Name, isPart, sphere, stateOf } from './parts'
import { useRide } from './ride'
import { type Item, all, changed, find, lines as itemsOf, usual } from './table'
import { ball, wrap } from './veil'

// Draws the handles: lines on the graphics card, names and buttons as part of the page. Lines are made anew only when something
// changed; in every other frame only the names move along. Whatever happens here never touches how the splat itself is drawn.

export const group = new THREE.Group()
group.renderOrder = 20
const ink = (color: string, linewidth: number, opacity: number) => new LineMaterial({ color, linewidth, opacity, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
// Light with a dark edge shows on any ground. What is chosen differs in width and brightness, not only in colour.
const LAYERS = {
  calm: [ink('#10121c', 2.8, 0.28), ink('#ffffff', 1.2, 0.5)],
  faint: [ink('#10121c', 3.6, 0.35), ink('#ffffff', 1.5, 0.6)],
  ghost: [ink('#10121c', 4.4, 0.45), ink('#ffffff', 2, 0.85)],
  main: [ink('#10121c', 7, 0.8), ink('#ffc078', 3.4, 1)],
}
type Layer = keyof typeof LAYERS
const drawn: LineSegments2[] = []
/** The same line in the colour of a target. Few colours, so they are kept. */
const inks = new Map<string, LineMaterial>()
const tinted = (layer: Layer, tint: string) => {
  const key = layer + tint
  if (!inks.has(key)) { const [, m] = LAYERS[layer]; inks.set(key, ink(tint, m.linewidth, Math.max(m.opacity, 0.85))) }
  return [LAYERS[layer][0], inks.get(key)!]
}
function draw(layer: Layer, all: Seg[], order: number, broken?: 'dashes' | 'dots') {
  for (const tint of new Set(all.map((s) => s.tint))) stroke(layer, all.filter((s) => s.tint === tint), order, broken, tint)
}
function stroke(layer: Layer, segs: Seg[], order: number, broken?: 'dashes' | 'dots', tint?: string) {
  const p: number[] = []
  for (const s of segs) {
    const l = s.loop ? [...s.pts, s.pts[0]] : s.pts
    if (!broken) for (let i = 1; i < l.length; i++) p.push(l[i - 1].x, l[i - 1].y, l[i - 1].z, l[i].x, l[i].y, l[i].z)
    else dash(l, p, broken === 'dots')
  }
  if (!p.length || p.some((v) => !Number.isFinite(v))) return
  ;(tint ? tinted(layer, tint) : LAYERS[layer]).forEach((pen, i) => {
    const m = new LineSegments2(new LineSegmentsGeometry().setPositions(p), pen)
    m.renderOrder = order + i
    m.frustumCulled = false
    m.raycast = () => {}
    group.add(m)
    drawn.push(m)
  })
}
/** Broken into strokes of even length, or into dots, whatever the points are. */
function dash(l: THREE.Vector3[], out: number[], dots: boolean) {
  let long = 0
  for (let i = 1; i < l.length; i++) long += l[i].distanceTo(l[i - 1])
  const n = Math.max(3, Math.min(90, Math.round(l.length > 8 ? 60 : 9)))
  const step = long / (n * 2 - 1)
  let done = 0
  for (let i = 1; i < l.length; i++) {
    const [a, b] = [l[i - 1], l[i]]
    const d = a.distanceTo(b)
    for (let t = 0; t < d - 1e-9; ) {
      const k = Math.floor((done + t) / step + 1e-6)
      // A dot is a stroke so short that only its round ends are left.
      const to = Math.min(d, (dots && k % 2 === 0 && done + t < (k + 0.1) * step ? k + 0.1 : k + 1) * step - done)
      if (k % 2 === 0 && (!dots || done + t < (k + 0.09) * step)) out.push(...a.clone().lerp(b, t / d).toArray(), ...a.clone().lerp(b, to / d).toArray())
      t = Math.max(to, t + 1e-6)
    }
    done += d
  }
}

// ---- names and buttons
const ICONS: Record<Icon, string> = {
  move: 'M10 2v16M2 10h16M10 2L7.6 4.6M10 2l2.4 2.6M10 18l-2.4-2.6M10 18l2.4-2.6M2 10l2.6-2.4M2 10l2.6 2.4M18 10l-2.6-2.4M18 10l-2.6 2.4',
  turn: 'M4 12.5a6.4 6.4 0 0 1 12 0M4 12.5L2.4 9M4 12.5l3.6-1.4M16 12.5L17.6 9M16 12.5l-3.6-1.4',
  up: 'M10 2.5v15M10 2.5L6.4 6.3M10 2.5l3.6 3.8M10 17.5l-3.6-3.8M10 17.5l3.6-3.8',
  across: 'M2.5 10h15M2.5 10l3.8-3.6M2.5 10l3.8 3.6M17.5 10l-3.8-3.6M17.5 10l-3.8 3.6',
  along: 'M3 13L8 10l-5-3M9.5 13l5-3-5-3M17 6v8',
  camera: 'M2.5 6h10v8h-10zM12.5 9l5-2.5v7l-5-2.5',
  look: 'M10 3v4M10 13v4M3 10h4M13 10h4M10 10h.01',
  sun: 'M10 6.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4',
  person: 'M10 2.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M10 7v6M6 9.6L10 8l4 1.6M7.4 18L10 13l2.6 5',
  eye: 'M1.8 10S5 4.8 10 4.8 18.2 10 18.2 10 15 15.2 10 15.2 1.8 10 1.8 10M10 7.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6',
  aim: 'M1.5 11.5S4.4 7 8.6 7s7.1 4.5 7.1 4.5S12.8 16 8.6 16s-7.1-4.5-7.1-4.5M8.6 9.7a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6M16.3 1.5v6M13.3 4.5h6',
  size: 'M4 16L16 4M16 4h-4.5M16 4v4.5M4 16h4.5M4 16v-4.5',
  fog: 'M3 6.5c2.3-1.8 4.6 1.8 7 0s4.7-1.8 7 0M3 11c2.3-1.8 4.6 1.8 7 0s4.7-1.8 7 0M3 15.5c2.3-1.8 4.6 1.8 7 0s4.7-1.8 7 0',
  in: 'M6 4l9 6-9 6z', out: 'M5.5 5.5h9v9h-9z', dot: 'M10 7.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8', bin: 'M5 5l10 10M15 5L5 15',
}
const svg = (i: Icon, letter?: string) => (letter ? `<svg viewBox="0 0 20 20" aria-hidden="true" class="lettered"><path d="${ICONS[i]}" transform="translate(5 -.6) scale(.5)"/><text x="10" y="17.4">${letter}</text></svg>` : plain(i))
const plain = (i: Icon) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${ICONS[i]}"/></svg>`

interface Tag {
  el: HTMLElement
  at: THREE.Vector3
  /** Names give way to each other, the chosen one last. */
  rank: number
  w: number
  text: string
  kind: 'name' | 'grip' | 'word'
  /** How far it stands beside its own spot, so that no button covers another. */
  off?: [number, number]
  /** Never leaves the picture: outside of it, it stands at the edge and points there. */
  edge?: boolean
  /** It takes less room. */
  small?: boolean
  /** A button whose spot is outside of the free picture, and which therefore stands at its rim. */
  out?: boolean
  /** The number of a dot of the path. */
  dot?: number
  /** It belongs to the chosen dot, and stands beside it where there is room. */
  about?: boolean
  /** There is no room for it. */
  full?: boolean
  /** On which side of a button its word stands. */
  side?: string
  /** It may stand at any of these spots, wherever there is room. */
  any?: THREE.Vector3[]
}
let root: HTMLElement | null = null
const tags = new Map<string, Tag>()
/** Those that still belong here after this round. */
let used = new Set<string>()
function tag(id: string, kind: Tag['kind'], at: THREE.Vector3, rank: number, make: () => HTMLElement): Tag {
  used.add(id)
  let t = tags.get(id)
  if (!t) {
    t = { el: make(), at, rank, w: 0, text: '', kind }
    root!.append(t.el)
    tags.set(id, t)
  }
  t.at = at
  t.rank = rank
  return t
}
/** A name or a point is there to be pressed. Whoever pulls instead means the picture below it. */
function lets(b: HTMLElement) {
  let from: PointerEvent | undefined
  b.addEventListener('pointerdown', (e) => { from = e })
  b.addEventListener('pointermove', (e) => {
    if (!from || from.pointerId !== e.pointerId || !e.buttons || Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < 6) return
    const { clientX, clientY, pointerId, pointerType, isPrimary, button, buttons, shiftKey, ctrlKey, metaKey, altKey } = from
    from = undefined
    // The pane that takes the hand; for a visitor's camera the picture itself.
    ;(document.querySelector('.glass:not(.guest)') ?? site.gl?.domElement)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX, clientY, pointerId, pointerType, isPrimary, button, buttons, shiftKey, ctrlKey, metaKey, altKey }))
  })
  for (const t of ['pointerup', 'pointercancel'] as const) b.addEventListener(t, () => { from = undefined })
}
const button = (cls: string, label: string, html: string) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = cls
  b.setAttribute('aria-label', label)
  b.innerHTML = html
  return b
}

function name(c: Ctx, i: Item, edge: boolean) {
  const at = kind(i.key)?.spot(c)
  if (!at) return
  const on = is().key === i.key
  const t = tag('name-' + i.key, 'name', at, on ? 3 : 2, () => {
    const b = button('sign', i.name, '<i></i><b></b><span></span>')
    lets(b)
    b.addEventListener('click', () => {
      // From the edge it leads there first.
      if (b.classList.contains('away')) return show(i.key)
      side.az = azimuth()
      is().key === i.key ? choose() : choose(i.key, i.group)
    })
    return b
  })
  t.edge = on || edge
  const value = i.read(c, c.e)
  const text = `${i.name}|${value}|${on}`
  if (t.text === text) return
  t.text = text
  t.el.className = `sign${on ? ' on' : ''}${changed(i, c) ? ' changed' : ''}`
  t.el.children[1].textContent = i.key === 'name' ? value : i.name
  t.el.children[2].textContent = i.key === 'name' ? '' : value
  t.el.title = `${i.name}: ${value}`
  t.el.setAttribute('aria-label', `${i.name}: ${value}`)
  t.el.setAttribute('aria-pressed', String(on))
  t.w = 0
}

// ---- making it anew
let key = ''
let again = true
/** Which of them always keep their name in the picture. */
const MARKS = ['from', 'whole', 'gone']
/** Where the cameras stand whose lines are drawn: from inside one of them, its lines would only cross the picture. */
let eyes: { key: string; at: THREE.Vector3; r: number }[] = []
let inside = ''
const standing = () => { const p = site.cam && eyes.length ? ground.worldToLocal(v.copy(site.cam.position)) : undefined; return p ? eyes.filter((e) => e.at.distanceTo(p) < e.r).map((e) => e.key).join() : '' }
/** Something was changed that nothing else tells about. */
export const stir = () => void (again = true)
function build(c: Ctx) {
  for (const m of drawn.splice(0)) {
    m.geometry.dispose()
    group.remove(m)
  }
  used = new Set()
  const { key: chosen, group: open, more } = is()
  const film = running.on
  eyes = itemsOf(c).filter((i) => i.view && (i.key === chosen || i.group === open)).map((i) => { const { eye, look } = viewOf(c, i.view!.first, i.view!.tall); return { key: i.key, at: eye, r: Math.max(0.4, eye.distanceTo(look) * 0.12) } })
  inside = standing()
  const lines = (i: Item, e: Entry) => (inside.split(',').includes(i.key) ? [] : kind(i.key)?.lines?.(c, e) ?? [])
  count(stir)
  const faint: Seg[] = []
  // Of the five parts only the open one is there, and its dots carry their own names.
  const simple = isPart(chosen)
  const five = !open || open === 'simple'
  if (five && !held) side.rim = rimOf(c)
  if (open && !simple) faint.push(...(scenery.get(open)?.(c) ?? []))
  for (const i of itemsOf(c)) {
    const k = kind(i.key)
    if (simple || i.group === 'simple' || !k || (i.key !== chosen && k.idle?.(c))) continue
    const own = i.group === open
    if (own && i.key !== chosen) faint.push(...lines(i, c.e))
    const mark = MARKS.includes(i.key) && (film || (own && !chosen))
    // With one chosen, the names of the others are only in the way.
    if (i.key === chosen || mark || (own && !chosen)) name(c, i, mark)
  }
  if (moving.at) tag('film', 'word', moving.at, 5, () => { const s = document.createElement('span'); s.className = 'word seat'; s.innerHTML = `${svg('camera')}Visitor`; return s }).edge = true
  const i = find(chosen)
  const k = kind(chosen)
  if (simple && k?.faint) faint.push(...k.faint(c))
  if (five) around(c, chosen)
  draw('faint', faint, 20)
  if (i && k) {
    // The default as a broken line beside what is there now.
    const other = changed(i, c) && !i.apart ? usual(i, c) : undefined
    if (other && k.lines && !['size', 'name', 'water'].includes(i.key)) {
      const segs = k.lines(c, other)
      draw('ghost', segs, 22, 'dashes')
      const [what, value] = [simple ? 'Worked out' : 'Default', i.read(c, other)]
      const pts = segs.flatMap((s) => s.pts)
      if (pts.length) {
        const t = tag('ghost', 'word', pts[0], 2.5, () => { const s = document.createElement('span'); s.className = 'word other'; return s })
        t.any = pts
        t.at = nearestFree(pts)
        const text = simple || value.length > 24 || i.view ? what : `${what}: ${value}`
        if (t.text !== text) t.el.textContent = t.text = text
      }
    }
    draw('main', lines(i, c.e), 24)
    for (const w of k.tags?.(c) ?? []) {
      const t = tag('word-' + w.text, 'word', w.at, 4, () => { const s = document.createElement('span'); s.className = 'word'; s.textContent = w.text; return s })
      t.text = w.text
    }
    for (const p of k.presses?.(c) ?? []) press(i.key, p)
    for (const g of k.grips?.(c) ?? []) if (!g.extra || more) grip(i.key, g)
  }
  for (const [id, t] of tags) if (!used.has(id)) {
    t.el.remove()
    tags.delete(id)
  }
}
/** The other parts beside the open one, or all of them: each can be taken hold of at once. The path is the strong one, the rest is quiet. */
function around(c: Ctx, chosen?: string) {
  for (const n of NAMES) {
    const calm = kind(n)?.calm
    if (n === chosen || !calm) continue
    // Only what was changed is worked out again: these lines feel their way over the ground.
    const key = [beat(), side.far, side.az.toFixed(2), JSON.stringify([...FROM[n], 'shift'].map((k) => c.e.scene?.[k as 'path']))].join('|')
    let had = still.get(n)
    if (had?.key !== key) still.set(n, (had = { key, segs: calm.lines(c) }))
    const strong = n === 'path'
    draw(!strong ? 'calm' : chosen ? 'ghost' : 'main', had.segs, strong ? 22 : 18)
    // What each dot looks at is seen before anything is pressed.
    if (strong && !chosen) draw('faint', kind(n)!.faint!(c), 20)
    for (const g of calm.grips(c)) grip(n, g, strong && !chosen ? 'near' : 'quiet')
  }
  // How one comes in from the walk, and leaves again.
  draw('faint', tails(c, is().dragging).map((pts) => ({ pts })), 20, 'dashes')
}
/** The turn, from its usual side, at which the edge of the sphere is in the picture. Nowhere: as usual. */
function rimOf(c: Ctx) {
  const s = sphere(c)
  const r = root!.getBoundingClientRect()
  for (let k = 0; k < 24; k++) {
    const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12)
    const a = side.az + Math.PI / 2 + turn
    v.set(s.c[0] + Math.sin(a) * s.r, s.c[1], s.c[2] + Math.cos(a) * s.r).applyMatrix4(ground.matrixWorld).project(site.cam!)
    const [x, y] = [((v.x + 1) / 2) * r.width, ((1 - v.y) / 2) * r.height]
    if (v.z < 1 && x > 30 && x < r.width - 40 && y > 80 && y < r.height - floor() - 50 && !covering(x, y)) return turn
  }
  return 0
}
/** Does the small picture or a button lie over this spot? */
const covering = (x: number, y: number, by = over()) => by.some((b) => x > b.left - 24 && x < b.right + 24 && y > b.top - 24 && y < b.bottom + 24)
const over = () => [...document.querySelectorAll('.peek, .peek-open, .views > button')].map((e) => e.getBoundingClientRect())
/** What each of them is drawn from. */
const FROM: Record<Name, string[]> = { sphere: ['sphere', 'clean'], path: ['path', 'sphere', 'walk'], me: ['me', 'dan'], water: ['water'], fog: ['fog', 'look', 'path', 'sphere'] }
const still = new Map<string, { key: string; segs: Seg[] }>()
const going = new Map<string, () => void>()
function press(of: string, p: Press) {
  const id = `press-${of}-${p.id}`
  going.set(id, p.go)
  const t = tag(id, 'grip', p.at, 4, () => {
    const b = button('grip press', p.name, '')
    b.addEventListener('click', () => going.get(id)?.())
    return b
  })
  t.about = of === 'path'
  // At the next dot the same button says something else.
  if (t.text === p.name + p.tint) return
  t.text = p.name + p.tint
  t.el.setAttribute('aria-label', p.name)
  t.el.innerHTML = `${svg(p.icon, p.letter)}<span class="what">${p.name}</span>`
  t.el.classList.toggle('target', !!p.letter)
  t.el.style.setProperty('--tint', p.tint ?? '')
}

// ---- taking hold
interface Held {
  id: string
  el: HTMLElement
  grip: string
  item: string
  g: ReturnType<typeof gesture>
  e0: Entry
  /** Where the hand is on the screen; with Shift it moves this one five times slower. */
  x: number
  y: number
  last: { x: number; y: number }
  from: { o: THREE.Vector3; d: THREE.Vector3 }
  moved: boolean
  /** Where it was pressed, and how far the hand has to go from there: whoever only presses never holds it quite still. */
  still?: { x: number; y: number; far: number }
}
let held: Held | undefined
/** Of the parts that are not open these stay at the rim of the picture when their spot is outside of it, so that none is ever missing. */
const RIM = ['grip-sphere-edge', 'grip-me-pin', 'grip-fog-much']
/** way: those of a part that is not open are smaller, and those of all but the path quiet too. */
function grip(of: string, g: Grip, way: '' | 'near' | 'quiet' = '') {
  const id = `grip-${of}-${g.id}`
  const t = tag(id, 'grip', g.at, 4, () => {
    const b = button('grip', g.name, `${svg(g.icon)}<span class="what"></span>`)
    // The spot itself, also when the button had to stand a little beside it.
    const at = () => { const r = b.getBoundingClientRect(); const [x, y] = tags.get(id)?.off ?? [0, 0]; return { x: r.left + r.width / 2 - x, y: r.top + r.height / 2 - y } }
    b.addEventListener('pointerdown', (e) => {
      if (e.button || held) return
      e.preventDefault()
      e.stopPropagation()
      b.setPointerCapture(e.pointerId)
      b.focus({ preventScroll: true })
      // At the rim it only shows the way to its spot, see the click below.
      if (tags.get(id)?.out) return
      begin(id, of, g.id, b, at(), { x: e.clientX, y: e.clientY })
      const h = held as Held | undefined
      if (h?.el === b) h.still = { x: e.clientX, y: e.clientY, far: e.pointerType === 'mouse' ? 4 : 7 }
    })
    b.addEventListener('click', () => { if (tags.get(id)?.out) show(of) })
    b.addEventListener('pointermove', (e) => {
      if (held?.el !== b) return
      e.stopPropagation()
      if (held.still) {
        const { x, y, far } = held.still
        const gone = Math.hypot(e.clientX - x, e.clientY - y)
        if (gone < far) return
        // From there on it follows, without a jump.
        held.still = undefined
        held.last = { x: x + ((e.clientX - x) * far) / gone, y: y + ((e.clientY - y) * far) / gone }
      }
      const k = e.shiftKey ? 0.2 : 1
      held.x += (e.clientX - held.last.x) * k
      held.y += (e.clientY - held.last.y) * k
      held.last = { x: e.clientX, y: e.clientY }
      held.moved = true
    })
    const up = () => held?.el === b && let_go(true)
    b.addEventListener('pointerup', up)
    b.addEventListener('pointercancel', () => held?.el === b && let_go(false))
    b.addEventListener('lostpointercapture', up)
    b.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!d || held || tags.get(id)?.out) return
      e.preventDefault()
      e.stopPropagation()
      const p = at()
      begin(id, of, g.id, b, p, p)
      if (!grasp(d[0] * (e.shiftKey ? 1 : 5), d[1] * (e.shiftKey ? 1 : 5))) return
      pull()
      let_go(true)
    })
    return b
  })
  for (const w of ['near', 'quiet']) t.el.classList.toggle(w, way === w)
  t.small = !!way
  t.edge = way === 'quiet' && RIM.includes(id)
  t.dot = of === 'path' && g.id.startsWith('dot') ? +g.id.slice(3) : undefined
  t.rank = way === 'quiet' ? 3.5 : 4
  const text = g.word ?? g.name
  const now_ = text + !!g.word + !!g.picked + (g.picked === undefined) + g.letter + g.tint
  if (t.text === now_) return
  t.text = now_
  t.el.lastElementChild!.textContent = text
  t.el.classList.toggle('said', !!g.word)
  if (!g.form) return
  // The last dot between may become "Out", and the other way round.
  t.el.classList.remove('round', 'square', 'diamond', 'in', 'pin')
  t.el.classList.add('form', g.form)
  t.el.firstElementChild!.outerHTML = svg(g.icon, g.letter)
  if (g.tint) t.el.style.setProperty('--tint', g.tint)
  if (g.letter) t.el.setAttribute('aria-label', g.name)
  t.el.classList.toggle('picked', !!g.picked)
  if (g.picked !== undefined) t.el.setAttribute('aria-pressed', String(g.picked))
  else t.el.removeAttribute('aria-pressed')
  // Which one it is stands in it, too, when it has a number.
  if (/^\d$/.test(text)) t.el.classList.remove('said'), t.el.firstElementChild!.outerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><text x="10" y="15">${text}</text></svg>`
}
function grasp(dx: number, dy: number) {
  if (!held) return false
  held.x += dx
  held.y += dy
  return (held.moved = true)
}
function begin(id: string, item: string, gripId: string, el: HTMLElement, at: { x: number; y: number }, last: { x: number; y: number }) {
  const place = now().id
  if (!place || is().before) return
  // The hand on a handle holds the camera still, wherever the site was taking it.
  if (now().camera === 'visitor' && !now().guest) take(true)
  const p = ndc({ clientX: at.x, clientY: at.y })
  held = { id, el, item, grip: gripId, g: gesture(place), e0: entry(place), x: at.x, y: at.y, last, from: scan.ray(p.x, p.y), moved: false }
  // Its card opens with it, and the other parts step back.
  if (isPart(item) && is().key !== item) {
    put({ key: item, group: 'simple', more: false, at: undefined, want: undefined })
    if (now().part !== 'look') tell({ part: 'look', partOf: place })
  }
  put({ dragging: true, at: undefined })
  el.classList.add('held')
  const c = ctx()
  if (c) kind(item)?.grips?.(c).find((q) => q.id === gripId)?.hold?.()
}
function let_go(keep: boolean) {
  if (!held) return
  if (keep) pull()
  const h = held as Held
  held = undefined
  h.el.classList.remove('held')
  keep ? h.g.end() : h.g.cancel()
  // Whoever has taken hold of a camera may want its height and aim as well.
  put({ dragging: false, more: true })
  again = true
}
/** Once for each picture, however many times the pointer moved in between. */
function pull() {
  if (!held?.moved) return
  held.moved = false
  const c = ctx()
  const g = c && kind(held.item)?.grips?.(c).find((q) => q.id === held!.grip)
  if (!g) return
  const px = ndc({ clientX: held.x, clientY: held.y })
  const part = g.drag({ c, e0: held.e0, ray: scan.ray(px.x, px.y), from: held.from, px })
  if (part) held.g.set(part)
}
export const cancel = () => (held ? (let_go(false), true) : false)

const azimuth = () => { const d = site.cam!.getWorldDirection(new THREE.Vector3()); return Math.atan2(-d.x, -d.z) }
/** Flies so that the chosen setting is in the picture, with the scan. */
export function show(k = is().key) {
  const c = ctx()
  const s = kind(k)
  if (!c || !s) return
  const pts = [...(s.lines?.(c, c.e).flatMap((l) => l.pts) ?? []), ...(s.grips?.(c).map((g) => g.at) ?? [])]
  const p = s.spot(c)
  if (p) pts.push(p)
  if (!pts.length) return
  pts.push(c.mid)
  const b = new THREE.Box3().setFromPoints(pts).getBoundingSphere(new THREE.Sphere())
  frameBall(b.center, Math.max(b.radius, c.size * 0.35))
}

// ---- every frame
const v = new THREE.Vector3()
/** Where each name has room. */
const taken: [number, number, number, number][] = []
/** Where the buttons stand, and half the room each of them needs, so that a finger meets only one. */
const grips: [number, number, number][] = []
const ROOM = [31, 20]
/** A word in the middle of this spot would lie under a name. */
const covered = (x: number, y: number) => taken.some((b) => x + 75 > b[0] && x - 75 < b[2] && y + 16 > b[1] && y - 16 < b[3])
/** Of these spots one that is in the picture, near its middle and not under a button. */
function nearestFree(pts: THREE.Vector3[]) {
  const { width: w, height: h } = root!.getBoundingClientRect()
  let best = pts[0]
  let least = Infinity
  for (const p of pts) {
    v.copy(p).applyMatrix4(ground.matrixWorld).project(site.cam!)
    if (v.z > 1) continue
    const [x, y] = [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]
    const out = x < 80 || x > w - 80 || y < 130 || y > h - floor() - 20
    const off = Math.abs(x / w - 0.5) + Math.abs(y / h - 0.45) + (out ? 9 : 0) + (grips.some((g) => Math.abs(g[0] - x) < 90 && Math.abs(g[1] - y) < 45) || covered(x, y) ? 3 : 0)
    if (off < least) [least, best] = [off, p]
  }
  return best
}
/** The nearest free spot for a button: its own, or beside those already there. ok: may it stand there, as far as the page is concerned? */
function aside(x: number, y: number, r: number, ok: (x: number, y: number) => boolean = () => true): [number, number] | undefined {
  const free = (dx: number, dy: number) => ok(x + dx, y + dy) && grips.every((b) => Math.hypot(b[0] - x - dx, (b[1] - y - dy) * (r + b[2] > 50 ? 0.75 : 0.9)) >= r + b[2])
  if (free(0, 0)) return [0, 0]
  for (const far of [16, 30, 45, 60, 78, 98, 120, 145, 172, 200, 230]) for (const a of [0, 180, 90, 45, 135, 270, 315, 225, 22, 158, 68, 112, 202, 338, 248, 292]) {
    const [dx, dy] = [Math.cos((a * Math.PI) / 180) * far, Math.sin((a * Math.PI) / 180) * far]
    if (free(dx, dy)) return [dx, dy]
  }
}
/** The dots of a path that is short in the picture, in the order in which they are passed: one beside the other along the line, or beside
 *  it where that is shorter than they are. A thin line leads from each to its own spot. Not where the way doubles back. */
function inOrder(dots: { t: Tag; x: number; y: number }[], r: number, from: [number, number], free: (x: number, y: number) => boolean) {
  const [a, b] = [dots[0], dots[dots.length - 1]]
  const long = Math.hypot(b.x - a.x, b.y - a.y)
  const [dx, dy] = long > 4 ? [(b.x - a.x) / long, (b.y - a.y) / long] : [1, 0]
  const own = dots.map((d) => (d.x - a.x) * dx + (d.y - a.y) * dy)
  const gap = r * 1.9
  if (own.some((v, i) => i && v < own[i - 1] - 2) || dots.every((d, i) => !i || Math.hypot(d.x - dots[i - 1].x, d.y - dots[i - 1].y) > gap)) return false
  const to = own.slice()
  for (let i = 1; i < to.length; i++) to[i] = Math.max(to[i], to[i - 1] + gap)
  const mid = to.reduce((s, v, i) => s + v - own[i], 0) / to.length
  // Away from what the path looks at, where the picture is empty.
  const side = (from[0] - a.x) * -dy + (from[1] - a.y) * dx > 0 ? -1 : 1
  const ways = long < 0.6 * gap * (dots.length - 1) ? [side, -side].map((k) => k * (r + 22)) : [0, side * (r + 22), -side * (r + 22)]
  const at = (by: number) => dots.map((_, i) => [(to[i] - mid - own[i]) * dx - by * dy, (to[i] - mid - own[i]) * dy + by * dx] as [number, number])
  const good = ways.map(at).find((l) => l.every(([x, y], i) => free(dots[i].x + x, dots[i].y + y))) ?? at(ways[0])
  dots.forEach((d, i) => (d.t.off = good[i]))
  return true
}
/** Where a button stands whose spot is outside: at the rim on the way there, beside what is there already. */
function rim(x: number, y: number, box: [number, number, number, number], free: (x: number, y: number) => boolean): [number, number] {
  const [x0, y0, x1, y1] = box
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]
  const k = Math.min(1, ...[[x - cx, x1 - cx], [y - cy, y1 - cy]].map(([d, half]) => half / Math.max(Math.abs(d), 1e-6)))
  const [px, py] = [cx + (x - cx) * k, cy + (y - cy) * k]
  const level = Math.min(py - y0, y1 - py) < Math.min(px - x0, x1 - px)
  const put = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
  for (let n = 0; n < 60; n++) {
    const by = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 22
    const at: [number, number] = level ? [put(px + by, x0, x1), py] : [px, put(py + by, y0, y1)]
    if (free(...at)) return at
  }
  // All along this side something stands: further in.
  for (let n = 1; n < 12; n++) { const at: [number, number] = [px + ((cx - px) * n) / 12, py + ((cy - py) * n) / 12]; if (free(...at)) return at }
  return [px, py]
}
const SIDES = ['below', 'above', 'right', 'left']
/** Each word of a button on that side of it where it covers no other button and no other word. */
function words(list: { t: Tag; x: number; y: number }[], r: { width: number; height: number }, top: number) {
  const half = (t: Tag) => (t.small ? (t.el.classList.contains('quiet') ? 14 : 17) : 24)
  // A pin stands above its spot.
  const mid = (q: (typeof list)[0]) => (q.t.el.classList.contains('pin') && !q.t.out ? q.y - (q.t.small ? 22 : 34) : q.y)
  const boxes = list.map((q) => { const h = half(q.t); return [q.x - h, mid(q) - h, q.x + h, mid(q) + h] })
  const said: number[][] = []
  for (const [i, q] of list.entries()) {
    const { t } = q
    if (!t.el.classList.contains('said') && !t.out) continue
    const [h, big] = [half(t), !t.el.classList.contains('quiet')]
    const [w, tall] = [(t.el.lastElementChild!.textContent!.length * (big ? 7.6 : 6.6) + (t.out ? 34 : big ? 22 : 16)) / 2, big ? 26 : 22]
    const [x, y] = [q.x, mid(q)]
    const at = (s: string) => (s === 'below' ? [x - w, y + h + 2, x + w, y + h + 2 + tall] : s === 'above' ? [x - w, y - h - 2 - tall, x + w, y - h - 2] : s === 'right' ? [x + h + 3, y - tall / 2, x + h + 3 + 2 * w, y + tall / 2] : [x - h - 3 - 2 * w, y - tall / 2, x - h - 3, y + tall / 2])
    const bad = (b: number[]) => {
      const lies = (o: number[]) => Math.max(0, Math.min(b[2], o[2]) - Math.max(b[0], o[0])) * Math.max(0, Math.min(b[3], o[3]) - Math.max(b[1], o[1]))
      return boxes.reduce((s, o, k) => s + (k === i ? 0 : lies(o)), 0) + said.reduce((s, o) => s + lies(o), 0) + (b[0] < 4 || b[2] > r.width - 4 || b[1] < top || b[3] > r.height - floor() ? 900 : 0)
    }
    // The one it had is kept as long as it is free, or it would jump while the picture turns.
    const order = [...new Set([t.side ?? (t.el.classList.contains('pin') && !t.out ? 'above' : 'below'), ...SIDES])]
    const best = order.map((s) => ({ s, b: at(s), n: bad(at(s)) })).reduce((a, b) => (b.n < a.n - 1 ? b : a))
    said.push(best.b)
    if (t.side !== best.s) t.el.dataset.side = t.side = best.s
  }
}
const wide = (t: Tag) => (t.el.lastElementChild as HTMLElement).offsetWidth + (t.el.children[1] as HTMLElement).offsetWidth + 44
function place(cam: THREE.PerspectiveCamera) {
  const r = root!.getBoundingClientRect()
  const g = site.gl!.domElement.getBoundingClientRect()
  const list = [...tags.values()].sort((a, b) => b.rank - a.rank)
  taken.length = 0
  // Measured all together before anything is moved: one look at the page for each round, not one for each name.
  // What is hidden has no width.
  for (const t of list) if (!t.w && t.kind === 'name') { t.el.hidden = false; t.el.classList.remove('tight') }
  for (const t of list) if (!t.w && t.kind === 'name') t.w = wide(t)
  let away = false
  let far = false
  const spot = (t: Tag): [number, number] => { v.copy(t.at).applyMatrix4(ground.matrixWorld).project(cam); return [((v.x + 1) / 2) * g.width + g.left - r.left, ((1 - v.y) / 2) * g.height + g.top - r.top] }
  // Buttons first. The one in the hand keeps its place, the others go aside.
  grips.length = 0
  const small = r.width <= 800
  const above = over()
  const top = Math.max(66, document.querySelector('.tools')?.getBoundingClientRect().bottom ?? 0, (small && document.querySelector('.peek')?.getBoundingClientRect().bottom) || 0) - r.top
  const clear = (x: number, y: number) => x > 20 && x < r.width - 20 && y > top + 16 && y < r.height - floor() - 16 && !covering(x + r.left, y + r.top, above)
  const open = (x: number, y: number) => x > 26 && x < r.width - 26 && y > top + 30 && y < r.height - floor() - 28 && !covering(x + r.left, y + r.top, above)
  const all = list.filter((t) => t.kind === 'grip').sort((a, b) => +(b.el === held?.el) - +(a.el === held?.el) || +!!a.about - +!!b.about || b.rank - a.rank)
    .map((t) => { const [x, y] = spot(t); return { t, x, y, behind: v.z > 1 } })
  for (const q of all) q.t.out = !!q.t.edge && q.t.el !== held?.el && (q.behind || !clear(q.x, q.y))
  const dots = all.filter((q) => q.t.dot !== undefined).sort((a, b) => a.t.dot! - b.t.dot!)
  const look = all.find((q) => q.t.el.classList.contains('diamond'))
  const row = dots.length > 1 && !dots.some((q) => q.behind || q.t.el === held?.el) && inOrder(dots, ROOM[+!!dots[0].t.small], look ? [look.x, look.y] : [r.width / 2, 0], clear)
  if (row) for (const { t, x, y } of dots) grips.push([x + t.off![0], y + t.off![1], ROOM[+!!t.small]])
  for (const q of all.filter((q) => !q.t.out && !(row && q.t.dot !== undefined))) {
    const { t, x, y } = q
    if (q.behind) continue
    const r = ROOM[+!!t.small]
    // Of the open path nothing lies under the small picture or the buttons above and below, where a finger would meet those: it stands beside them,
    // with a line to its spot. What is out of the picture altogether stays there.
    const inside = x > 0 && y > 0 && x < root!.clientWidth && y < root!.clientHeight - floor() + 60
    if (t.el !== held?.el || !t.off) {
      const ok = !t.small && inside ? open : undefined
      const to = aside(x, y, r, ok)
      // Where a phone has no room left, the presses beside the dot stay away: the card has the same ones, right under the picture.
      t.full = !to && !!t.about && small
      if (t.full) { t.off = [0, 0]; continue }
      t.off = to ?? aside(x, y, 0.8 * r, ok) ?? [0, 0]
    }
    grips.push([x + t.off[0], y + t.off[1], r])
  }
  for (const { t, x, y, behind } of all.filter((q) => q.t.out)) {
    // What lies behind the eye is on the other side of the picture.
    const [a, b] = behind ? [r.width - x, 2 * r.height - y] : [x, y]
    const [px, py] = rim(a, b, [54, top + 26, r.width - 54, r.height - floor() - 46], (x, y) => !covering(x + r.left, y + r.top, above) && grips.every((g) => Math.hypot((g[0] - x) * 0.6, g[1] - y) > g[2] + 22))
    t.off = [px - x, py - y]
    grips.push([px, py, ROOM[1]])
    t.el.style.setProperty('--to', `${Math.atan2(b - py, a - px).toFixed(2)}rad`)
  }
  for (const { t, behind } of all) {
    const [x, y] = t.off ?? [0, 0]
    const far = Math.hypot(x, y)
    const led = !t.out && !behind && far > 14 && t.el !== held?.el
    if (t.el.classList.contains('led') !== led) t.el.classList.toggle('led', led)
    if (led) { t.el.style.setProperty('--far', `${far.toFixed(0)}px`); t.el.style.setProperty('--turn', `${Math.atan2(-y, -x).toFixed(2)}rad`) }
    if (t.el.classList.contains('out') !== t.out) { t.el.classList.toggle('out', t.out); t.el.title = t.out ? 'Outside of the picture. Press to go there' : '' }
  }
  words(all.filter((q) => !q.behind || q.t.out).map(({ t, x, y }) => ({ t, x: x + (t.off?.[0] ?? 0), y: y + (t.off?.[1] ?? 0) })), r, top - 6)
  for (const t of list) {
    let [x, y] = spot(t)
    if (t.any && (v.z > 1 || x < 60 || y < 100 || x > r.width - 60 || y > r.height - floor() || covered(x, y))) { t.at = nearestFree(t.any); [x, y] = spot(t) }
    // No room for a mere word: then only the broken line says it.
    const full = !!t.any && isPart(is().key) && (covered(x, y) || grips.some((g) => Math.abs(g[0] - x) < 90 && Math.abs(g[1] - y - 14) < 52))
    if (t.kind === 'grip' && t.off) { x += t.off[0]; y += t.off[1] }
    const behind = v.z > 1
    let hide = t.out ? false : full || t.full || behind || x < -20 || y < -20 || x > r.width + 20 || y > r.height + 20
    let tight = false
    far = false
    // The quiet ones do not stand under the bar.
    if (t.kind === 'grip' && t.small && !t.out && t.el !== held?.el) hide ||= y > r.height - floor() - 6
    if (t.edge && t.kind !== 'grip') {
      if (behind) [x, y] = [r.width - x, 2 * r.height - y]
      far = behind || x < 0 || y < 0 || x > r.width || y > r.height - floor()
      if (far) {
        hide = false
        t.el.style.setProperty('--to', `${Math.atan2(y - (r.height - floor()) / 2, x - r.width / 2).toFixed(2)}rad`)
      }
      // At the edge a name also says how much, on phones too: then it is wider.
      if (t.el.classList.contains('away') !== far) {
        t.el.classList.toggle('away', far)
        if (t.kind === 'name') { t.el.hidden = false; t.w = wide(t) }
      }
      if (t.kind === 'word' && far) { x = Math.min(r.width - 70, Math.max(70, x)); y = Math.min(r.height - floor() - 30, Math.max(130, y)) }
    }
    if (t.kind === 'name') {
      if (t.rank === 3) {
        away = far
        const w = Math.min(t.w, r.width - 20) / 2 + 6
        // Above its own buttons, never under them.
        for (let n = 0; n < 6; n++) { const b = grips.find((b) => Math.abs(b[0] - x) < t.w / 2 + 24 && b[1] + 24 > y - 68 && b[1] - 24 < y - 28); if (!b) break; y = b[1] + 2 }
        x = Math.min(r.width - w, Math.max(w, x))
        y = Math.min(r.height - floor() - 10, Math.max(134, y))
      }
      else if (t.edge) {
        if (far) {
          const w = t.w / 2 + 16
          x = Math.min(r.width - w, Math.max(w, x))
          y = Math.min(r.height - floor() - 10, Math.max(118, y))
          // Several may lie the same way: one below the other.
          const up = y > (r.height - floor()) / 2 ? -46 : 46
          for (let n = 0; n < 5 && taken.some((b) => x - w < b[2] && x + w > b[0] && y - 50 < b[3] && y - 10 > b[1]); n++) y += up
        }
      }
      // Not under the buttons above.
      else hide ||= y < (t.rank > 1 ? 112 : 66)
      if (!hide && t.rank > 1) {
        const w = t.w / 2
        const box: (typeof taken)[0] = t.rank === 3 ? [x - w, y - 68, x + w, y - 28] : [x - w, y - 50, x + w, y - 10]
        const over = () => taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])
        tight = t.rank < 3 && !far && over()
        // A little higher or lower there is often room; only then it becomes a point.
        for (const by of [-42, 42, -84, 84]) {
          if (!tight || y + by < 112 || y + by > r.height - floor() - 10) continue
          box[1] += by
          box[3] += by
          if (over()) { box[1] -= by; box[3] -= by } else { tight = false; y += by }
        }
        if (!tight) taken.push(box)
      }
      else if (!hide) hide = taken.some((b) => x > b[0] - 8 && x < b[2] + 8 && y > b[1] - 8 && y < b[3] + 8)
    } else if (!hide && t.kind === 'grip') taken.push([x - 22, y - 22, x + 22, y + 22])
    t.el.classList.toggle('tight', tight)
    if (t.el.hidden !== hide) t.el.hidden = hide
    if (!hide) t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
  }
  if (isPart(is().key)) {
    // Only those of the open part: the others are there beside it.
    away = list.some((t) => { if (t.kind !== 'grip' || t.small) return false; const [x, y] = spot(t); return t.el.hidden || x < 8 || y < 60 || x > r.width - 8 || y > r.height - floor() || (r.width <= 800 && covering(x, y)) })
  }
  if (is().away !== away) put({ away })
}
/** The part of the picture that lies under the panel on phones, or under the bar below. */
let low = 70
let strip: string | undefined
const floor = () => low
function step(_: number, cam: THREE.PerspectiveCamera) {
  if (group.parent !== ground) ground.add(group)
  const s = now()
  const q = is()
  // While the visit plays in the big picture they are seen in the small one.
  const { big } = usePeek.getState()
  // Under versions lies their strip, which is higher than the bar. Measured once the page has been laid out for it.
  if (strip !== document.body.dataset.comparing) { strip = document.body.dataset.comparing; low = floorOf() }
  const visible = !!root && editable(s.id!) && !q.hidden && !q.preview && (!s.raw || q.key === 'sphere') && !s.bare && !inWay(s) && !(s.camera === 'visitor' && (s.guest && !q.group)) && !useRide.getState().on && get().ready
  group.visible = visible && !big
  if (root && root.hidden === group.visible) root.hidden = !group.visible
  if (ball.parent !== group) group.add(ball)
  if (!visible) return void (key = '')
  pull()
  // In steps, so that the signs are not drawn anew in every picture of a zoom, and never while one is in the hand.
  if (!held) side.far = 1.4 ** Math.round(Math.log(Math.max(0.5, v.copy(scan.scope().mid).applyMatrix4(ground.matrixWorld).distanceTo(site.cam!.position))) / Math.log(1.4))
  if (!held && !q.key && Math.abs(Math.sin((azimuth() - side.az) / 2)) > 0.25) side.az = azimuth()
  if (!held) side.steep = Math.abs(cam.getWorldDirection(v).y) > 0.8
  const next = `${side.az.toFixed(2)}|${q.at}|${side.far}|${side.steep}|${beat()}|${q.key}|${q.group}|${q.more}|${q.dot}|${q.aim}|${q.placing}|${q.pond}|${running.on}|${site.cam!.aspect < 0.8}|${s.shots.length}`
  // When the camera comes to rest, some handles look for a better place.
  const at = cam.matrixWorld.elements.reduce((a, x) => a + Math.abs(x), 0)
  if (Math.abs(at - rested.at) > 1e-3) rested = { at, still: false }
  else if (!rested.still && !held) { rested.still = true; again = true }
  const e = s.drafts[s.id!] ?? s.saved[s.id!]
  if (again || next !== key || (eyes.length && !held && inside !== standing()) || e !== shownEntry || q.before !== wasBefore) {
    again = false
    key = next
    shownEntry = e
    wasBefore = q.before
    const c = ctx()
    if (c) build(c)
  }
  const d = q.key === 'sphere' ? ctx() : undefined
  wrap(d && sphere(d), cam, d && ballOf(d.e.scene) ? 'cuts' : d && stateOf('sphere', d.own, d.b).state === 'yours' ? 'would' : 'none')
  if (!big) place(cam)
}
let shownEntry: Entry | undefined
let rested = { at: 0, still: false }
let wasBefore = false

/** The element over the picture that carries names and buttons. null when it goes. */
export function board(el: HTMLElement | null) {
  for (const t of tags.values()) t.el.remove()
  tags.clear()
  root = el
  key = ''
  if (el) {
    after.add(step)
    const size = () => void (low = floorOf())
    size()
    addEventListener('resize', size)
  } else {
    after.delete(step)
    group.removeFromParent()
  }
}
// A press beside the handles only lets go of the one that was chosen.
presses.press = (e) => {
  if (!root || root.hidden) return false
  if (e && placed(e)) return true
  const { key, group } = is()
  // On the line of the path it moves the visit there.
  const share = e && (!group || group === 'simple') ? onLine(e) : undefined
  if (share !== undefined) {
    if (key !== 'path') { part('path'); tell({ part: 'look', partOf: now().id }) }
    put({ at: share })
    goTo(share)
    return true
  }
  if (!key) return false
  // With one of the five parts open a press beside its dots does nothing.
  if (!isPart(key)) choose()
  return true
}
// Another place: its own settings, nothing chosen.
useStudio.subscribe((a, b) => { if (a.id !== b.id) { cancel(); peek(b.id!); put({ key: undefined, ...(isPart(is().key) && { group: undefined }), before: false, dot: 0, aim: false, at: undefined, pond: 0, placing: undefined, note: undefined }) } })
useHandles.subscribe((a, b) => { if (a.key !== b.key && a.key && site.cam) side.az = azimuth() })
/** For tests. */
export const seen = () => ({ tags: [...tags].map(([id, t]) => ({ id, hidden: t.el.hidden, out: !!t.out, at: t.at.toArray(), box: t.el.getBoundingClientRect().toJSON() as DOMRect })), lines: drawn.length, items: all().length })
