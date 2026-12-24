import { useFrame, useStore as useCanvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { DEFAULT_METRES_PER_UNIT, PHONE } from '../config'
import type { PlaceNode, World } from '../journey'
import { later } from '../net'
import { remember, resumeAt, watch } from '../recover'
import { get, set } from '../store'
import { Light } from './light'
import { Markers, PathRibbon, makeSky } from './path'
import { Rig } from './rig'
import { U } from './shared'
import { Splats } from './splats'
import { type Box, Terrain } from './terrain'
import { Towns } from './towns'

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

export const rigRef: { current?: Rig } = {}
/** For the end of some work, but not for ever, and hardly at all once start has been pressed. */
const bide = async (work: Promise<unknown>) => {
  let over = false
  void work.finally(() => (over = true))
  for (let ms = 0; !over && ms < (get().waiting ? 1500 : 8000); ms += 50) await new Promise((r) => setTimeout(r, 50))
}

export function Scene({ world, labels }: { world: World; labels: React.RefObject<HTMLDivElement | null> }) {
  const { gl, scene, camera, size } = useThree()
  const [ready, setReady] = useState(false)
  const canvas = useCanvas()
  const w = useMemo(() => {
    const terrain = new Terrain(world.terrain)
    const ribbon = new PathRibbon(world.route, terrain)
    const markers = new Markers(world.places, terrain)
    const splats = new Splats(gl, terrain, world.places, world.info)
    const towns = new Towns(terrain)
    splats.clear = towns.clear.value
    const rig = new Rig(world)
    rig.foot = (p) => splats.foot(p)
    rig.formed = (p) => splats.formOf(p.id)
    rig.base = (p) => splats.base(p)
    const sky = makeSky()
    return { terrain, towns, ribbon, markers, splats, rig, sky, light: new Light(), origin: { x: 0, z: 0 } }
  }, [world, gl])

  useEffect(() => {
    rigRef.current = w.rig
    if (resumeAt !== undefined) w.rig.resume(resumeAt)
    const drape = (where?: Box[]) => {
      w.ribbon.drape(where)
      w.markers.drape()
    }
    w.terrain.onChange = drape
    let over = false
    // Everything heavy happens behind the still picture of the opening.
    const prepare = async () => {
      set({ progress: 0.1 })
      const all = new THREE.Group().add(w.sky, w.terrain.group, w.towns.group, w.ribbon.group, w.markers.group, w.splats.group)
      const samples = [...w.terrain.samples(), ...w.towns.samples()]
      all.add(...samples)
      const shaders = gl.compileAsync(all, camera).catch(() => {})
      const cover = w.terrain.loadCover().catch((e) => console.warn('no ground types', e))
      while (!over)
        try {
          await w.terrain.loadCoarse()
          break
        } catch (e) {
          console.warn('no land', e)
          set({ offline: true })
          await later(5000)
        }
      set({ offline: false, progress: 0.35 })
      await bide(shaders)
      if (over) return
      set({ progress: 0.5 })
      await bide(cover)
      if (over) return
      all.remove(...samples)
      drape()
      scene.add(...all.children)
      begun.current = performance.now()
      setReady(true)
      set({ progress: 0.6 })
      // Towns are extra and may be missing.
      w.towns.load().then((c) => c && set({ townCredit: c }), (e) => console.warn('no towns', e)).finally(() => (begun.towns = true))
    }
    void prepare()
    const unwatch = watch(gl.domElement)
    if (import.meta.env.DEV) Object.assign(window, { camino: { ...w, world, get, set, gl, camera, U, DEFAULT_METRES_PER_UNIT } })
    return () => {
      over = true
      unwatch()
      scene.remove(w.sky, w.terrain.group, w.towns.group, w.ribbon.group, w.markers.group, w.splats.group)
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
    const ptr = new Map<number, { x: number; y: number }>()
    let moved = 0
    let pinch: { d: number; a: number; x: number; y: number } | undefined
    const measure = () => {
      const [a, b] = [...ptr.values()]
      return { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const down = (e: PointerEvent) => {
      if (!get().ready) return
      el.setPointerCapture(e.pointerId)
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (ptr.size === 1) moved = 0
      pinch = ptr.size === 2 ? measure() : undefined
    }
    const move = (e: PointerEvent) => {
      const p = ptr.get(e.pointerId)
      if (!p) return hover(e)
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      moved += Math.abs(dx) + Math.abs(dy)
      if (moved < 5) return
      if (ptr.size === 2 && pinch) {
        const m = measure()
        w.rig.zoom(pinch.d / Math.max(m.d, 1), under(m.x, m.y))
        w.rig.orbit(-Math.atan2(Math.sin(m.a - pinch.a), Math.cos(m.a - pinch.a)), (m.y - pinch.y) * 0.004)
        pinch = m
      } else if (ptr.size === 1) {
        if (e.buttons & 2 || e.ctrlKey || e.shiftKey) w.rig.orbit(dx * 0.005, dy * 0.005)
        else w.rig.pan(dx, dy, el.clientHeight, fov())
      }
    }
    const up = (e: PointerEvent) => {
      if (ptr.delete(e.pointerId) && moved < 5 && ptr.size === 0 && e.type === 'pointerup') {
        const p = pick(e.clientX, e.clientY)
        if (p) visit(p)
      }
      pinch = undefined
      moved = ptr.size ? 10 : moved
    }
    const pick = (cx: number, cy: number) => {
      if (get().mode === 'place' || w.rig.inside > 0.4) return
      const r = el.getBoundingClientRect()
      let best: PlaceNode | undefined
      let bd = 26
      for (const p of world.places) {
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
    const screen = (p: PlaceNode) => {
      v.set(p.x - w.origin.x, w.terrain.height(p.x, p.z) * U.uExag.value + w.rig.pose.dist * 0.03, p.z - w.origin.z).project(cam)
      return v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 ? { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight } : undefined
    }
    api.screen = screen
    api.visit = visit
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest?.('nav, details')) return
      e.preventDefault()
      if (!get().ready) return
      const d = e.deltaY * (e.deltaMode === 1 ? 33 : 1)
      const { mode } = get()
      // On the path the wheel walks; with Ctrl, Shift or a pinch, or off the path, it zooms.
      if (mode !== 'free' && !e.ctrlKey && !e.shiftKey) return w.rig.walk(d * 7)
      const z = e.shiftKey && !d ? e.deltaX : d
      w.rig.zoom(Math.exp(z * (e.ctrlKey && Math.abs(z) < 40 ? 0.012 : 0.0016)), under(e.clientX, e.clientY))
    }
    const keys = (e: KeyboardEvent) => {
      if (!get().ready) return
      if ((e.target as HTMLElement).closest?.('input, dialog')) return
      const { mode } = get()
      if (e.key === 'Escape') {
        if (get().stagesOpen) set({ stagesOpen: false })
        else if (mode === 'place' || (mode === 'path' && get().active)) w.rig.leave()
        else if (mode === 'free') w.rig.toPath()
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') w.rig.walk(1200)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') w.rig.walk(-1200)
      else if (e.key === '+' || e.key === '=') w.rig.zoom(0.75)
      else if (e.key === '-') w.rig.zoom(1.33)
      else if (e.key === ' ' && !(e.target as HTMLElement).closest?.('button')) {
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
    return () => {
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
    // Move the rendering origin with the traveller, so numbers near the camera stay small.
    const act = get().active
    const anchor = act ? world.byId.get(act)! : rig.pose
    if (Math.hypot(anchor.x - origin.x, anchor.z - origin.z) > (act ? 1 : 4000)) {
      splats.rebase(anchor.x - origin.x, anchor.z - origin.z)
      origin.x = anchor.x
      origin.z = anchor.z
    }
    const height = (x: number, z: number) => terrain.height(x, z)
    U.uExag.value = rig.update(dt, camera as THREE.PerspectiveCamera, height, exaggeration, origin)
    ;(w.sky.material.uniforms.uInv.value as THREE.Matrix4).copy(camera.projectionMatrixInverse)
    U.uDist.value = rig.pose.dist
    U.uFog.value = 0.27 / Math.max(rig.pose.dist, 6500)
    U.uProgress.value = rig.s
    U.uInside.value = ss(0, 1, rig.taken)
    const visit = rig.visiting
    const now = act && visit?.p.id !== act ? world.byId.get(act)!.when : rig.moment
    const T = world.terrain
    w.light.update(dt, now, T.origin[1] - rig.pose.z / T.mPerLat, T.origin[0] + rig.pose.x / T.mPerLon)
    terrain.tint.value.copy(w.light.tint)
    if (act) terrain.tint.value.lerp(new THREE.Vector3(1, 1, 1), rig.inside)
    U.uView.value.set(size.width / 2, size.height / 2)
    ribbon.px.value = PHONE ? 8 : 10
    markers.dpr.value = gl.getPixelRatio()
    const next = rig.landing()
    terrain.update(dt, rig.pose.x, rig.pose.z, rig.pose.dist, origin.x, origin.z, next)
    w.towns.update(dt, rig.pose.x, rig.pose.z, rig.pose.dist, origin.x, origin.z, next)
    ribbon.update(origin.x, origin.z, rig.pose.dist, rig.pose.x, rig.pose.z)
    world.places.forEach((p, i) => {
      markers.fade[i] = 1 - ss(0.3, 0.8, splats.formOf(p.id))
    })
    markers.update(origin.x, origin.z, world.route.at(rig.s))
    splats.update(dt, { fx: rig.pose.x, fz: rig.pose.z, dist: rig.pose.dist, ox: origin.x, oz: origin.z, speed: rig.speed, ground: height, inside: rig.inside, eye: camera.position, tint: w.light.tint, ahead: rig.ahead() })

    if (!get().ready) settle(w)
    remember(get().mode === 'overview' ? undefined : rig.u)

    // Interface state, only when it visibly changes.
    const here = world.route.at(rig.s)
    const st = get()
    const km = Math.round(here.km * 10) / 10
    const zoom = Math.round(rig.zoomLevel() * 200) / 200
    const e = w.light.sun.elevation
    // Looking steeply down there is only land behind the header.
    const steep = rig.pose.pitch > 0.62 && rig.pose.dist < 60000
    const brightSky = !steep && e > (st.brightSky ? 4 : 6)
    const stage = visit?.stage ?? here.stage
    if (st.brightSky !== brightSky || st.km !== km || st.stage !== stage || st.zoom !== zoom) set({ brightSky, s: rig.s, km, stage, time: here.time, lat: here.lat, zoom })
    // A new day is announced once, near its start and away from the scans.
    if (st.mode === 'overview') announced = -1
    else if (st.mode === 'path' && !visit && !act && here.stage !== announced) {
      const into = rig.s - world.route.stageStart(here.stage)
      if (into > 9000) announced = here.stage
      else if (rig.clearance > 1000) set({ title: { stage: (announced = here.stage) } })
    }
    if (st.title && (act || st.mode !== 'path' || st.title.stage !== here.stage)) set({ title: undefined })
    layoutLabels(world, labels.current, rig, splats)
  })
  return null
}

export const api: { screen: (p: PlaceNode) => { x: number; y: number } | undefined; visit: (p: PlaceNode) => void } = { screen: () => undefined, visit: () => {} }
let hovered: string | undefined
/** The last day whose title was shown. */
let announced = -1

const begun = { current: 0, towns: false, calm: 0 }
/** Before the walk can start: is the first stretch in place, and has the picture come to rest? */
function settle({ rig, terrain, splats }: { rig: Rig; terrain: Terrain; splats: Splats }) {
  const at = rig.landing() ?? rig.pose
  const id = rig.ahead()
  const scan = !id || get().failed[id] || get().loading[id] === 1 ? 1 : (get().loading[id] ?? 0)
  const done = 0.6 + 0.4 * (0.5 * terrain.laid(at.x, at.z) + 0.35 * scan + 0.15 * +begun.towns)
  // On a slow connection the rest comes on the way, sooner so if somebody is waiting.
  const all = done > 0.999 || performance.now() - begun.current > (get().waiting ? 2500 : 6000)
  begun.calm = all ? begun.calm + 1 : 0
  if (Math.floor(done * 50) !== Math.floor(get().progress * 50)) set({ progress: Math.min(0.99, done) })
  if (begun.calm > 3) rig.steady()
}

/** Names appear only for the few places that matter right now. */
function layoutLabels(world: World, root: HTMLDivElement | null, rig: Rig, splats: Splats) {
  if (!root) return
  const kids = root.children as HTMLCollectionOf<HTMLButtonElement>
  const show: { p: PlaceNode; x: number; y: number; d: number }[] = []
  if (get().mode !== 'place' && rig.inside < 0.2) {
    for (const p of world.places) {
      const hov = p.id === hovered
      const d = Math.hypot(p.x - rig.pose.x, p.z - rig.pose.z)
      if (!hov && (rig.pose.dist > 16000 || !p.assets.length || d > 600 + rig.pose.dist * 0.9)) continue
      const q = api.screen(p)
      if (q && !(q.x < 380 && q.y > innerHeight - (innerWidth < 700 ? 300 : 270))) show.push({ p, ...q, d: hov ? -1 : d })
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
    const formed = splats.formOf(s.p.id) > 0.3
    const note = !s.p.assets.length ? 'from the air, not ready yet' : pct !== undefined && pct < 1 ? 'gathering…' : formed ? 'step inside' : ''
    if (el.dataset.id !== s.p.id || el.dataset.note !== note) {
      el.dataset.id = s.p.id
      el.dataset.note = note
      el.firstElementChild!.textContent = s.p.name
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
