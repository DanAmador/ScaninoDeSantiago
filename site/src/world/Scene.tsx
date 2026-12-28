import { useFrame, useStore as useCanvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { DEFAULT_METRES_PER_UNIT, PHONE } from '../config'
import { type PlaceNode, type VisitNode, type World, locate } from '../journey'
import { later } from '../net'
import { remember, resumeAt, watch } from '../recover'
import { get, set } from '../store'
import { arrivalOf } from '../ui/words'
import { focused } from './focus'
import { Finder } from './finder'
import { Hall } from './hall'
import { Houses } from './house'
import { Light } from './light'
import { Markers, PathRibbon, makeSky } from './path'
import { Rig } from './rig'
import { Scenery } from './scenery'
import { U, near } from './shared'
import { largest } from './setup'
import { hit, points } from './sight'
import { Slide, slack, slides } from './slide'
import { Splats } from './splats'
import { type Box, Terrain } from './terrain'
import { Towns } from './towns'
import { waters } from './water/waters'
import { houseOf } from '../ui/words'

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** True heights up to 25 km away, which covers the whole guided path. Seen from space-like distances
 *  the hills (474 m over 220 km) would vanish, so the overview draws them twice as high. */
const exaggeration = (d: number) => {
  const l = Math.log(d)
  return 1 + ss(Math.log(25000), Math.log(180000), l)
}

const WHITE = new THREE.Vector3(1, 1, 1)
export const rigRef: { current?: Rig } = {}
export type Stage = { terrain: Terrain; towns: Towns; houses: Houses; ribbon: PathRibbon; markers: Markers; splats: Splats; rig: Rig; scenery: Scenery; finder: Finder; sky: THREE.Mesh; light: Light; origin: { x: number; z: number }; goal?: ReturnType<typeof arrivalOf> }
/** For the studio: called in every frame once the camera is placed, before anything is drawn from it. */
export const onView: { current?: (w: Stage, camera: THREE.PerspectiveCamera, dt: number, gl: THREE.WebGLRenderer) => void } = {}
/** For the end of some work, but not for ever, and hardly at all once start has been pressed. */
const bide = async (work: Promise<unknown>) => {
  let over = false
  void work.finally(() => (over = true))
  for (let ms = 0; !over && ms < (get().waiting ? 1500 : 8000); ms += 50) await new Promise((r) => setTimeout(r, 50))
}

/** Land and houses around the walk, and where it is going to come down. Behind the still picture nobody sees them rise, so there they stand at once. */
function lay({ terrain, towns, rig, origin }: Stage, dt = 3) {
  const at = [rig.pose.x, rig.pose.z, rig.pose.dist, origin.x, origin.z, rig.coming()] as const
  terrain.update(dt, ...at)
  towns.update(dt, ...at)
}

export function Scene({ world, labels }: { world: World; labels: React.RefObject<HTMLDivElement | null> }) {
  const { gl, scene, camera, size } = useThree()
  const [ready, setReady] = useState(false)
  const canvas = useCanvas()
  const w = useMemo(() => {
    const terrain = new Terrain(world.terrain)
    const ribbon = new PathRibbon(world.route, terrain, world.places.filter((p) => p.splat))
    const markers = new Markers(world.places, terrain)
    const splats = new Splats(gl, terrain, world.places, world.info)
    const towns = new Towns(terrain)
    splats.clear = towns.clear.value
    const houses = new Houses(world.places, towns)
    towns.group.add(houses.group)
    const hall = new Hall(world.buildings, terrain, towns)
    towns.group.add(hall.group)
    splats.hall = hall
    towns.more = (x, z) => houses.covers(x, z) || hall.covers(x, z)
    /** What one stands on: the land, or the floor of a building. */
    const height = (x: number, z: number) => hall.foot(x, z, terrain.height(x, z))
    const rig = new Rig(world)
    rig.foot = (p) => splats.foot(p)
    rig.formed = (p) => splats.formOf(p.id)
    rig.base = (p) => splats.base(p)
    // Its house on the map makes way for it.
    rig.roof = (x, z) => (hall.covers(x, z, 1) ? -1e4 : towns.top(x, z))
    rig.part = (...sight) => towns.part(splats.grounds, ...sight)
    const scenery = new Scenery(world, terrain, towns, splats, gl)
    const sky = makeSky()
    const origin = { x: 0, z: 0 }
    const finder = new Finder(splats, { height: (x, z) => terrain.height(x, z), roof: towns.roof }, origin)
    return { terrain, towns, houses, hall, height, ribbon, markers, splats, rig, scenery, finder, sky, light: new Light(), origin, goal: arrivalOf(world) }
  }, [world, gl])

  useEffect(() => {
    rigRef.current = w.rig
    // Only in a build made for scripts/try-wide.mjs.
    if (import.meta.env.VITE_TRY) Object.assign(window, { camino: w })
    const at = locate(world, location.hash, history.state?.s)
    // After a fall the walk goes on where it was, unless the address leads somewhere else.
    if (!(resumeAt !== undefined && w.rig.resume(resumeAt, at)) && at) w.rig.arrive(at)
    const drape = (where?: Box[], moving = false) => {
      w.ribbon.drape(where)
      w.markers.drape()
      if (where) w.towns.reseat(where)
      w.scenery.relay(where, moving)
    }
    w.terrain.onChange = drape
    let over = false
    // Everything heavy happens behind the still picture of the opening.
    const prepare = async () => {
      set({ progress: 0.1 })
      /** Each part that is done counts for about as much of the bar as it takes of the time. */
      const done = (share: number) => () => !over && !begun.current && set({ progress: get().progress + share })
      const all = new THREE.Group().add(w.sky, w.terrain.group, w.towns.group, w.ribbon.group, w.markers.group, w.splats.group, ...w.scenery.samples())
      const samples = [...w.terrain.samples(), ...w.towns.samples()]
      all.add(...samples)
      void w.terrain.loadCoast().catch((e) => console.warn('no shoreline', e))
      const cover = w.terrain.loadCover().catch((e) => console.warn('no ground types', e)).finally(done(0.05))
      const land = w.terrain.loadCoarse().then(done(0.1))
      // Preparing the shaders takes seconds on a phone, in which line and processor would be idle. So the land and the houses of the first stretch
      // are built meanwhile, and its scan is made ready: after what every stretch needs, or a slow line would bring that later.
      const build = () => {
        if (over || begun.current) return
        lay(w)
        requestAnimationFrame(build)
      }
      void bide(Promise.allSettled([land, cover])).then(() => {
        if (over) return
        // Towns are extra and may be missing.
        w.towns.load().then((c) => c && set({ townCredit: c }), (e) => console.warn('no towns', e)).finally(() => (done(0.05)(), (begun.towns = true)))
        const scan = get().active ?? w.rig.ahead()
        if (scan) void w.splats.early(scan).then(done(0.05))
        drape()
        build()
      })
      const shaders = gl.compileAsync(all, camera).catch(() => {}).finally(done(0.25))
      for (let again = false; !over; again = true)
        try {
          await (again ? w.terrain.loadCoarse() : land)
          break
        } catch (e) {
          console.warn('no land', e)
          set({ offline: true })
          await later(5000)
        }
      set({ offline: false })
      await bide(shaders)
      if (over) return
      await bide(cover)
      if (over) return
      all.remove(...samples)
      scene.add(...all.children)
      begun.current = performance.now()
      setReady(true)
      set({ progress: 0.6 })
    }
    void prepare()
    const unwatch = watch(gl.domElement)
    if (import.meta.env.DEV) Object.assign(window, { camino: { ...w, waters, world, get, set, gl, camera, U, DEFAULT_METRES_PER_UNIT } })
    return () => {
      over = true
      unwatch()
      scene.remove(w.sky, w.terrain.group, w.towns.group, w.ribbon.group, w.markers.group, w.splats.group, w.scenery.companion.group)
      w.scenery.dispose()
      w.finder.dispose()
      w.houses.dispose()
      w.splats.dispose()
    }
  }, [w, world, scene, gl, camera])

  // A canvas that changes size is emptied. It is drawn again at once, or it would be dark for a frame.
  useEffect(() => canvas.subscribe((a, b) => a.size !== b.size && ready && gl.render(scene, camera)), [canvas, ready, gl, scene, camera])

  // ---- pointer, wheel, keys
  useEffect(() => {
    const el = gl.domElement
    const cam = camera as THREE.PerspectiveCamera
    const fov = () => (cam.fov * Math.PI) / 180
    const ray = new THREE.Raycaster()
    const under = (cx: number, cy: number) => {
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1)), cam)
      const y = w.terrain.height(w.rig.pose.x, w.rig.pose.z) * U.uExag.value
      const t = (y - ray.ray.origin.y) / ray.ray.direction.y
      if (!(t > 0)) return
      const p = ray.ray.at(t, new THREE.Vector3())
      return { x: p.x + w.origin.x, z: p.z + w.origin.z }
    }
    /** The spot under a finger or the pointer, for exploring: on the scan, else on the land, else as far as what is looked at. */
    const spot = (cx: number, cy: number) => {
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1)), cam)
      const { origin: o, direction: d } = ray.ray
      const dist = w.rig.pose.dist
      let far = Infinity
      const l = w.splats.live.get(get().active ?? '')
      const all = l?.mesh && l.ready ? points(l.mesh) : undefined
      if (l?.mesh && all) {
        l.mesh.updateWorldMatrix(true, false)
        const own = l.mesh.worldToLocal(o.clone())
        const to = l.mesh.worldToLocal(o.clone().add(d)).sub(own)
        const t = hit(all, own, to.clone().normalize(), largest(l.place.scene)[1] / l.foot.scale, w.splats.ball(l))
        if (t !== undefined) far = t / to.length()
      }
      for (let t = dist * 0.1; t < Math.min(far, dist * 5); t += dist * 0.05) if (w.height(o.x + d.x * t + w.origin.x, o.z + d.z * t + w.origin.z) > o.y + d.y * t) far = t
      if (!(far < dist * 5)) far = dist
      // Beside the scan it is the point on that line next to its middle: nobody is led away into the grass behind it.
      const room = w.rig.explorer?.room
      if (room) {
        const mid = v.set(room.c.x - w.origin.x, room.c.y, room.c.z - w.origin.z).sub(o)
        if (mid.distanceTo(d.clone().multiplyScalar(far)) > room.r) far = Math.max(0.2 * dist, Math.min(far, mid.dot(d)))
      }
      return { x: o.x + d.x * far + w.origin.x, y: o.y + d.y * far, z: o.z + d.z * far + w.origin.z, far }
    }
    /** On the walk a hand only looks around for a moment, see glance.ts; only the button leads to exploring. Over the whole route it moves the map. */
    const glances = () => get().mode === 'path'
    /** What a hand holds on to, from the first movement until it lets go. */
    let held: ReturnType<typeof spot> | undefined
    let tapped: { x: number; y: number; t: number } | undefined
    let wheeled: { x: number; y: number; t: number; at: ReturnType<typeof spot> } | undefined
    const ptr = new Map<number, { x: number; y: number }>()
    /** Where the first one came down, and whether it has left that spot since: only then it is a drag. */
    let from = { x: 0, y: 0 }
    let moved = false
    let calm = false
    const slide = new Slide(() => w.rig)
    let pinch: { d: number; a: number; x: number; y: number } | undefined
    const measure = () => {
      const [a, b] = [...ptr.values()]
      return { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const down = (e: PointerEvent) => {
      if (!get().ready) return
      el.setPointerCapture(e.pointerId)
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (ptr.size === 1) {
        w.rig.grip(true)
        from = { x: e.clientX, y: e.clientY }
        moved = false
        calm = performance.now() - w.rig.stopped < 60
      }
      // A second finger ends the walking of the first.
      slide.end(false)
      pinch = ptr.size === 2 ? measure() : undefined
      held = undefined
    }
    const move = (e: PointerEvent) => {
      const p = ptr.get(e.pointerId)
      if (!p) return hover(e)
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      const touch = e.pointerType === 'touch'
      if (!moved) {
        const [x, y] = [Math.abs(e.clientX - from.x), Math.abs(e.clientY - from.y)]
        if (ptr.size === 1 && Math.hypot(x, y) < slack(e)) return
        moved = true
        // One finger walks, whatever else is on the screen, unless somebody explores. Sideways it looks around.
        if (touch && ptr.size === 1 && get().mode !== 'place' && (y >= x || !glances())) slide.start(e)
        return
      }
      const metres = () => (2 * Math.tan(fov() / 2) * (held ??= spot(e.clientX, e.clientY)).far) / el.clientHeight
      if (ptr.size === 2 && pinch && get().mode === 'place') {
        const m = measure()
        held ??= spot(pinch.x, pinch.y)
        const k = metres()
        w.rig.explorer?.zoom(pinch.d / Math.max(m.d, 1), held, 16)
        w.rig.explorer?.shift(-(m.x - pinch.x) * k, (m.y - pinch.y) * k)
        w.rig.explorer?.turn(-Math.atan2(Math.sin(m.a - pinch.a), Math.cos(m.a - pinch.a)), 0)
        pinch = m
      } else if (ptr.size === 2 && pinch) {
        const m = measure()
        const twist = Math.atan2(Math.sin(m.a - pinch.a), Math.cos(m.a - pinch.a))
        const nearer = pinch.d / Math.max(m.d, 1)
        if (glances()) w.rig.glance.turn(-twist - (m.x - pinch.x) * 0.0045, (m.y - pinch.y) * 0.0035, nearer)
        else {
          w.rig.zoom(nearer, under(m.x, m.y))
          w.rig.pan(m.x - pinch.x, m.y - pinch.y, el.clientHeight, fov())
          w.rig.orbit(-twist, 0)
        }
        pinch = m
      } else if (ptr.size === 1) {
        const other = e.buttons & 6 || e.ctrlKey || e.shiftKey
        if (get().mode === 'place') {
          if (other) w.rig.explorer?.shift(-dx * metres(), dy * metres())
          else w.rig.orbit(dx * (touch ? 0.0065 : 0.005), dy * (touch ? 0.0065 : 0.005))
        } else if (slide.on) slide.move(e)
        else if (glances()) w.rig.glance.turn(-dx * (touch ? 0.0045 : 0.003), dy * (touch ? 0.0035 : 0.0022))
        else if (other) w.rig.orbit(dx * 0.005, dy * 0.005)
        else if (!touch) w.rig.pan(dx, dy, el.clientHeight, fov())
      }
    }
    const up = (e: PointerEvent) => {
      if (ptr.delete(e.pointerId) && !moved && ptr.size === 0 && e.type === 'pointerup') {
        const r = el.getBoundingClientRect()
        // Whoever finds Dan has found them, also with the tap that stops the walk. In the studio presses are for other things.
        if (!__STUDIO__ && e.button === 0 && w.finder.press(e.clientX - r.left, e.clientY - r.top, e.pointerType !== 'mouse', cam, el)) moved = false
        else if (get().mode === 'place') {
          const last = tapped
          tapped = { x: e.clientX, y: e.clientY, t: e.timeStamp }
          if (last && e.button === 0 && e.timeStamp - last.t < 340 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 26) {
            tapped = undefined
            w.rig.explorer?.nearer(spot(e.clientX, e.clientY))
          }
        } else {
          const p = pick(e.clientX, e.clientY)
          // A tap that stops the walk by itself does only that.
          if (p && !calm) visit(p)
        }
      }
      if (ptr.size === 0) {
        slide.end(e.type === 'pointerup')
        w.rig.glance.end()
        w.rig.grip(false)
      }
      pinch = undefined
      held = undefined
      moved ||= ptr.size > 0
    }
    const pick = (cx: number, cy: number) => {
      if (get().mode === 'place') return
      const r = el.getBoundingClientRect()
      let best: PlaceNode | undefined
      let bd = 26
      for (const p of world.places) {
        if (hides(p) && !((w.splats.live.get(p.id)?.form ?? 0) > 0.3)) continue
        // Beside a scan a press on it does nothing: it is explored with the button, or by turning it.
        if (get().mode === 'path' && get().active === p.id && w.rig.near > 0.6) continue
        const q = screen(p)
        if (!q) continue
        const live = w.splats.live.get(p.id)
        const d = Math.hypot(q.x - (cx - r.left), q.y - (cy - r.top)) - (live && live.form > 0.3 ? 60 : 0) - (p.assets.length ? 6 : 0)
        if (d < bd) {
          bd = d
          best = p
        }
      }
      return best
    }
    const visit = (p: PlaceNode) => (p.splat && !get().failed[p.id] ? w.rig.visit(p) : w.rig.look(p))
    const hover = (e: PointerEvent) => {
      const p = e.pointerType === 'mouse' ? pick(e.clientX, e.clientY) : undefined
      el.style.cursor = p ? 'pointer' : 'grab'
      hovered = p?.id
    }
    const v = new THREE.Vector3()
    /** Names float above their place, by this share of the distance. */
    const screen = (p: PlaceNode, lift = 0.03) => {
      v.set(p.x - w.origin.x, w.terrain.height(p.x, p.z) * U.uExag.value + w.rig.pose.dist * lift, p.z - w.origin.z).project(cam)
      return v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 ? { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight } : undefined
    }
    api.screen = screen
    api.visit = visit
    api.press = visit
    api.ask = (id) => w.finder.ask(id, cam, el)
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest?.('dialog, details')) return
      e.preventDefault()
      if (!get().ready) return
      const d = e.deltaY * (e.deltaMode === 1 ? 33 : 1)
      const { mode } = get()
      // The wheel walks, and only for whoever explores it zooms. From the loose map it leads back to the path.
      if (mode !== 'place' && !e.ctrlKey && !e.shiftKey) return w.rig.walk(d * 7)
      const z = e.shiftKey && !d ? e.deltaX : d
      const by = Math.exp(z * (e.ctrlKey && Math.abs(z) < 40 ? 0.012 : 0.0016))
      if (glances()) return w.rig.glance.turn(0, 0, by, true)
      if (mode === 'place') {
        // One turn of the wheel goes for one spot, also when the picture moves under the pointer.
        const { clientX: x, clientY: y, timeStamp: t } = e
        if (!wheeled || t - wheeled.t > 300 || Math.hypot(x - wheeled.x, y - wheeled.y) > 12) wheeled = { x, y, t, at: spot(x, y) }
        wheeled.t = t
        return w.rig.explorer?.zoom(by, wheeled.at)
      }
      w.rig.zoom(by, under(e.clientX, e.clientY))
    }
    /** Safari tells of a pinch on a trackpad in its own way, and would enlarge the page. Fingers on glass are counted above. */
    let scale = 1
    const gesture = (e: Event) => {
      const g = e as Event & { scale: number; clientX: number; clientY: number }
      if (e.defaultPrevented || (e.target as HTMLElement).closest?.('dialog')) return
      e.preventDefault()
      const by = e.type === 'gesturechange' ? scale / (g.scale || 1) : 1
      scale = e.type === 'gesturechange' ? g.scale || 1 : 1
      if (!get().ready || ptr.size || (e.target !== el && !(e.target as HTMLElement).closest?.('.labels, .ui'))) return
      if (e.type === 'gestureend') return w.rig.glance.end()
      if (get().mode === 'place') w.rig.explorer?.zoom(by, spot(g.clientX, g.clientY))
      else if (glances()) w.rig.glance.turn(0, 0, by)
      else w.rig.zoom(by, under(g.clientX, g.clientY))
    }
    const keys = (e: KeyboardEvent) => {
      if (!get().ready) return
      const on = e.target as HTMLElement
      // A focused slider keeps its own arrow keys, but on the height strip they walk like everywhere else.
      if (on.closest?.('dialog') || e.altKey || e.metaKey || e.ctrlKey || (on.closest?.('input') && !on.closest('.timeline') && e.key !== 'Escape' && e.key !== ' ')) return
      const { mode } = get()
      const hand = w.rig.explorer
      if (hand) {
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
        const way = { ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0], ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1] }[k]
        if (way) {
          e.preventDefault()
          if (e.shiftKey || k.length === 1) {
            const step = 0.1 * w.rig.pose.dist
            hand.shift(way[0] * step, way[1] * step, 8)
          } else hand.turn(way[0] * 0.12, way[1] * 0.08, 8)
          return
        }
      }
      if (e.key === 'Escape') {
        if (mode === 'place') w.rig.leave()
        else if (mode === 'free') w.rig.toPath()
      } else if (/^Arrow/.test(e.key)) {
        e.preventDefault()
        w.rig.walk(e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 700 : -700)
      } else if ((e.key === 'n' || e.key === 'p') && !__STUDIO__) w.rig.day(e.key === 'n' ? 1 : -1)
      else if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault()
        const p = w.rig.neighbour(e.key === 'PageDown' ? 1 : -1)
        if (p) w.rig.visit(p)
        else if (e.key === 'PageDown') w.rig.finish()
      } else if (e.key === '+' || e.key === '=') glances() ? w.rig.glance.turn(0, 0, 0.75, true) : w.rig.zoom(0.75)
      else if (e.key === '-') glances() ? w.rig.glance.turn(0, 0, 1.33, true) : w.rig.zoom(1.33)
      else if (e.key === ' ' && !on.closest?.('button, summary, a')) {
        e.preventDefault()
        w.rig.togglePlay()
      }
    }
    const menu = (e: Event) => e.preventDefault()
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    // On the window, because place names float above the canvas.
    addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('contextmenu', menu)
    addEventListener('keydown', keys)
    const pinches = ['gesturestart', 'gesturechange', 'gestureend']
    for (const k of pinches) addEventListener(k, gesture, { passive: false })
    const unslide = slides(() => w.rig, () => get().ready && get().mode !== 'place')
    return () => {
      for (const k of pinches) removeEventListener(k, gesture)
      unslide()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', menu)
      removeEventListener('keydown', keys)
    }
  }, [gl, camera, w, world])

  useFrame((_, raw) => {
    if (!ready) return
    const dt = Math.min(raw, 0.1)
    const { rig, terrain, ribbon, markers, splats, origin } = w
    U.uTime.value += dt
    waters.tick(dt, w.origin.x, w.origin.z, w.rig.pose.x, w.rig.pose.z, w.rig.pose.dist)
    // Move the rendering origin with the traveller, so numbers near the camera stay small.
    const act = get().active
    const anchor = act ? world.byId.get(act)! : rig.pose
    if (Math.hypot(anchor.x - origin.x, anchor.z - origin.z) > (act ? 1 : 4000)) {
      splats.rebase(anchor.x - origin.x, anchor.z - origin.z)
      origin.x = anchor.x
      origin.z = anchor.z
    }
    const { height } = w
    U.uExag.value = rig.update(dt, camera as THREE.PerspectiveCamera, height, exaggeration, origin)
    if (__STUDIO__) onView.current?.(w, camera as THREE.PerspectiveCamera, dt, gl)
    focused(rig.focus, dt)
    ;(w.sky.material.uniforms.uInv.value as THREE.Matrix4).copy(camera.projectionMatrixInverse)
    U.uDist.value = rig.pose.dist
    U.uFog.value = 0.27 / Math.max(rig.pose.dist, 6500)
    U.uProgress.value = rig.s
    U.uRoom.value = rig.room
    const stop = rig.visiting
    const own = act && stop?.p.id !== act ? world.byId.get(act)! : undefined
    const now = own ? own.lit ?? own.when : rig.moment
    const T = world.terrain
    w.light.update(dt, now, T.origin[1] - rig.pose.z / T.mPerLat, T.origin[0] + rig.pose.x / T.mPerLon, rig.landingIn)
    terrain.tint.value.copy(w.light.tint)
    if (act) terrain.tint.value.lerp(WHITE, 0.8 * rig.near * near.dawn)
    U.uView.value.set(size.width / 2, size.height / 2)
    ribbon.px.value = PHONE ? 8 : 10
    markers.dpr.value = gl.getPixelRatio()
    lay(w, get().ready ? dt : undefined)
    ribbon.update(origin.x, origin.z, rig.pose.dist, rig.pose.x, rig.pose.z)
    world.places.forEach((p, i) => {
      // One mark for a building: it goes while any of its rooms is there.
      markers.fade[i] = hides(p) ? 0 : 1 - ss(0.3, 0.8, p.of?.spot ? Math.max(...p.of.rooms.map((q) => splats.formOf(q.id))) : splats.formOf(p.id))
    })
    w.scenery.update(dt, scene as THREE.Scene, camera, rig, origin)
    markers.fade[world.places.length] = w.scenery.light
    markers.update(origin.x, origin.z, world.route.at(rig.s))
    splats.update(dt, { fx: rig.pose.x, fz: rig.pose.z, dist: rig.pose.dist, ox: origin.x, oz: origin.z, speed: rig.speed, ground: height, near: rig.near, open: rig.open, opens: rig.opens, focus: rig.focus, full: rig.full, along: rig.far, eye: camera.position, tall: Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360), tint: w.light.tint, ahead: rig.ahead(), by: rig.now.by?.p, rooms: rig.rooms(), between: rig.between() })
    w.houses.update(splats.rooms, { ox: origin.x, oz: origin.z, eye: camera.position, base: splats.base, exag: U.uExag.value, off: rig.full })
    // Between the walls of a room nothing of the land can be seen, so none of it is drawn.
    for (const g of [terrain.group, w.towns.group, ribbon.group, w.sky]) g.visible = !splats.rooms.inside

    w.finder.update(dt)

    if (!get().ready) settle(w)
    remember(get().mode === 'overview' ? undefined : rig.mark)

    // Interface state, only when it visibly changes.
    const here = world.route.at(rig.s)
    const st = get()
    const km = Math.round(here.km * 10) / 10
    const zoom = Math.round(rig.zoomLevel() * 200) / 200
    const e = w.light.sun.elevation
    // Looking steeply down there is only land behind the header.
    const steep = rig.pose.pitch > 0.62 && rig.pose.dist < 60000
    const brightSky = !steep && e > (st.brightSky ? 4 : 6)
    const stage = rig.stage
    const visit = rig.town
    const { rests } = rig
    if (st.visit !== visit || !!st.rests !== rests || (visit?.back && Math.abs(st.s - rig.s) > 0.1) || st.brightSky !== brightSky || st.km !== km || st.stage !== stage || st.zoom !== zoom) set({ brightSky, s: rig.s, km, stage, visit, rests, time: here.time, lat: here.lat, zoom })
    const up = st.mode === 'path' ? rig.now.up ?? 0 : 0
    const ending = up > 0.85 && !rig.flying ? 2 : up > 0.02 ? 1 : 0
    if (st.ending !== ending) set({ ending })
    // The walk comes to the city it leads to. Going back out of it nobody arrives.
    const { goal } = w
    const [a, b] = [before, (before = rig.s)]
    const arrived = !!goal && st.mode === 'path' && a < goal.s && b >= goal.s && b - a < STRIDE
    // And back to one, where the way over the land is over its top. Not for a link that begins there, nor going backwards.
    const [home, back] = [town, (town = st.mode === 'overview' ? undefined : visit)]
    const returned = st.mode === 'path' && !!back?.back && home !== back && a < b && b - a < STRIDE
    // A new day is announced once, near its start and away from the scans.
    if (rig.begun) {
      if (!rig.begun.visit) announced = rig.begun.stage
      set({ title: { ...rig.begun, asked: performance.now() } })
      rig.begun = undefined
    } else if (arrived) set({ title: { stage: goal!.stage, asked: performance.now(), arrival: true } })
    else if (returned) set({ title: { stage, asked: performance.now(), visit: back } })
    else if (st.mode === 'overview') announced = -1
    else if (st.mode === 'path' && !stop && !visit?.back && !act && here.stage !== announced && !st.title?.arrival) {
      const into = rig.s - world.route.stageStart(here.stage)
      if (into > 9000) announced = here.stage
      else if (rig.clearance > 1000 && rig.now.near < 0.02 && !rig.flying) set({ title: { stage: (announced = here.stage) } })
    }
    // What was set just now is not yet in st.
    const { title } = get()
    if (title?.asked !== undefined ? performance.now() - title.asked > shows(title) || st.mode !== 'path' || (title.arrival && act && rig.s < goal!.s) || (title.visit && title.visit !== visit) : title && title === st.title && (act || rig.now.near > 0.12 || st.mode !== 'path' || title.stage !== here.stage)) set({ title: undefined })
    layoutLabels(world, labels.current, rig)
  })
  return null
}

