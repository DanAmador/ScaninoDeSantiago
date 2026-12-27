import * as THREE from 'three'
import { ground } from '../frame'

// The soft ball of the sphere: over the whole picture, its rim glows, and as long as everything is shown, what one sees past it is dimmed. Only two
// triangles. What it cuts away is taken out of the splat itself, see world/ball.ts.

const veil = new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  uniforms: { uEye: { value: new THREE.Vector3() }, uMid: { value: new THREE.Vector3() }, uR: { value: 1 }, uDim: { value: 0.42 }, uTint: { value: 1 }, uBack: { value: new THREE.Matrix4() } },
  vertexShader: `uniform mat4 uBack; uniform vec3 uEye; varying vec3 vWay;
void main() { vec4 p = uBack * vec4(position.xy, 0.5, 1.0); vWay = p.xyz / p.w - uEye; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `precision highp float; uniform vec3 uEye, uMid; uniform float uR, uDim, uTint; varying vec3 vWay;
void main() {
  vec3 d = normalize(vWay), m = uMid - uEye;
  float t = dot(m, d), off = length(m - d * max(t, 0.0)) / uR, w = fwidth(off);
  bool within = dot(m, m) < uR * uR;
  float past = within ? 0.0 : smoothstep(1.0 - w, 1.0 + w, off);
  // From inside there is no rim, only what lies in front of one.
  float rim = within || t < 0.0 ? 0.0 : pow(clamp(off, 0.0, 1.0), 7.0) * (1.0 - past);
  float edge = within ? 0.0 : 1.0 - smoothstep(0.0, w * 2.2, abs(off - 1.0));
  vec3 c = mix(vec3(1.0, 0.86, 0.68), vec3(0.06, 0.07, 0.12), past);
  gl_FragColor = vec4(mix(c, vec3(1.0, 0.95, 0.88), edge), max(edge * 0.9, mix((0.05 + 0.3 * rim) * uTint, uDim, past)));
}`,
})
export const ball = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), veil)
ball.frustumCulled = false
ball.renderOrder = 19
ball.raycast = () => {}
ball.visible = false
/** Where it is seen from now, for each picture. */
export function wrap(at: { c: readonly number[]; r: number } | undefined, cam: THREE.PerspectiveCamera, how: 'cuts' | 'would' | 'none') {
  ball.visible = !!at
  if (!at) return
  const u = veil.uniforms
  const back = ground.matrixWorld.clone().invert()
  u.uMid.value.set(...(at.c as [number, number, number]))
  u.uR.value = at.r
  // One that was only worked out takes nothing away. While it cuts, the splat in it is to be judged, so hardly any colour lies on it.
  u.uDim.value = how === 'would' ? 0.42 : 0
  u.uTint.value = how === 'cuts' ? 0.3 : 1
  u.uEye.value.copy(cam.position).applyMatrix4(back)
  u.uBack.value.copy(back).multiply(cam.matrixWorld).multiply(cam.projectionMatrixInverse)
}
