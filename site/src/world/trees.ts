import * as THREE from 'three'
import { REDUCED_MOTION } from '../config'
import { GLSL, U } from './shared'

/** Woods and bushes with leaves that have an edge and trunks that are firm: soft dabs look out of focus. What stands where is in the
 *  table of plants.ts. */

/** Rows of table cells, see ROW in plants.ts. */
const head = /* glsl */ `
precision highp float;
precision highp sampler2D;
${GLSL}
uniform sampler2D uTable;
uniform vec3 uOrg, uEye, uFoc, uLeaf;
uniform vec4 uShy;
uniform vec2 uBand;
uniform float uMany;
varying vec3 vCol;
vec3 dabHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
vec3 ball(float up, float phi, vec3 r, float loose) { float w = sqrt(max(0.0, 1.0 - up * up)); return normalize(vec3(cos(phi) * w, up, sin(phi) * w) + (r - 0.5) * loose); }
vec4 A, B;
/** How much of this plant has grown, seen from here. */
float grown() {
  int cell = gl_InstanceID * 2;
  A = texelFetch(uTable, ivec2(cell % ROW, cell / ROW), 0);
  B = texelFetch(uTable, ivec2(cell % ROW + 1, cell / ROW), 0);
  vec3 base = A.xyz - uOrg;
  float away = distance(base, uEye), grow = 1.0 - smoothstep(uBand.y * 0.80, uBand.y, away);
  if (uBand.x > 0.0) grow *= smoothstep(uBand.x * 0.78, uBand.x, away);
  grow *= smoothstep(9.0, 20.0, away);
  // Nothing stands between the eye and what it looks at.
  vec3 sight = uFoc - uEye;
  float along = clamp(dot(base - uEye, sight) / dot(sight, sight), 0.0, 1.0);
  vec3 ray = uEye + sight * along;
  return grow * mix(1.0, smoothstep(A.w * 0.30 + 1.5, A.w * 0.40 + 6.0, length(base.xz - ray.xz)), 1.0 - smoothstep(A.w, A.w * 1.4, ray.y - base.y));
}`
const vert = /* glsl */ `
${head}
attribute vec4 aLeaf; // number of the leaf, corner; or for the trunk: -1, height 0..1, direction round it
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vCol = vec3(0.0);
  float grow = grown();
  if (A.w <= 0.0 || grow < 0.01) return;
  vec3 base = A.xyz - uOrg, own = dabHash(vec2(B.z * 613.0, 3.7)), c, n, leaf;
  float kind = B.x, S = A.w * grow, deep, day = smoothstep(-0.02, 0.05, uSun.y);
  if (aLeaf.x < 0.0) {
    if (kind > 1.5) return;
    // A trunk with a foot, leaning a little, up into the crown.
    float y = aLeaf.y, w = (kind < 0.5 ? 0.026 : 0.019) * (1.0 - 0.62 * y) * (1.0 + 0.9 * pow(1.0 - y, 14.0));
    n = vec3(cos(aLeaf.z), 0.0, sin(aLeaf.z));
    c = vec3(0.0, y * (kind < 0.5 ? 0.66 : 0.93) - 0.03, 0.0) + n * w * (0.9 + 0.2 * fract(aLeaf.z * 3.7 + own.x)) + vec3(own.y - 0.5, 0.0, own.z - 0.5) * 0.10 * y * y;
    leaf = (kind < 0.5 ? vec3(0.235, 0.205, 0.175) : vec3(0.335, 0.295, 0.255)) * (0.82 + 0.36 * fract(sin(aLeaf.z * 7.0 + own.x * 9.0) * 43.7));
    deep = 0.75 - 0.35 * y;
  } else {
    float d = aLeaf.x, f = (d + 0.5) / uMany, phi = d * 2.39996 + B.z * 40.0;
    vec3 r = dabHash(vec2(d + 0.5, B.z * 977.0)), dir;
    vec2 size;
    float knots = mod(d, kind < 0.5 ? 7.0 : 4.0);
    if (kind < 0.5) { // oak, chestnut
      dir = ball(1.0 - 1.6 * f, phi, r, 0.7);
      vec3 knot = (dabHash(vec2(knots, B.z * 71.0)) - 0.5) * vec3(0.46, 0.28, 0.46);
      c = vec3(0.0, 0.63, 0.0) + knot + dir * 0.19 * (0.62 + 0.62 * r.x);
      leaf = mix(vec3(0.130, 0.185, 0.095), vec3(0.235, 0.275, 0.130), own.x * 0.5 + 0.5 * r.y);
      size = vec2(0.86, 0.52);
    } else if (kind < 1.5) { // pine, eucalyptus
      float y = mix(0.36, 1.0, pow(1.0 - f, 0.8)), w = 0.18 * (1.0 - smoothstep(0.60, 1.02, y)) * (0.35 + 1.15 * r.x) + 0.015;
      dir = normalize(vec3(cos(phi), 0.45, sin(phi)) + (r - 0.5) * 0.6);
      c = vec3(cos(phi) * w, y, sin(phi) * w);
      leaf = mix(vec3(0.105, 0.160, 0.105), vec3(0.200, 0.235, 0.150), own.x * 0.5 + 0.5 * r.y);
      size = vec2(0.80, 0.34);
    } else { // hedge, gorse, heather
      dir = ball(1.0 - f, phi, r, 0.6);
      vec3 knot = (dabHash(vec2(knots, B.z * 71.0)) - 0.5) * vec3(0.6, 0.1, 0.6);
      c = vec3(0.0, 0.05, 0.0) + knot + dir * vec3(0.30, 0.42, 0.30) * (0.70 + 0.45 * r.x);
      leaf = mix(vec3(0.160, 0.205, 0.095), vec3(0.260, 0.285, 0.135), r.y);
      if (B.y > 0.5) leaf = mix(leaf, B.y > 1.5 ? vec3(0.37, 0.29, 0.31) : vec3(0.64, 0.52, 0.13), step(0.55, r.z) * smoothstep(0.0, 0.5, dir.y));
      size = vec2(1.05, 0.70);
    }
    leaf *= uLeaf;
    // Fewer leaves are larger ones, so that a crown is as full.
    size *= 0.090 * sqrt(260.0 / uMany) * (0.6 + 0.8 * r.z);
    n = dir;
    vec3 face = normalize(dir + (r.yzx - 0.5) * 1.1), side = normalize(cross(face, vec3(0.13, 1.0, 0.21))), up = cross(side, face);
    float spin = r.y * 6.2832, a = sin(spin), b = cos(spin);
    c += (side * b + up * a) * aLeaf.y * size.x + (up * b - side * a) * aLeaf.z * size.y;
    ${REDUCED_MOTION ? '' : 'c.xz += sin(uTime * 1.3 + base.x * 0.3 + phi * 0.05) * 0.006 * c.y;'}
    deep = kind < 1.5 ? smoothstep(0.25, 0.95, c.y) : smoothstep(0.0, 0.45, c.y);
    // Leaves further in are in the shade of the others.
    deep *= 0.45 + 0.55 * smoothstep(0.1, 0.8, r.x);
  }
  float sunny = clamp(dot(n, uSun) * 0.75 + 0.25, 0.0, 1.0) * day;
  float through = aLeaf.x < 0.0 ? 0.0 : pow(max(dot(normalize(base - uEye), uSun), 0.0), 6.0) * 0.35 * day;
  vec3 col = leaf * 1.5 * (skyFill() * mix(0.50, 1.0, deep) * (0.74 + 0.26 * n.y) + sunLight() * (sunny * mix(0.40, 1.0, deep) + through));
  // Behind a scan that has trees of its own these are in the shade, and paler.
  float shy = uShy.w * (1.0 - smoothstep(uShy.z + 15.0, uShy.z + 90.0, distance(base.xz, uShy.xy)));
  col = mix(col, toned(col, 0.35) * vec3(0.52, 0.60, 0.58), shy);
  vec3 at = base + c * S, to = at - uEye;
  float way = length(to);
  vCol = mix(col, sky(to / way), haze(way, at.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`