export const api: { screen: (p: PlaceNode, lift?: number) => { x: number; y: number } | undefined; visit: (p: PlaceNode) => void; press: (p: PlaceNode) => void; /** Is Dan here? For whoever cannot point at them. */ ask: (id: string) => boolean } = { screen: () => undefined, visit: () => {}, press: () => {}, ask: () => false }
let hovered: string | undefined
/** The further rooms of a building have no mark and no name on the map: the first one stands for all of them. */
const hides = (p: PlaceNode) => !!p.of?.spot && p.nth! > 0
/** The last day whose title was shown. */
let announced = -1
/** Where the walk was in the frame before. */
let before = 0
/** And in which town. */
let town: VisitNode | undefined
/** Metres of path in one step, up to which the walk has come by there: also from one scan to the next, but not to another day. */
const STRIDE = 6000
/** Milliseconds a title stays, as in style.css. */
const shows = (t: { brief?: boolean; arrival?: boolean }) => (t.arrival ? 4500 : t.brief ? 2500 : 5500)

const begun = { current: 0, towns: false, calm: 0 }
/** Before the walk can start: is the first stretch in place, and has the picture come to rest? */
function settle({ rig, terrain, towns }: { rig: Rig; terrain: Terrain; towns: Towns }) {
  const at = rig.landing() ?? rig.pose
  const id = rig.ahead()
  const scan = !id || get().failed[id] || get().loading[id] === 1 ? 1 : (get().loading[id] ?? 0)
  const done = 0.6 + 0.4 * (0.5 * terrain.laid(at.x, at.z) + 0.35 * scan + 0.15 * (!begun.towns ? 0 : get().mode === 'overview' ? 1 : towns.laid(at.x, at.z)))
  // Whoever arrives by a link lands in a town that stands; from the whole route it grows on the way down.
  // On a slow connection the rest comes on the way, sooner so if somebody is waiting.
  const all = done > 0.999 || performance.now() - begun.current > (get().waiting ? 2500 : 6000)
  begun.calm = all ? begun.calm + 1 : 0
  if (Math.floor(done * 50) !== Math.floor(get().progress * 50)) set({ progress: Math.min(0.99, done) })
  if (begun.calm > 3) rig.steady()
}

