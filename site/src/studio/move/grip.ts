import { comparing, now } from '../state'
import * as THREE from 'three'
import { REDUCED_MOTION } from '../../config'
import { ndc, site } from '../frame'
import type { Body } from './body'
import * as scan from './scan'
import { type Device, type Wish, notches, teller } from './wheel'

// Mouse, trackpad, fingers and keys, turned into the movements of body.ts.
//   mouse     left turns, right or Shift+left moves, wheel zooms
//   trackpad  press and drag turns, two fingers move (with Shift: turn), pinch zooms, twist turns
//   fingers   one turns, two move, zoom and twist
//   everyone  pressing a spot twice: from then on everything turns around it

export interface Hooks {
  /** May the hand move the camera now? Takes it over from the visitor's, without moving it. */
  take: () => boolean
  /** Does it have it? */
  own: () => boolean
  /** Pressed once without moving. */
  press: (e: PointerEvent) => void
  /** Whole place. */
  whole: () => void
  /** Puts the drawn camera where the body is: between two frames it may have moved on already. */
  sync: () => void
  /** Before a jump, so that "Last view" finds this one again. */
  jump: () => void
}
const WISH = 'camino-studio-scroll'
const safari = /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent)
const mac = /mac/i.test(navigator.platform)
export const wish = {
  get: (): Wish => {
    try {
      return (localStorage.getItem(WISH) as Wish) || 'auto'
    } catch {
      return 'auto'
    }
  },
  set: (w: Wish) => {
    try {
      localStorage.setItem(WISH, w)
    } catch {
      // Then it is found out again next time.
    }
  },
}
interface Finger {
  x: number
  y: number
  type: string
}

