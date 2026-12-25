import * as THREE from 'three'
import type { Vec3 } from '../journey'
import { lens } from '../world/way'
import type { Seen } from './arrive'
import { ground, here, ndc, reach, site } from './frame'
import { refit, tall } from './geo'
import { glide, take, visitor } from './move/handover'
import { body, forget, hands, nudge, remember, stands, wake, whole } from './move/move'
import * as photos from './photos'
import { now, tell } from './state'
import { arrive } from './world'

// Who holds the camera: the site's own rig (visitor), the hand (free, see move/), or a photo. Free is in metres from the
// place; the rig waits in the scan meanwhile, and would otherwise write over the position in every frame.

/** The visitor's lens, in degrees: wider on upright screens, see rig.ts. */
export const siteLens = () => lens((site.cam?.aspect ?? 1) < 0.8, 1)

/** What is on screen now, in metres from the place. In a photo the point looked at is `far` metres away. */
export function seen(far = 60): { eye: THREE.Vector3; look: THREE.Vector3 } | undefined {
  const { stage, cam } = site
  if (!here() || !stage || !cam) return
  const { camera } = now()
  if (camera === 'free') return stands()
  if (camera === 'visitor') far = stage.rig.pose.dist / ground.scale.x
  const eye = ground.worldToLocal(cam.position.clone())
  return { eye, look: cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(far).add(eye) }
}

/** For an arrival view or a camera path: what the site has to be told to show this picture. */
export function capture(): Seen | undefined {
  const s = seen()
  const p = here()
  const { stage, cam } = site
  if (!s || !p || !stage || !cam) return
  const { shot, shots, lenses } = now()
  if (now().camera === 'photo' && shots[shot]) {
    const way = s.look.clone().sub(s.eye).normalize()
    const own = tall(lenses[shots[shot].lens])
    // The splat in the middle of the picture; if there is none, the height of the place's own view.
    let far = reach(new THREE.Raycaster(ground.localToWorld(s.eye.clone()), way), 1)
    if (far === undefined) far = ((p.view?.focus?.[1] ?? 5) - s.eye.y) / way.y
    if (!(far > 2 && far < 900)) far = stage.splats.foot(p).entry
    s.look.copy(s.eye).addScaledVector(way, far)
    s.eye.copy(s.look).addScaledVector(way, -refit(far, own, siteLens()))
  }
  const high = s.eye.y + stage.splats.base(p) - stage.terrain.height(p.x + s.eye.x, p.z + s.eye.z)
  return { eye: s.eye.toArray(), look: s.look.toArray(), high }
}

/** The site's own camera, from where one stands. guest: it stays with it, also when the picture is touched. */
export function toVisitor(guest = now().guest) {
  if (now().camera === 'free') {
    remember()
    visitor(body.at)
  }
  photos.drop()
  tell({ camera: 'visitor', guest })
}
/** Goes on from the picture on screen. */
export function toFree() {
  tell({ guest: false })
  if (now().camera === 'photo') return photos.leave('free')
  take(true)
}
export function lookFrom(eye: Vec3, look: Vec3) {
  // Out of a photo this is no jump: the picture goes on from there.
  if (now().camera !== 'photo') remember()
  photos.drop()
  body.look(new THREE.Vector3(...eye), new THREE.Vector3(...look))
  forget()
  tell({ camera: 'free', guest: false })
}
export { nudge }

/** "Reset view": as a visitor arrives, or from the photo that sees most of the place. */
export function home() {
  const p = here()
  if (!p) return
  if (now().camera === 'visitor') return arrive(p)
  const s = photos.start()
  if (!s) return whole()
  remember()
  body.flyTo(s.eye, s.look)
  forget()
}

/** Once per frame, after the rig has placed the visitor's camera. */
export function step(dt: number, cam: THREE.PerspectiveCamera) {
  const { camera } = now()
  wake(dt, cam, camera)
  if (camera === 'photo') photos.look(dt, cam)
  else if (camera === 'visitor') glide(dt, cam)
}