const frag = /* glsl */ `
precision highp float;
varying vec3 vCol;
void main() { gl_FragColor = vec4(vCol, 1.0); }`

/** The shade at the foot of a tree, laid away from the sun. */
const shadeVert = /* glsl */ `
${head}
varying vec2 vAt;
varying float vDark;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vCol = vec3(0.0);
  float grow = grown();
  if (A.w <= 0.0 || grow < 0.01) return;
  float S = A.w * grow, tall = B.x < 1.5 ? S : S * 0.5, el = max(uSun.y, 0.12);
  vec2 off = -normalize(uSun.xz + 1e-5);
  float run = min(tall * 0.62 * sqrt(1.0 - el * el) / el, tall * 2.6);
  vAt = position.xz * 2.0;
  vec2 long_ = off * position.x * 2.0 * (S * 0.34 + run * 0.60), wide = vec2(-off.y, off.x) * position.z * 2.0 * S * 0.36;
  vec3 at = A.xyz - uOrg + vec3(off.x, 0.0, off.y) * run * 0.5 + vec3(long_.x + wide.x, 0.22, long_.y + wide.y);
  vDark = 0.62 * grow * mix(0.35, 1.0, smoothstep(0.15, 0.9, sunLight().y)) * (1.0 - haze(distance(at, uEye), at.y));
  // It is a level sheet: from low down it would be seen from its edge, and on a slope from below.
  vec3 low = uEye - A.xyz + uOrg;
  vDark *= smoothstep(0.06, 0.24, low.y / length(low));
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`
const shadeFrag = /* glsl */ `
precision highp float;
varying vec2 vAt;
varying float vDark;
void main() { gl_FragColor = vec4(0.070, 0.080, 0.085, vDark * (1.0 - smoothstep(0.35, 1.0, length(vAt)))); }`