export function grip(el: HTMLElement, body: Body, hooks: Hooks) {
  const held = new Map<number, Finger>()
  let first: PointerEvent | undefined
  let mode: 'none' | 'turn' | 'move' | 'pinch' = 'none'
  let spot: THREE.Vector3 | undefined
  /** The one that was pressed twice. */
  let fixed: THREE.Vector3 | undefined
  let trail: { t: number; x: number; y: number }[] = []
  const rect = () => site.gl!.domElement.getBoundingClientRect()
  const at = (x: number, y: number) => ndc({ clientX: x, clientY: y })
  /** Radians for each dot of the screen: the height of the picture is a little more than half a turn. */
  const pace = () => Math.min(0.0085, Math.max(0.0045, 4.6 / rect().height))

  // ---- the mark
  const mark = document.createElement('i')
  mark.className = 'spot'
  el.append(mark)
  let shown = 0
  const show = (p: THREE.Vector3 | undefined) => {
    spot = p
    if (p) shown = performance.now()
  }

  /** What to hold on to under a point of the picture. In the sky, and far outside of the place, something as far as the place. */
  function hold(x: number, y: number): THREE.Vector3 {
    hooks.sync()
    const c = at(x, y)
    const { mid, size } = scan.scope_()
    const p = scan.spot(c)
    const far = body.at.distanceTo(mid) + size * 1.2
    if (p && p.distanceTo(body.at) <= far) {
      body.notice(p)
      return p
    }
    return body.way(c.x, c.y).multiplyScalar(p ? far : Math.min(body.dist, far)).add(body.at)
  }
  /** What everything turns around: the spot pressed twice, or the one under the hand. */
  const around = (x: number, y: number) => fixed ?? hold(x, y)
  const centre = () => {
    const r = rect()
    const c = body.seen(body.at.clone().add(body.ahead()))
    return { x: r.left + ((c.x + 1) / 2) * r.width, y: r.top + ((1 - c.y) / 2) * r.height }
  }

  // ---- pointers
  let pair: { d: number; a: number; x: number; y: number; twist: number } | undefined
  const measure = () => {
    const [a, b] = [...held.values()]
    return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
  function begin(e: { x: number; y: number }, next: typeof mode) {
    mode = next
    trail = []
    body.stop()
    body.letGo()
    if (mode === 'turn') show(around(e.x, e.y))
    else {
      fixed = undefined
      const p = hold(e.x, e.y)
      const c = at(e.x, e.y)
      body.hold(p, c.x, c.y)
      show(p)
    }
  }
  const down = (e: PointerEvent) => {
    if (!hooks.own() && !hooks.take()) return
    el.setPointerCapture(e.pointerId)
    held.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType })
    // Touching the picture holds it still.
    body.stop()
    if (held.size === 1) {
      first = e
      mode = 'none'
    } else {
      first = undefined
      if (held.size === 2) {
        const m = measure()
        pair = { ...m, twist: 0 }
        begin(m, 'pinch')
      }
    }
  }
  const move = (e: PointerEvent) => {
    const f = held.get(e.pointerId)
    if (!f) return
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y]
    if (held.size === 1 && mode === 'none') {
      if (!first || Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) < (e.pointerType === 'touch' ? 8 : 4)) return
      // It counts from here, so that nothing jumps by those few dots.
      f.x = e.clientX
      f.y = e.clientY
      const drag = (e.buttons & 6) !== 0 || e.shiftKey || e.ctrlKey || e.metaKey
      first = undefined
      return begin(f, drag ? 'move' : 'turn')
    }
    if (!dx && !dy) return
    f.x = e.clientX
    f.y = e.clientY
    trail.push({ t: e.timeStamp, x: f.x, y: f.y })
    if (trail.length > 12) trail.shift()
    if (held.size === 1 && mode === 'turn' && spot) body.turn(spot, -dx * pace(), dy * pace())
    else if (held.size === 1 && mode === 'move') {
      const c = at(f.x, f.y)
      body.drag(c.x, c.y)
    } else if (held.size === 2 && mode === 'pinch' && pair && spot) {
      const m = measure()
      const was = pair
      pair = { ...m, twist: was.twist }
      body.zoom(spot, was.d / m.d)
      // Fingers that pinch always turn a little: that only counts once it is meant.
      const a = Math.atan2(Math.sin(m.a - was.a), Math.cos(m.a - was.a))
      const before = was.twist
      pair.twist = Math.abs(before) >= 0.14 ? before : before + a
      if (Math.abs(before) >= 0.14) body.turn(spot, a, 0)
      const c = at(m.x, m.y)
      body.hold(spot, ...(body.seen(spot).toArray() as [number, number]))
      body.drag(c.x, c.y)
    }
    shown = performance.now()
  }
  const up = (e: PointerEvent) => {
    if (!held.delete(e.pointerId)) return
    if (held.size === 1) {
      // One finger stays: it goes on by turning, from where it is, once it has clearly moved.
      const [f] = held.values()
      pair = undefined
      body.letGo()
      mode = 'none'
      trail = []
      first = { ...pick(e), clientX: f.x, clientY: f.y } as PointerEvent
      stale = true
      return
    }
    if (held.size) return
    const was = mode
    mode = 'none'
    if (first && !stale && e.type === 'pointerup') pressed(e)
    else if (spot && (was === 'turn' || was === 'move') && e.type === 'pointerup') {
      // How fast it was at the end; standing still before letting go means staying there.
      const now_ = e.timeStamp
      const l = trail.filter((q) => now_ - q.t < 90)
      const [a, b] = [l[0], l[l.length - 1]]
      const s = a && b && b.t > a.t && now_ - b.t < 50 ? (b.t - a.t) / 1000 : 0
      const [vx, vy] = s > 0.012 ? [(b.x - a.x) / s, (b.y - a.y) / s] : [0, 0]
      const most = (v: number, m: number) => Math.max(-m, Math.min(m, v))
      const r = rect()
      if (was === 'turn') body.loose('turn', spot, most(-vx * pace(), 4), most(vy * pace(), 3))
      else body.loose('drag', spot, most((vx * 2) / r.width, 5), most((-vy * 2) / r.height, 5))
    } else body.letGo()
    first = undefined
    stale = false
  }
  /** The finger that is left over after two is not a press. */
  let stale = false
  const pick = (e: PointerEvent) => ({ pointerId: e.pointerId, pointerType: e.pointerType, button: 0 })

  // ---- once or twice
  let last: { t: number; x: number; y: number; timer: number } | undefined
  function pressed(e: PointerEvent) {
    if (e.button !== 0) return
    // A problem is pointed out with one press.
    if (now().pointing) return hooks.press(e)
    // When it happened, not when there was time to look at it.
    const t = e.timeStamp
    if (last && t - last.t < 330 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < (e.pointerType === 'touch' ? 28 : 10)) {
      clearTimeout(last.timer)
      last = undefined
      return twice(e.clientX, e.clientY)
    }
    // Waits a moment: it may become the first of two.
    last = { t, x: e.clientX, y: e.clientY, timer: window.setTimeout(() => hooks.press(e), 340) }
  }
  /** From now on everything turns around this spot. It comes to the middle by turning the head: the camera itself stays. */
  function twice(x: number, y: number) {
    const p = scan.spot(at(x, y))
    if (!p || (!hooks.own() && !hooks.take())) return void (fixed = undefined)
    hooks.jump()
    fixed = p
    const v = body.at.clone().sub(p)
    const dist = v.length()
    body.fly({ at: body.at.clone(), dist, az: Math.atan2(v.x, v.z), pitch: Math.asin(v.y / dist) }, 0.5)
    show(p)
  }

  // ---- wheel and trackpad
  const tell = teller(mac ? 'pad' : 'wheel', safari)
  let slide: { x: number; y: number; sx: number; sy: number; device: Device | 'pinch'; turn: boolean } | undefined
  let calm = 0
  /** Does it belong to the picture? What lies over it as well, but not the panel and the lists. */
  const mine = (e: Event) => {
    const on = e.target as HTMLElement
    return on === el || (!!on.closest?.('.picture, .tools, .views, #root > div, canvas') && !on.closest?.('.panel, dialog, .scrolls'))
  }
  const wheel = (e: WheelEvent) => {
    if (!mine(e)) {
      // A pinch over the panel would blow up the whole page.
      if (e.ctrlKey && !(e.target as HTMLElement).closest?.('dialog')) e.preventDefault()
      return
    }
    if (!hooks.own() && !hooks.take()) return
    // Neither the page nor the walk hears it: no zoom of the browser, no page back.
    e.preventDefault()
    e.stopImmediatePropagation()
    if (held.size) return
    const { device, fresh } = tell(e)
    const chosen = wish.get()
    const kind = e.ctrlKey || e.metaKey ? 'pinch' : chosen === 'auto' ? device : chosen
    const turn = kind === 'pad' && (e.shiftKey || e.altKey)
    if (fresh || !slide || slide.device !== kind || slide.turn !== turn || Math.hypot(e.clientX - slide.x, e.clientY - slide.y) > 6) {
      body.stop()
      body.letGo()
      if (kind === 'pad' && !turn) fixed = undefined
      const p = kind === 'pad' && !turn ? hold(e.clientX, e.clientY) : turn ? around(e.clientX, e.clientY) : hold(e.clientX, e.clientY)
      show(p)
      slide = { x: e.clientX, y: e.clientY, sx: 0, sy: 0, device: kind, turn }
      if (kind === 'pad' && !turn) grab(p)
    }
    clearTimeout(calm)
    calm = window.setTimeout(() => {
      slide = undefined
      if (!held.size) body.letGo()
    }, 220)
    shown = performance.now()
    if (!spot) return
    if (kind === 'pinch') {
      const big = Math.abs(e.deltaY) > 40 || e.deltaMode !== 0
      return big ? body.nearer(spot, 1.17 ** notches(e)) : body.zoom(spot, Math.exp(e.deltaY * 0.011))
    }
    if (kind === 'wheel') return body.nearer(spot, 1.17 ** notches(e))
    const lines = e.deltaMode === 1 ? 16 : 1
    if (turn) return body.turn(spot, e.deltaX * lines * pace() * 0.8, -(e.deltaY || 0) * lines * pace() * 0.8)
    slide.sx -= e.deltaX * lines
    slide.sy -= e.deltaY * lines
    const c = at(slide.x + slide.sx, slide.y + slide.sy)
    body.drag(c.x, c.y)
    // What was held has gone a long way: take hold of what is under the pointer now.
    if (Math.hypot(slide.sx, slide.sy) > rect().height * 0.4) {
      slide.sx = slide.sy = 0
      const p = hold(slide.x, slide.y)
      show(p)
      grab(p)
    }
  }
  const grab = (p: THREE.Vector3) => {
    const c = at(slide!.x, slide!.y)
    body.hold(p, c.x, c.y)
  }

  // ---- Safari on a Mac has its own events for pinching and twisting
  type Gesture = UIEvent & { scale: number; rotation: number; clientX: number; clientY: number }
  let gesture: { scale: number; rotation: number; twist: boolean } | undefined
  const pinched = (e: Event) => {
    const g = e as Gesture
    if (!mine(e) && e.type !== 'gesturechange') return e.preventDefault()
    e.preventDefault()
    // On an iPhone these come on top of the fingers, which are looked after already.
    if ([...held.values()].some((f) => f.type === 'touch')) return void (gesture = undefined)
    if (e.type === 'gesturestart') {
      if (!hooks.own() && !hooks.take()) return
      body.stop()
      body.letGo()
      show(hold(g.clientX, g.clientY))
      gesture = { scale: 1, rotation: 0, twist: false }
    } else if (gesture && spot) {
      body.zoom(spot, gesture.scale / Math.max(0.01, g.scale))
      if (gesture.twist) body.turn(spot, ((g.rotation - gesture.rotation) * Math.PI) / 180, 0)
      const twist = gesture.twist || Math.abs(g.rotation) > 8
      gesture = { scale: Math.max(0.01, g.scale), rotation: g.rotation, twist }
      shown = performance.now()
    }
    if (e.type === 'gestureend') gesture = undefined
  }

  // ---- keys: arrows turn, W A S D walk, Q and E go down and up, plus and minus zoom, F shows the whole place
  const pressing = new Set<string>()
  /** Pressed since the last picture. On a slow screen it may be let go before the next one, and still counts. */
  const tapped = new Set<string>()
  const MOVES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'])
  const pushed = new THREE.Vector3()
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const on = e.target as HTMLElement
    if (on.closest?.('textarea, select, dialog, [contenteditable]') || (on.closest?.('input') && (on as HTMLInputElement).type !== 'checkbox')) return
    // Lists of the panel use their arrows themselves.
    if (e.code.startsWith('Arrow') && (comparing() || on.closest?.('[role=tab], [role=tablist], [role=radio], [role=listbox], .strip, .grip'))) return
    const whole = e.key === 'f' || e.key === 'F'
    const plus = e.key === '+' || e.key === '='
    const minus = e.key === '-' || e.key === '_'
    if (!whole && !plus && !minus && !MOVES.has(e.code)) return
    if (!hooks.own() && !hooks.take()) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (whole) return void (e.repeat || hooks.whole())
    const c = centre()
    if (plus || minus) {
      if (!body.moving || !spot) show(fixed ?? hold(c.x, c.y))
      body.nearer(spot!, plus ? 0.8 : 1.25)
      return void (shown = performance.now())
    }
    if (!pressing.size && !held.size) {
      body.stop()
      body.letGo()
      if (e.code.startsWith('Arrow')) show(around(c.x, c.y))
      else {
        fixed = undefined
        spot = undefined
      }
    }
    pressing.add(e.code)
    tapped.add(e.code)
  }
  const released = (e: KeyboardEvent) => void pressing.delete(e.code)
  const dropAll = () => {
    pressing.clear()
    // A pointer that was lost with the window never comes back.
    if (!document.hasFocus()) {
      held.clear()
      mode = 'none'
      first = undefined
      body.letGo()
    }
  }
  const drift = new THREE.Vector2()
  function keysStep(dt: number) {
    const on = (k: string) => +(pressing.has(k) || tapped.has(k))
    const turnBy = new THREE.Vector2(on('ArrowRight') - on('ArrowLeft'), on('ArrowUp') - on('ArrowDown'))
    const walk = new THREE.Vector3(on('KeyD') - on('KeyA'), on('KeyE') - on('KeyQ'), on('KeyS') - on('KeyW'))
    tapped.clear()
    if (walk.lengthSq() > 1) walk.normalize()
    // Gets going and stops gently.
    const k = REDUCED_MOTION ? 1 : 1 - Math.exp(-dt / 0.09)
    drift.lerp(turnBy, k)
    pushed.lerp(walk, k)
    if (drift.length() > 0.01) {
      if (!spot) {
        const c = centre()
        show(around(c.x, c.y))
      }
      body.turn(spot!, drift.x * 1.3 * dt, drift.y * 1.0 * dt)
      shown = performance.now()
    } else drift.set(0, 0)
    if (pushed.length() > 0.01) {
      const speed = Math.min(Math.max(body.dist, scan.scope_().size * 0.08), scan.scope_().size * 3) * 0.7 * dt
      body.go(new THREE.Vector3(pushed.x, 0, pushed.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), body.az).setY(pushed.y).multiplyScalar(speed))
    } else pushed.set(0, 0, 0)
  }

  const menu = (e: Event) => e.preventDefault()
  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('contextmenu', menu)
  // On the window and before anyone else: buttons and names lie over the picture.
  addEventListener('wheel', wheel, { passive: false, capture: true })
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(g, pinched, { passive: false, capture: true })
  addEventListener('keydown', key, true)
  addEventListener('keyup', released, true)
  addEventListener('blur', dropAll)

  return {
    /** Once per frame, before the camera is read. */
    step(dt: number) {
      if (!hooks.own()) return void (pressing.clear(), tapped.clear())
      keysStep(dt)
    },
    /** After it: the mark goes where its spot is. */
    after(cam: THREE.PerspectiveCamera, toWorld: THREE.Matrix4) {
      const p = spot ?? fixed
      const busy = body.moving || mode !== 'none' || pressing.size > 0
      if (busy) shown = performance.now()
      const on = hooks.own() && !!p && (!!fixed || performance.now() - shown < 350)
      if (on) {
        const v = p.clone().applyMatrix4(toWorld).project(cam)
        const r = el.getBoundingClientRect()
        const c = rect()
        mark.style.transform = `translate(${(((v.x + 1) / 2) * c.width + c.left - r.left).toFixed(1)}px, ${(((1 - v.y) / 2) * c.height + c.top - r.top).toFixed(1)}px)`
        mark.dataset.fixed = String(!!fixed && !busy)
      }
      const cls = on ? 'spot on' : 'spot'
      if (mark.className !== cls) mark.className = cls
    },
    get busy() {
      return body.moving || held.size > 0 || pressing.size > 0 || tapped.size > 0 || drift.lengthSq() > 0 || pushed.lengthSq() > 0 || !!slide || !!gesture
    },
    get spot() {
      return spot
    },
    get fixed() {
      return fixed
    },
    /** The scan moved, or another place was opened. */
    shift(d: THREE.Vector3) {
      // The same vector may be held twice.
      for (const p of new Set([spot, fixed])) p?.add(d)
    },
    forget() {
      spot = fixed = undefined
      body.letGo()
    },
    off() {
      clearTimeout(calm)
      if (last) clearTimeout(last.timer)
      mark.remove()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('contextmenu', menu)
      removeEventListener('wheel', wheel, { capture: true })
      for (const g of ['gesturestart', 'gesturechange', 'gestureend']) removeEventListener(g, pinched, { capture: true })
      removeEventListener('keydown', key, true)
      removeEventListener('keyup', released, true)
      removeEventListener('blur', dropAll)
    },
  }
}
