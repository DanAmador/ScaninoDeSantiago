// A tiny scan on its patch of land under the real sky, with the site's own shaders. Built from the old and the new source by draw.mjs.
import * as THREE from 'three'
import { set } from 'site/src/store'
import * as shared from 'site/src/world/shared'
import { makeSky } from 'site/src/world/path'
import { Splats, walk } from 'site/src/world/splats'
import { Terrain } from 'site/src/world/terrain'
import * as setup from 'site/src/world/setup'
const U = shared.U as any
const W = 480, H = 300
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const w = window as any
w.start = async (kind: 'drone' | 'phone') => {
  const gl = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
  gl.setSize(W, H); gl.outputColorSpace = THREE.LinearSRGBColorSpace; document.body.append(gl.domElement)
  const bad: string[] = []
  gl.debug.onShaderError = (g, p, v, f) => bad.push(String(g.getShaderInfoLog(v)) + g.getShaderInfoLog(f))
  const L = { size: 4096, n: 64, step: 64, distUnit: 1, blocks: [] }
  const terrain = new Terrain({ origin: [0, 0], mPerLon: 1, mPerLat: 1, heightUnit: 1, attribution: '', coarse: L, fine: L } as any)
  terrain.survey = () => 100 // dry land, not sea
  const drone = kind === 'drone'
  const p: any = { id: 'tiny', name: 'tiny', display: 'splat', x: 0, z: 0, s: 0, nearest: [0, 0], position: [0, 0], assets: [], splat: { type: 'splat', source: 'drone', url: 'splats/tiny.spz' }, transform: { rotation: [0, 0, 0, 1], scale: 1, offset: [0, 0, 0] }, transformCertain: drone, view: { azimuth: 0.5, pitch: 0.35, distance: drone ? 100 : 22 } }
  const info: any = { 'splats/tiny.spz': { points: 2000, bytes: 40000, center: [0, 0, 0], ground: 0, top: 20, radius: drone ? 90 : 14, groundColor: [0.42, 0.4, 0.3], metric: drone, ...(drone && { patch: { n: 128, cell: 4 } }) } }
  const splats = new Splats(gl, terrain, [p], info)
  const sky = makeSky()
  const scene = new THREE.Scene().add(sky, terrain.group, splats.group)
  const camera = new THREE.PerspectiveCamera(42, W / H, 0.5, 90000)
  U.uAir.value.forEach((v: any, i: number) => v.set(0.5 + i * 0.05, 0.62 + i * 0.03, 0.75))
  U.uSun.value.set(0.4, 0.6, 0.5).normalize(); U.uDay.value = 1; U.uFog.value = 0.27 / 6500; U.uDist.value = 100
  walk.on = false
  set({ active: 'tiny', mode: 'place', ready: true })
  const D = p.view.distance
  const frames = async (n: number, dist = D) => {
    const base = splats.base(p), c = Math.cos(0.35)
    for (let i = 0; i < n; i++) {
      camera.position.set(Math.sin(0.5) * c * dist, base + 4 + Math.sin(0.35) * dist, Math.cos(0.5) * c * dist); camera.lookAt(0, base + 4, 0); camera.updateMatrixWorld()
      ;(sky.material as any).uniforms.uInv.value.copy(camera.projectionMatrixInverse)
      if (w.room) U.uRoom.value = w.room
      terrain.update(0.05, 0, 0, dist, 0, 0)
      splats.update(0.05, { fx: 0, fz: 0, dist, ox: 0, oz: 0, speed: 0, ground: (x: number, z: number) => terrain.height(x, z), inside: 1, eye: camera.position, tint: new THREE.Vector3(0.95, 0.93, 0.9) })
      gl.render(scene, camera); await wait(8)
    }
  }
  w.look = async (change: any, act = '', dist = D) => {
    p.scene = change?.scene
    w.room = change?.room ?? (U.uRoom && (U.uRoom.value = 0))
    if (act === 'renew' && change?.run) { p.splat = { type: 'splat', source: 'run', url: location.origin + '/splat?id=tiny&way=long' }; info[p.splat.url] = { ...info['splats/tiny.spz'], patch: { n: 128, cell: 4, url: location.origin + '/ground.bin?id=tiny' } } }
    if (act) (splats as any)[act]('tiny')
    const stood = splats.base(p)
    const until = performance.now() + 40000
    do await frames(10, dist); while (!((splats.live.get('tiny')?.form ?? 0) >= 1 && (!drone || splats.live.get('tiny')!.land >= 1)) && performance.now() < until)
    await wait(300); await frames(40, dist)
    const g = gl.getContext(), px = new Uint8Array(W * H * 4); g.readPixels(0, 0, W, H, g.RGBA, g.UNSIGNED_BYTE, px)
    let s = ''; for (let i = 0; i < px.length; i += 4096) s += String.fromCharCode(...px.subarray(i, i + 4096))
    return { px: btoa(s), form: splats.live.get('tiny')?.form, base: splats.base(p), stood, murk: U.uMurk?.value.toArray(), bad, asked: w.asked }
  }
  const dbg = gl.getContext().getExtension('WEBGL_debug_renderer_info')
  return gl.getContext().getParameter(dbg!.UNMASKED_RENDERER_WEBGL)
}
/** The same formula on the graphics side and in TypeScript, at 40 colours and settings. */
w.grades = () => {
  const gl = new THREE.WebGLRenderer(); const s: any = setup; const T = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType })
  const m = new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Vector3() }, g: { value: new THREE.Vector4() } }, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform vec3 c; uniform vec4 g;' + s.GRADED + 'void main(){gl_FragColor=vec4(graded(c,g),1.);}' })
  const scene = new THREE.Scene().add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m)); let worst = 0
  for (let i = 0; i < 40; i++) {
    const r = (k: number) => ((i * 37 + k * 53) % 101) / 100
    const c: any = [r(1), r(2), r(3)], g = s.gradeOf(i ? { look: { exposure: r(4) * 6 - 3, warmth: r(5) * 2 - 1, saturation: r(6) * 2, contrast: 0.5 + r(7) * 1.5 } } : undefined)
    m.uniforms.c.value.set(...c); m.uniforms.g.value.set(...g); gl.setRenderTarget(T); gl.render(scene, new THREE.Camera()); const o = new Float32Array(4); gl.readRenderTargetPixels(T, 0, 0, 1, 1, o)
    s.graded(c, g).forEach((v: number, k: number) => (worst = Math.max(worst, Math.abs(v - o[k]) / Math.max(1, v))))
  }
  return worst
}
w.loaded = true