/** Names appear only on the way, not beside a scan, whose name is in the corner, and only for the few places that matter right now. */
function layoutLabels(world: World, root: HTMLDivElement | null, rig: Rig) {
  if (!root) return
  const kids = root.children as HTMLCollectionOf<HTMLButtonElement>
  const show: { p: PlaceNode; x: number; y: number; d: number }[] = []
  // The title of a new day has the picture for itself.
  // The next scan is named from further off: that is where the path leads.
  const ahead = get().mode === 'path' && rig.near < 0.3 ? rig.neighbour(1)?.id : undefined
  if (get().mode !== 'place' && !get().title) {
    for (const p of world.places) {
      if (hides(p)) continue
      const hov = p.id === hovered && rig.near < 0.6
      const d = Math.hypot(p.x - rig.pose.x, p.z - rig.pose.z)
      if (!hov && (rig.pose.dist > 16000 || !p.assets.length || rig.near > 0.6 || d > (p.id === ahead ? 9000 : 600 + rig.pose.dist * 0.9))) continue
      const q = api.screen(p)
      if (q && !(q.x < 380 && q.y > innerHeight - (innerWidth < 700 ? 300 : 270))) show.push({ p, ...q, d: hov ? -1 : p.id === ahead ? 0 : d })
    }
    show.sort((a, b) => a.d - b.d)
  }
  let n = 0
  const used: { x: number; y: number }[] = []
  for (const s of show) {
    if (n >= kids.length) break
    if (used.some((u) => Math.abs(u.x - s.x) < 150 && Math.abs(u.y - s.y) < 34)) continue
    used.push(s)
    const el = kids[n++]
    const { loading } = get()
    const pct = loading[s.p.id]
    const note = !s.p.assets.length ? (__STUDIO__ ? 'from the air, not ready yet' : '') : pct !== undefined && pct < 1 && s.d < 1500 && s.p.id !== ahead ? 'gathering…' : s.p.id === ahead && !s.p.visit?.back && s.p.s - rig.s > 300 ? `in ${((s.p.s - rig.s) / 1000).toFixed(1)} km` : ''
    if (el.dataset.id !== s.p.id || el.dataset.note !== note) {
      el.dataset.id = s.p.id
      el.dataset.note = note
      el.firstElementChild!.textContent = s.p.of?.spot ? houseOf(s.p.of) : s.p.name
      el.lastElementChild!.textContent = note
    }
    el.style.transform = `translate(${Math.min(innerWidth - 90, Math.max(90, s.x)).toFixed(1)}px, ${(s.y - 16).toFixed(1)}px) translate(-50%, -100%)`
    el.style.opacity = '1'
    el.style.visibility = 'visible'
  }
  for (; n < kids.length; n++) {
    kids[n].style.opacity = '0'
    kids[n].style.visibility = 'hidden'
  }
}
