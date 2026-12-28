import * as THREE from 'three'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { U, GLSL } from 'site/src/world/shared'
const MURK = `uniform vec3 uMurk;
float murk(float d) { return uMurk.x <= 0.0 ? 0.0 : uMurk.x * (1.0 - exp(-2.3 * max(0.0, d - uMurk.y) / uMurk.z)); }
`
const uni: any = { ...U, uMurk: { value: new THREE.Vector3(0, 10, 5) } }
const gl = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
gl.setSize(200, 100); document.body.append(gl.domElement)
const spark: any = new SparkRenderer({ renderer: gl, extraUniforms: uni })
const m = spark.material
for (const [at, put] of [['void main() {', GLSL + MURK + 'void main() {'], ['vRgba = rgba;', `if (uMurk.x > 0.0) { vec3 ray = transpose(mat3(viewMatrix)) * viewCenter; float far_ = length(ray); rgba.rgb = mix(rgba.rgb, sky(ray / max(far_, 1e-4)), murk(far_)); }
 vRgba = rgba;`]]) { if (m.vertexShader.split(at).length !== 2) throw new Error('anchor ' + at); m.vertexShader = m.vertexShader.replace(at, () => put) }
const scene = new THREE.Scene(); scene.add(spark)
const cam = new THREE.PerspectiveCamera(50, 2, 0.1, 1000)
// one red splat near (left), one red splat far (right)
const mesh = new SplatMesh({ constructSplats: (s: any) => { for (const [x, z] of [[-3, -8], [16, -40]]) s.pushSplat(new THREE.Vector3(x, 0, z), new THREE.Vector3(-z / 12, -z / 12, -z / 12), new THREE.Quaternion(), 1, new THREE.Color(1, 0, 0)) } })
scene.add(mesh)
for (const v of U.uAir.value) v.set(0, 0, 1)
const read = () => { const g = gl.getContext(); const at = (x: number) => { const p = new Uint8Array(4); g.readPixels(x, 50, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return [...p] }; const px = (q: THREE.Vector3) => Math.round((q.project(cam).x + 1) * 100); return { near: at(px(new THREE.Vector3(-3, 0, -8))), far: at(px(new THREE.Vector3(16, 0, -40))) } }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  await mesh.initialized
  const out: any = {}
  for (const amount of [0, 1]) { uni.uMurk.value.x = amount; for (let i = 0; i < 40; i++) { gl.render(scene, cam); await wait(50) } out['fog ' + amount] = read() }
  const dbg = gl.getContext().getExtension('WEBGL_debug_renderer_info')
  out.renderer = gl.getContext().getParameter(dbg!.UNMASKED_RENDERER_WEBGL)
  ;(window as any).result = out
})().catch((e) => ((window as any).result = { error: String(e) }))