/** What the shaders are told besides the light, the same for every ring. */
export const eyes = { uOrg: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector3() }, uFoc: { value: new THREE.Vector3() }, uLeaf: { value: U.uLook.value[0] }, /** East, south and radius of the scan that is visited, and how far the trees around step back for it. */ uShy: { value: new THREE.Vector4() } }

/** One ring of plants, `near` to `far` metres from the eye, each of `leaves` leaves. */
export function grove(table: THREE.DataTexture, row: number, ring: { plants: number; leaves: number; near: number; far: number }) {
  const g = new THREE.InstancedBufferGeometry()
  const at: number[] = []
  // A leaf is a kite with a bent spine.
  for (let d = 0; d < ring.leaves; d++) for (const [x, y] of [[-1, 0], [0.15, -1], [1, 0], [1, 0], [0.15, 1], [-1, 0]]) at.push(d, x, y, 0)
  const [sides, steps] = [ring.near ? 5 : 8, ring.near ? 2 : 6]
  for (let j = 0; j < steps; j++) for (let i = 0; i < sides; i++) {
    const [a, b] = [(i / sides) * 6.2832, ((i + 1) / sides) * 6.2832]
    // Closer together at the foot, where it widens.
    const [p, q] = [(j / steps) ** 2, ((j + 1) / steps) ** 2]
    for (const [y, t] of [[p, a], [q, b], [p, b], [p, a], [q, a], [q, b]]) at.push(-1, y, t, 0)
  }
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(at, 4))
  // three counts the corners by this one.
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((at.length / 4) * 3), 3))
  g.instanceCount = 0
  const uniforms = { ...U, ...eyes, uTable: { value: table }, uBand: { value: new THREE.Vector2(ring.near, ring.far) }, uMany: { value: ring.leaves } }
  const wood = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, defines: { ROW: row }, side: THREE.DoubleSide }))
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const s = new THREE.InstancedBufferGeometry()
  s.setIndex(flat.index)
  s.instanceCount = 0
  s.setAttribute('position', flat.getAttribute('position'))
  const shade = new THREE.Mesh(s, new THREE.ShaderMaterial({ vertexShader: shadeVert, fragmentShader: shadeFrag, uniforms, defines: { ROW: row }, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }))
  shade.renderOrder = 2
  const group = new THREE.Group().add(wood, shade)
  for (const m of [wood, shade]) m.frustumCulled = false
  return {
    group,
    /** Only as many as stand there are drawn. */
    count: (n: number) => (g.instanceCount = s.instanceCount = n),
    dispose() {
      for (const m of [wood, shade]) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
  }
}