// ---- the hand
/** In a photo one finger or button moves it, and two bring it nearer. Anywhere a press without a drag marks a spot. */
function hand(el: HTMLElement, on: () => boolean) {
  const held = new Map<number, PointerEvent>()
  let began: PointerEvent
  let moved = false
  const down = (e: PointerEvent) => {
    if (!on()) return
    if (held.size) moved = true
    else {
      began = e
      moved = e.button !== 0
    }
    held.set(e.pointerId, e)
    if (now().camera === 'photo') el.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    const was = held.get(e.pointerId)
    if (!was) return void (here() && photos.point(e, el))
    if (Math.hypot(e.clientX - began.clientX, e.clientY - began.clientY) > 6) moved = true
    if (now().camera === 'photo' && moved) {
      if (held.size === 1) photos.slide(ndc(e).sub(ndc(was)))
      else {
        const other = [...held].find(([k]) => k !== e.pointerId)![1]
        const gap = (p: PointerEvent) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY)
        photos.closer(ndc(e).add(ndc(other)).multiplyScalar(0.5), gap(e) / Math.max(1, gap(was)))
      }
    }
    held.set(e.pointerId, e)
  }
  const up = (e: PointerEvent) => {
    if (held.delete(e.pointerId) && !held.size && !moved && e.type === 'pointerup' && on()) photos.press(e)
    if (e.type === 'pointercancel') moved = true
  }
  const wheel = (e: WheelEvent) => {
    if (!on()) return
    e.preventDefault()
    e.stopPropagation()
    // A pinch on a trackpad comes in much smaller steps than a wheel.
    photos.closer(ndc(e), Math.exp(-e.deltaY * (e.deltaMode === 1 ? 33 : 1) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.011 : 0.0015)))
  }
  // Safari on a Mac.
  let scale = 1
  const pinch = (e: Event) => {
    const g = e as MouseEvent & { scale: number }
    if (on() && !held.size && e.type === 'gesturechange') photos.closer(ndc(g), g.scale / scale)
    scale = e.type === 'gesturechange' ? g.scale : 1
  }
  const all: [string, (e: never) => void][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]]
  if (el !== site.gl?.domElement) all.push(['wheel', wheel], ['gesturestart', pinch], ['gesturechange', pinch])
  for (const [k, f] of all) el.addEventListener(k, f as EventListener, { passive: false })
  return () => {
    for (const [k, f] of all) el.removeEventListener(k, f as EventListener)
  }
}
/** The visitor's picture itself, for marking spots there too. */
export const canvas = (el: HTMLElement) => hand(el, () => !!here() && now().camera === 'visitor')

let off: (() => void) | undefined
/** The pane over the picture that takes the hand, except while the studio is looked at as a visitor. null when it goes. */
export function glass(el: HTMLElement | null) {
  off?.()
  off = undefined
  if (!el) return
  const loose = hand(el, () => now().camera === 'photo')
  // Before the site hears them, or it would walk on with every arrow.
  addEventListener('keydown', keys, true)
  const free = hands(el)
  off = () => {
    loose()
    free()
    removeEventListener('keydown', keys, true)
  }
}
function keys(e: KeyboardEvent) {
  const { camera, bare, guest, pointing } = now()
  if (!here() || pointing || (camera === 'visitor' && guest) || e.altKey || e.ctrlKey || e.metaKey) return
  const on = e.target as HTMLElement
  const typing = on.closest?.('input, textarea, select, dialog')
  // From a comment being written, Escape first only leaves the field.
  if (camera === 'photo' && !bare && e.key === 'Escape' && !on.closest?.('dialog')) on.closest?.('textarea') ? on.blur() : photos.leave()
  else if (camera === 'photo' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing && !on.closest?.('[role=tab]')) photos.hop(e.key === 'ArrowLeft' ? -1 : 1)
  else {
    // Buttons and fields of the panel keep their keys; the panel itself keeps them from the site. move/grip.ts hears them all the same.
    if (!typing && !on.closest?.('button, a, summary')) e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopImmediatePropagation()
}

/** For tests, which find them under window.studio.camera. */
export * as move from './move/move'
export * as scan from './move/scan'
