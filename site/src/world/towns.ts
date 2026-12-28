import * as THREE from 'three'
import { DATA_BASE, PHONE } from '../config'
import { GLSL, PLACE_SLOTS, U } from './shared'
import { ask, file, final, later, patient } from '../net'
import { inflate } from './inflate'
import type { Spots } from './splats'
import { type Box, SAMPLE, type Terrain } from './terrain'
import { get } from '../store'
import { smooth } from './way'

interface TownsMeta {
  attribution: string
  block: number
  pad: number
  unit: number
  /** x, z, number of buildings */
  blocks: [number, number, number][]
  areas: { kind: string; ring: [number, number][] }[]
}
interface Block {
  bx: number
  bz: number
  state: 'empty' | 'loading' | 'ready' | 'none'
  mesh?: THREE.Mesh
  shade?: THREE.Mesh
  stands?: Stand[]
}

/** The middle of a house on the map. */
interface House { x: number; z: number; /** Metres that it was moved up since it was built, because the land under it changed. */ up?: number; /** A large church: a scan on its ground cuts out a piece of it and leaves the rest. */ stays: boolean }

/** All that stands on one outline: where its corners are in the tables, so that it can follow the land. */
interface Stand {
  outline: [number, number][]
  /** The corners of its further parts, which stand on the same floor. Its walls go down to the lowest of all. */
  parts: [number, number][]
  eaves: number
  house?: House
  box: [number, number, number, number]
  /** First and last corner in the mesh and in its shade. */
  from: number
  to: number
  shade: [number, number]
  /** Height it stands on, and where its walls end below that. */
  ground: number
  deep: number
}
/** On a slope a house stands a little above its lowest corner, or its uphill side would drown. */
function seatOf({ outline, parts, eaves }: Pick<Stand, 'outline' | 'parts' | 'eaves'>, height: (p: [number, number]) => number) {
  let [low, high, sum] = [Infinity, 0, 0]
  for (const p of outline) {
    const y = height(p)
    low = Math.min(low, y)
    high = Math.max(high, y)
    sum += y / outline.length
  }
  const ground = Math.round(Math.max(0, low + (sum - low) * 0.5, Math.min(high, high + 2.4 - eaves)) * 8) / 8
  for (const p of parts) low = Math.min(low, height(p))
  return { ground, deep: low - ground - 2.5 }
}

/** What a surface is made of, sent along with its direction. */
const WALL = 0
const ROOF = 1
const DECK = 2
const TRIM = 3
/** Width in metres of the shade that a building lays on the ground around it. */
const SHADE = 3.2
/** Metres that the walls of a flat roof rise above it, at the most. */
const EDGE = 0.9
/** Houses that can step aside at once. */
const ASIDE = 96
/** Metres that a house leaves free on every side of the way of the camera. */
const BESIDE = 4
/** Where the eye is, and what it looks at. */
export interface Sight { eye: THREE.Vector3Like; at: THREE.Vector3Like }

const grow = /* glsl */ `
${GLSL}
attribute vec4 aSeat; // centre x, centre z, ground height, height of the walls; all in 1/8 m; the third is raised by 32768 for large churches, the last also holds half the width in 4 m, times 2048
uniform vec4 uClear[SLOTS];
uniform mediump sampler2DArray uHoles;
uniform float uHole[SLOTS];
uniform vec3 uEye; // where the visitor is, also while the shadows are drawn from the sun
uniform vec3 uAside[ASIDE]; // single houses that stand in the way: middle, and how far each has gone. From 2 to 3: in dots
uniform int uAsides;
varying float vR;
varying vec3 vCut; // where on the land, and 1 for a building that is cut open for a capture instead of making way
varying vec4 vAway; // where in its block, and how far it has gone in dots, standing as high as ever
// Blocks grow out of the ground on approach, not all at once.
float grown() {
  vec4 mid = modelMatrix * vec4(aSeat.x * 0.125 - PAD, 0.0, aSeat.y * 0.125 - PAD, 1.0);
  float r = hash12(floor(aSeat.xy * 0.125) * 0.37);
  vR = r;
  float reach = ${PHONE ? '6500.0' : '7500.0'} * (0.72 + 0.28 * r);
  float rise = 1.0 - smoothstep(reach * 0.72, reach, distance(mid.xyz, uEye));
  // Where a capture stands they make room for it, large buildings already when they reach into it. A large
  // church is a landmark: it goes only when the capture is of itself, and otherwise loses just the piece inside.
  float wide = floor(aSeat.w / 2048.0) * 4.0, stays = step(32767.5, aSeat.z);
  vCut = vec3((modelMatrix * vec4(position.x, 0.0, position.z, 1.0)).xz, stays);
  for (int k = 0; k < SLOTS; k++) {
    float R = max(uClear[k].z, 1.0), d = length(mid.xz - uClear[k].xy);
    d = mix(max(d - min(wide, 0.35 * R), 0.0) / R + (r - 0.5) * 0.12, d / R * 1.6, stays);
    float goes = 1.0 - smoothstep(0.92, 1.12, d);
    if (uHole[k] > 0.0 && uClear[k].w > 0.0) {
      // A capture with a ground plan takes only the houses that it shows itself.
      vec2 q = (mid.xz - uClear[k].xy) / uHole[k] * 0.5 + 0.5;
      goes = min(q.x, q.y) > 0.0 && max(q.x, q.y) < 1.0 ? smoothstep(0.25, 0.4, textureLod(uHoles, vec3(q, float(k)), 0.0).r) : 0.0;
    }
    rise *= 1.0 - uClear[k].w * goes;
  }
  vAway = vec4(position, 0.0);
  for (int k = 0; k < uAsides; k++) if (distance(mid.xz, uAside[k].xy) < 0.3) {
    if (uAside[k].z > 1.5) vAway.w = uAside[k].z - 2.0;
    else rise *= 1.0 - uAside[k].z;
  }
  // A block that has just been built rises too: its mesh is stretched from flat to full height.
  return rise * modelMatrix[1][1];
}`
const cut = /* glsl */ `
uniform vec4 uClear[SLOTS];
varying vec3 vCut;
varying vec4 vAway;
/** Something large goes in dots that get smaller, k: how far. */
bool dotted(vec3 p, float k) {
  vec2 q = vec2(p.x + p.z * 0.37, p.z - p.x * 0.37 + p.y * 1.7) * 3.2;
  float rnd = fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5453);
  return k > 0.0 && length(fract(q) - 0.5) > 0.85 * (1.0 - k * (1.02 + 0.35 * rnd));
}
void makeWay() {
  if (dotted(vAway.xyz, vAway.w)) discard;
  if (vCut.z > 0.5) for (int k = 0; k < SLOTS; k++) if (length(vCut.xy - uClear[k].xy) < uClear[k].z * 0.8 * uClear[k].w) discard;
}`
/** Shadows that the model throws on itself and on the land. uCast: middle x, z, reach, strength. */
const shadow = /* glsl */ `
uniform sampler2DShadow uShadow;
uniform mat4 uShadowM;
uniform vec4 uCast;
float sunReaches(vec3 w, vec3 n) {
  float here = uCast.w * (1.0 - smoothstep(0.72, 0.98, length(w.xz - uCast.xy) / uCast.z));
  if (here < 0.01) return 1.0;
  vec3 q = (uShadowM * vec4(w + n * uCast.z * 0.0022, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(q, vec3(0.004))) || any(greaterThan(q, vec3(0.996)))) return 1.0;
  q.z -= 2e-5 + uCast.z * 1.5e-7;
  float t = 0.9 / float(textureSize(uShadow, 0).x);
  float s = texture(uShadow, q) * 0.28;
  s += texture(uShadow, q + vec3(t, t * 0.6, 0.0)) * 0.18 + texture(uShadow, q + vec3(-t * 0.6, t, 0.0)) * 0.18;
  s += texture(uShadow, q + vec3(-t, -t * 0.6, 0.0)) * 0.18 + texture(uShadow, q + vec3(t * 0.6, -t, 0.0)) * 0.18;
  return mix(1.0, s, here);
}`
const vert = /* glsl */ `
${grow}
attribute vec4 aFace; // direction, and 8 x kind + part
attribute vec2 aSpan; // walls: metres along and whole length, x 10; roofs: metres above the eaves, x 10
varying vec3 vWorld, vFace;
varying vec2 vSpan;
varying float vUp, vTop;
flat varying int vWhat;
void main() {
  float rise = grown();
  if (rise < 0.004) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec4 w = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
  w.y = mod(aSeat.z, 32768.0) * 0.125 * uExag + (position.y > 0.0 ? position.y * rise : position.y);
  vWorld = w.xyz;
  vFace = aFace.xyz;
  vWhat = int(aFace.w * 127.0 + 0.5);
  vSpan = aSpan * 0.1;
  vUp = position.y;
  vTop = mod(aSeat.w, 2048.0) * 0.125;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const depthFrag = /* glsl */ `
precision highp float;
#define SLOTS ${PLACE_SLOTS}
${cut}
void main() { makeWay(); gl_FragColor = vec4(1.0); }`
const frag = /* glsl */ `
precision highp float;
${GLSL}
${PHONE ? '' : shadow}
${cut}
varying vec3 vWorld, vFace;
varying vec2 vSpan;
varying float vUp, vTop, vR;
flat varying int vWhat;
void main() {
  makeWay();
  vec3 to = vWorld - cameraPosition;
  float d = length(to);
  int part = vWhat & 7, kind = vWhat >> 3;
  vec3 n = normalize(vFace);
  float r2 = fract(vR * 37.7), r3 = fract(vR * 91.3), r4 = fract(vR * 211.9);
  // Colours taken from the drone scans, a little chalky, as if painted on card: plaster, granite, clay.
  vec3 wall = mix(vec3(0.690, 0.665, 0.615), vec3(0.640, 0.590, 0.505), r3 * r3);
  wall = mix(wall, vec3(0.505, 0.490, 0.465), step(0.74, r2));
  wall = mix(wall, vec3(0.665, 0.545, 0.430), step(0.93, r2));
  wall *= 0.92 + 0.12 * r4;
  vec3 clay = mix(vec3(0.505, 0.350, 0.280), vec3(0.590, 0.465, 0.375), r4);
  clay = mix(clay, vec3(0.470, 0.420, 0.380), 0.75 * step(0.84, r3));
  vec3 stone = vec3(0.560, 0.515, 0.440);
  if (kind == 1 || kind == 2) wall = stone * (0.96 + 0.08 * r4);
  if (kind == 2) clay = stone * vec3(0.90, 0.89, 0.90);
  if (kind == 3) { wall = mix(vec3(0.645, 0.615, 0.565), vec3(0.590, 0.570, 0.540), r2); clay = mix(vec3(0.530, 0.430, 0.365), vec3(0.540, 0.515, 0.475), step(0.35, r3)); }
  if (kind == 4) { wall = vec3(0.500, 0.450, 0.385); }
  clay *= uLook[3];
  wall *= uLook[4];
  vec3 paint = part == ${WALL} ? wall : part == ${ROOF} ? clay : part == ${DECK} ? mix(wall, vec3(0.560, 0.515, 0.455), 0.7) : kind == 0 && vTop > 0.0 ? mix(wall, vec3(0.60, 0.52, 0.45), 0.4) : wall * 1.06;
  float open = 1.0, lit = 0.0;
  if (part == ${WALL}) {
    // Shade gathers where a wall meets the street and under the eaves.
    open = mix(0.52, 1.0, smoothstep(-1.0, 7.0, vUp)) * mix(0.74, 1.0, smoothstep(0.0, 1.0, vTop - vUp + 0.12));
    if ((kind == 0 || kind == 3) && vTop > 2.6 && vUp < vTop) {
      // Windows only as shallow marks, gone before they could flicker.
      vec2 many = max(vec2(floor(vSpan.y / 3.1 + 0.35), floor(vTop / 2.9)), vec2(0.0, 1.0));
      if (many.x > 0.5) {
        vec2 q = vec2(vSpan.x / vSpan.y, vUp / vTop) * many;
        vec2 fw = fwidth(q) + 1e-4;
        vec2 c = abs(fract(q) - vec2(0.5, 0.52));
        vec2 size = kind == 3 ? vec2(0.36, 0.22) : vec2(0.17, 0.27);
        vec2 in_ = 1.0 - smoothstep(size - fw * 0.6, size + fw * 0.6, c);
        float seen = 1.0 - smoothstep(0.25, 0.6, max(fw.x, fw.y));
        float w = mix(size.x * size.y * 4.0, in_.x * in_.y, seen) * step(0.0, vUp);
        paint = mix(paint, paint * vec3(0.60, 0.63, 0.69), w * 0.5);
        lit = in_.x * in_.y * seen * step(0.80, hash12(floor(q) + floor(vR * 977.0))) * (1.0 - smoothstep(0.10, 0.45, uDay));
      }
    }
    if (kind == 1 || kind == 2) {
      // Churches: tall narrow lights along the nave, one open arch on every side of a belfry.
      bool belfry = kind == 2 && vSpan.y < 9.0 && vSpan.y > 1.4;
      float many = belfry ? 1.0 : floor(vSpan.y / 7.5);
      if (many > 0.5) {
        float each = vSpan.y / many;
        float half_ = belfry ? each * 0.19 : 0.55, tall = belfry ? each * 0.55 : min(4.0, vTop * 0.34);
        float x = (fract(vSpan.x / each) - 0.5) * each, y = vTop - vUp - (belfry ? each * 0.16 : vTop * 0.22);
        float a = length(vec2(x, min(y - half_, 0.0))) - half_, fw = fwidth(vUp) + fwidth(x * step(abs(x), each * 0.3)) + 1e-3;
        float w = (1.0 - smoothstep(-fw, fw * 0.5, a)) * step(0.0, y) * step(y, tall) * (1.0 - smoothstep(0.5, 1.5, fw / half_));
        paint = mix(paint, paint * vec3(0.42, 0.42, 0.47), w * (belfry ? 0.85 : 0.5));
      }
    }
  } else if (part == ${ROOF}) {
    // Lighter towards the ridge, with a breath of tile rows close by.
    open = 0.90 + 0.12 * smoothstep(0.0, 3.0, vSpan.x);
    float rows = vSpan.x * 5.0, fw = fwidth(rows);
    if (kind != 2) open *= 1.0 - 0.10 * smoothstep(0.55, 0.95, fract(rows)) * (1.0 - smoothstep(0.15, 0.5, fw));
    if (!gl_FrontFacing && dot(n, to) > 0.0) open *= 0.45;
  }
  // From afar a town is one tone, without dark specks or glinting walls.
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.85 * smoothstep(2200.0, 5500.0, d)));
  open = mix(open, 0.96, smoothstep(2500.0, 7000.0, d));
  paint = mix(paint, vec3(0.490, 0.420, 0.365) * mix(uLook[3], uLook[4], 0.4), 0.75 * smoothstep(1500.0, 5500.0, d));
  paint = mix(paint * vec3(0.60, 0.60, 0.66), paint, uDay);
  // Card and clay scatter light a little round the corner.
  float sun = max((dot(n, uSun) + 0.12) / 1.12, 0.0) * smoothstep(-0.02, 0.05, uSun.y);
  ${PHONE ? '' : 'sun *= sunReaches(vWorld, n);'}
  vec3 col = paint * (skyFill() * (0.84 + 0.16 * n.y) * open + sunLight() * sun * 0.66 * mix(1.0, open, 0.5));
  col += vec3(0.95, 0.58, 0.26) * lit * 0.55;
  col = mix(col, sky(to / d), haze(d, vWorld.y));
  gl_FragColor = vec4(col, 1.0);
}`
const shadeVert = /* glsl */ `
${grow}
attribute float aEdge;
varying float vEdge;
void main() {
  float rise = grown();
  vEdge = aEdge * smoothstep(0.1, 0.9, rise) * (1.0 - vAway.w);
  vAway.w = 0.0;
  vec4 w = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
  w.y = position.y * uExag + 0.1;
  float d = distance(w.xyz, cameraPosition);
  vEdge *= 1.0 - smoothstep(1800.0, 3200.0, d);
  // In the soft fog of a scan it goes with its house. It is squared later.
  if (uMurk.x > 0.0 || uRoom > 0.0) vEdge *= sqrt(1.0 - max(murk(d), uRoom));
  gl_Position = projectionMatrix * viewMatrix * w;
  if (rise < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`
const shadeFrag = /* glsl */ `
precision highp float;
#define SLOTS ${PLACE_SLOTS}
${cut}
varying float vEdge;
varying float vR;
void main() { makeWay(); gl_FragColor = vec4(0.085, 0.075, 0.080, 0.62 * vEdge * vEdge); }`

// The same triangles as the terrain, laid over it once more to darken what the houses keep from the sun.
const landVert = /* glsl */ `
${GLSL}
attribute float aH, aL;
uniform float uSea;
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
  w.y = max(aH + aL * uSea, 0.0) * uExag;
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const landFrag = /* glsl */ `
precision highp float;
${GLSL}
${shadow}
uniform vec4 uCut[SLOTS];
varying vec3 vWorld;
void main() {
  for (int k = 0; k < SLOTS; k++) {
    vec2 a = abs(vWorld.xz - uCut[k].xy);
    if (uCut[k].w > 0.5 && max(a.x, a.y) < uCut[k].z) discard;
  }
  if (underHall(vWorld.xz)) discard;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  n *= sign(n.y);
  float s = sunReaches(vWorld, vec3(0.0, 0.3, 0.0));
  if (s > 0.995) discard;
  vec3 fill = skyFill(), sun = max(dot(n, uSun), 0.0) * smoothstep(-0.02, 0.05, uSun.y) * sunLight();
  float veil = haze(distance(vWorld, cameraPosition), vWorld.y);
  gl_FragColor = vec4(mix((fill + sun * s) / (fill + sun), vec3(1.0), veil), 1.0);
}`

/** Typed array that grows, so that shapes can be written without counting them first. */
class Pile<T extends Float32Array | Int8Array | Uint8Array | Uint16Array | Uint32Array> {
  n = 0
  constructor(private a: T) {}
  push(...v: number[]) {
    if (this.n + v.length > this.a.length) {
      const b = new (this.a.constructor as new (n: number) => T)(this.a.length * 2)
      b.set(this.a as never)
      this.a = b
    }
    for (let i = 0; i < v.length; i++) this.a[this.n++] = v[i]
  }
  done = () => this.a.slice(0, this.n) as T
}
type P2 = [number, number]
type P3 = [number, number, number]

/** Towns as an architect's model in plaster and clay, so that the captures stay the only photographic thing in view. */
export class Towns {
  group = new THREE.Group()
  readonly clear = { value: Array.from({ length: 3 }, () => new THREE.Vector4(0, 0, 1, 0)) }
  private meta?: TownsMeta
  private blocks: Block[] = []
  private job?: Generator<void, void>
  private busy = false
  private cast = {
    uEye: { value: new THREE.Vector3() },
    uShadow: { value: null as THREE.Texture | null },
    uShadowM: { value: new THREE.Matrix4() },
    uCast: { value: new THREE.Vector4(0, 0, 1, 0) },
  }
  private aside = { uAside: { value: Array.from({ length: ASIDE }, () => new THREE.Vector3()) }, uAsides: { value: 0 } }
  private mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { ...U, uClear: this.clear, ...this.aside, ...this.cast }, defines: { PAD: '1024.0', ASIDE }, side: THREE.DoubleSide })
  private shadeMat = new THREE.ShaderMaterial({ vertexShader: shadeVert, fragmentShader: shadeFrag, uniforms: { ...U, uClear: this.clear, ...this.aside, uEye: this.cast.uEye }, defines: { PAD: '1024.0', ASIDE }, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })
  private depthMat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: depthFrag, uniforms: { ...U, uClear: this.clear, ...this.aside, uEye: this.cast.uEye }, defines: { PAD: '1024.0', ASIDE }, side: THREE.DoubleSide })
  private landMat = new THREE.ShaderMaterial({
    vertexShader: landVert, fragmentShader: landFrag, uniforms: { ...U, ...this.cast, uSea: { value: 1 } }, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  })
  private land: THREE.Mesh[] = []
  private lamp = new THREE.OrthographicCamera()
  private film?: THREE.WebGLRenderTarget
  private drawn = ''
  private drawnFrom = ''
  private drawnAt = 0
  /** Around these points it is remembered where houses stand, so that nothing grows through them. */
  keep: { x: number; z: number; half: number }[] = []
  private taken = new Map<number, number>()
  /** Which house that is: its middle, as the shader knows it, and its number. */
  private owner = new Map<number, House>()
  /** All houses that reach into a cell, with the height of each: in a row of houses the tallest is not the only one in the way. */
  private crowd = new Map<number, Map<House, number>>()
  private gone = new Map<House, { want: number; now: number }>()
  /** Goes up whenever more houses are known. */
  version = 0
  private spot = (x: number, z: number) => Math.floor(x / 5 + 100000) * 262144 + Math.floor(z / 5 + 100000)
  built = (x: number, z: number) => this.taken.has(this.spot(x, z)) || this.more(x, z)
  /** Houses that are drawn elsewhere (house.ts): does one of them stand here? */
  more: (x: number, z: number) => boolean = () => false
  /** Height of the roof at a point, far below the ground where no house stands or where it made way for a scan. */
  roof = (x: number, z: number) => {
    const top = this.taken.get(this.spot(x, z))
    if (top === undefined) return -1e4
    const { ox, oz } = this.focus
    const house = this.owner.get(this.spot(x, z))!
    if ((this.gone.get(house)?.now ?? 0) > 0.5 || [...this.opened.values()].some((o) => o.k > 0.5 && this.standing(o.spots).has(house))) return -1e4
    return this.clear.value.some((c) => c.w > 0.5 && Math.hypot(x - ox - c.x, z - oz - c.y) < c.z) ? -1e4 : top + (house?.up ?? 0)
  }
  /** The same as it was built, for what must not depend on the moment. */
  top = (x: number, z: number) => this.taken.get(this.spot(x, z)) ?? -1e4
  /** The land has changed: what stands there goes with it, and so do the shadows. */
  reseat(where: Box[]) {
    const size = this.meta?.block
    if (!size) return
    for (const b of this.blocks) {
      if (!b.mesh || !b.stands) continue
      const [X, Z] = [b.bx * size, b.bz * size]
      const near = where.filter((w) => w[0] < X + size + 200 && w[2] > X - 200 && w[1] < Z + size + 200 && w[3] > Z - 200)
      if (!near.length) continue
      const pos = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute
      const seat = b.mesh.geometry.getAttribute('aSeat') as THREE.BufferAttribute
      const under = b.shade?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined
      const height = this.heightIn(X, Z)
      for (const s of b.stands) {
        if (!near.some((w) => s.box[0] < w[2] - X && s.box[2] > w[0] - X && s.box[1] < w[3] - Z && s.box[3] > w[1] - Z)) continue
        if (under && s.shade[1] > s.shade[0]) {
          for (let k = s.shade[0]; k < s.shade[1]; k++) under.setY(k, height([under.getX(k), under.getZ(k)]))
          under.addUpdateRange(s.shade[0] * 3, (s.shade[1] - s.shade[0]) * 3)
          under.needsUpdate = true
        }
        const { ground, deep } = seatOf(s, height)
        const by = ground - s.ground
        if (!by && Math.abs(deep - s.deep) < 0.01) continue
        for (let k = s.from; k < s.to; k++) {
          seat.setZ(k, seat.getZ(k) + by * 8)
          if (pos.getY(k) < -2) pos.setY(k, deep)
        }
        seat.addUpdateRange(s.from * 4, (s.to - s.from) * 4)
        pos.addUpdateRange(s.from * 3, (s.to - s.from) * 3)
        seat.needsUpdate = pos.needsUpdate = true
        if (s.house) s.house.up = (s.house.up ?? 0) + by
        s.ground = ground
        s.deep = deep
        this.moved++
      }
    }
  }
  /** Counts what was moved, so that the shadows are drawn again. */
  private moved = 0
  /** Height of the land for points of a block, as it is drawn at this moment. Beyond its edge the next block may still be coming in: reseat() follows. */
  private heightIn(X: number, Z: number) {
    return ([x, z]: P2) => this.terrain.height(X + x, Z + z)
  }
  /** Some houses are needed out of the way: those on the ground of a phone scan, and those between the eye and what it
   *  looks at. A large church stays, but not in a room that was scanned: its wall would stand in the arches.
   *  way: where the camera is about to be, the nearest first. What it would fly through, or close by before its lens, goes before it is there. */
  part(grounds: { x: number; z: number; r: number; on: number; spots?: Spots; open?: number; room?: boolean }[], eye?: THREE.Vector3Like, at?: THREE.Vector3Like, wide = 0, way: Sight[] = []) {
    for (const g of this.gone.values()) g.want = 0
    const give = (h: House, on: number) => {
      // How far these go is said by what is drawn in their place, see open().
      if (this.owned.has(h)) return
      const g = this.gone.get(h)
      if (g) g.want = Math.max(g.want, on)
      else if (this.gone.size < ASIDE) this.gone.set(h, { want: on, now: 0 })
    }
    const ask = (x: number, z: number, y: number, on: number, hidden = false) => {
      for (const [h, top] of this.crowd.get(this.spot(x, z)) ?? []) {
        if (top + (h.up ?? 0) < y || (h.stays && !hidden)) continue
        give(h, on)
      }
    }
    // These first: if there are ever too many, those far ahead stay.
    for (const { eye: e, at: a } of way) {
      const [dx, dz] = [a.x - e.x, a.z - e.z]
      const l = Math.hypot(dx, dz) || 1
      for (let d = -BESIDE; d < Math.min(0.5 * l, 60); d += 4) {
        const half = BESIDE + 0.35 * Math.max(0, d)
        const y = e.y + ((a.y - e.y) * d) / l - 1.5 - 0.1 * Math.max(0, d)
        for (let off = -half; off <= half + 0.01; off += (2 * half) / Math.ceil(half / 2)) ask(e.x + (dx * d - dz * off) / l, e.z + (dz * d + dx * off) / l, y, 1, true)
      }
    }
    for (const { x, z, r, on, spots, open = 0, room } of grounds) {
      if (on <= 0) continue
      if (spots) {
        for (const [h, from] of this.standing(spots)) if (from <= open && (!h.stays || (room && open > 0.02))) give(h, on)
      } else for (let a = -r; a <= r; a += 2) for (let b = -r; b <= r; b += 2) if (a * a + b * b <= r * r) ask(x + a, z + b, -1e3, on)
    }
    if (eye && at) {
      const [dx, dz] = [at.x - eye.x, at.z - eye.z]
      const l = Math.hypot(dx, dz) || 1
      const n = Math.ceil(l / 2)
      // A fan as wide as the picture where it reaches the scan.
      for (const side of [-0.3, -0.15, 0, 0.15, 0.3]) for (let k = 0; k < n; k++) {
        const t = k / n
        const off = side * wide * t
        ask(eye.x + dx * t - (dz / l) * off, eye.z + dz * t + (dx / l) * off, eye.y + (at.y - eye.y) * t - 0.5, 1, true)
      }
    }
  }
  /** The houses on the ground of a scan, and how far it has to open to reach each. Worked out once, until more houses are known. */
  private known = new WeakMap<Spots, { version: number; all: Map<House, number> }>()
  private standing(spots: Spots) {
    const old = this.known.get(spots)
    if (old?.version === this.version) return old.all
    const all = new Map<House, number>()
    for (const [x, z, from] of spots) for (const h of this.crowd.get(this.spot(x, z))?.keys() ?? []) all.set(h, Math.min(all.get(h) ?? 2, from))
    this.known.set(spots, { version: this.version, all })
    return all
  }
  /** Houses that make way for one that is drawn elsewhere, or for a look into it: by exactly k, not by and by, so that forwards and backwards look the same.
   *  Without spots they stand again. tall: how far a large church makes way, whose tower one wants to see from afar: it does not sink, it goes in dots as the
   *  roof of that house does, and its shadow with it. */
  open(id: string, spots?: Spots, k = 0, tall = k) {
    if (spots && k > 0) this.opened.set(id, { spots, k, tall })
    else this.opened.delete(id)
  }
  private opened = new Map<string, { spots: Spots; k: number; tall: number }>()
  private owned = new Set<House>()
  /** What else throws a shadow: drawn with its second material from the sun, and again whenever its state is another one. */
  readonly casters = new Map<string, { mesh: THREE.Mesh; mats: THREE.Material[]; /** Not for the shadow. */ not?: THREE.Object3D; state: string }>()
  /** What a house that is drawn elsewhere needs to look like those of the towns. */
  plaster = () => ({ vertex: GLSL, fragment: frag, depth: depthFrag, uniforms: { ...U, uClear: this.clear, ...this.cast } })
  private step(dt: number) {
    const { uAside, uAsides } = this.aside
    const { ox, oz } = this.focus
    let n = 0
    for (const [h, g] of this.gone) {
      g.now = g.want > g.now ? Math.min(g.want, g.now + dt / 0.35) : Math.max(g.want, g.now - dt / 0.8)
      if (g.now <= 0 && !g.want) this.gone.delete(h)
      else uAside.value[n++].set(h.x - ox, h.z - oz, smooth(0, 1, g.now))
    }
    this.owned.clear()
    for (const { spots, k, tall } of this.opened.values()) for (const h of this.standing(spots).keys()) {
      this.owned.add(h)
      if (n < ASIDE) uAside.value[n++].set(h.x - ox, h.z - oz, !h.stays ? k : tall > 0 && tall < 1 ? 2 + tall : tall)
    }
    uAsides.value = n
  }
  private occupy(outline: P2[], mid: P2, X: number, Z: number, top: number, house: House) {
    if (!this.keep.some((k) => Math.abs(X + mid[0] - k.x) < k.half && Math.abs(Z + mid[1] - k.z) < k.half)) return
    outline.forEach((p, j) => {
      const q = outline[(j + 1) % outline.length]
      const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3)
      const deep = Math.ceil(Math.hypot(p[0] - mid[0], p[1] - mid[1]) / 4)
      for (let a = 0; a <= n; a++) for (let b = 0; b <= deep; b++) {
        const [x, z] = [0, 1].map((k) => mid[k] + (p[k] + ((q[k] - p[k]) * a) / n - mid[k]) * (b / deep))
        const at = this.spot(X + x, Z + z)
        const all = this.crowd.get(at)
        if (all) all.set(house, Math.max(all.get(house) ?? -1e4, top))
        else this.crowd.set(at, new Map([[house, top]]))
        if (top >= (this.taken.get(at) ?? 0)) {
          this.taken.set(at, top)
          this.owner.set(at, house)
        }
      }
    })
  }
  private focus = { x: 0, z: 0, dist: 1e6, ox: 0, oz: 0 }

  constructor(private terrain: Terrain) {
    // Drawn before everything else, only to learn where the camera is and to refresh the shadows in time.
    const first = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }))
    first.renderOrder = -100
    first.frustumCulled = false
    first.onBeforeRender = (gl, _s, camera) => {
      this.cast.uEye.value.setFromMatrixPosition(camera.matrixWorld)
      if (!PHONE) this.shine(gl)
    }
    this.group.add(first)
  }

  /** Middle and half width of the shadowed land. It moves in steps, so that shadows hold still while you walk. */
  private reach() {
    const { x, z, dist } = this.focus
    const R = 300 * 1.6 ** Math.ceil(Math.max(0, Math.log((Math.min(dist, 3500) * 1.1) / 300) / Math.log(1.6)))
    const cell = R / 5
    return [Math.round(x / cell) * cell, Math.round(z / cell) * cell, R]
  }

  /** Draws the towns once from the sun. Only repeated when something has moved. */
  private shine(gl: THREE.WebGLRenderer) {
    if (!this.film) {
      this.film = new THREE.WebGLRenderTarget(2048, 2048)
      const d = (this.film.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType))
      d.compareFunction = THREE.LessEqualCompare
      d.minFilter = d.magFilter = THREE.LinearFilter
      this.cast.uShadow.value = d
      // It has to exist before the first town is drawn, even where there is no shadow yet.
      const target = gl.getRenderTarget()
      gl.setRenderTarget(this.film)
      gl.clear()
      gl.setRenderTarget(target)
    }
    const { dist, ox, oz } = this.focus
    const sun = U.uSun.value
    const cast = this.cast.uCast.value
    const up = THREE.MathUtils.smoothstep(sun.y, 0.0, 0.06)
    cast.w = 0.94 * up * (1 - THREE.MathUtils.smoothstep(dist, 3400, 4600))
    if (cast.w <= 0.01) return
    const [fx, fz, R] = this.reach()
    const key = [fx, fz, R, ox, oz, this.moved, U.uExag.value.toFixed(3), sun.x.toFixed(3), sun.y.toFixed(3), sun.z.toFixed(3), this.blocks.reduce((n, b) => n + (b.mesh?.scale.y ?? 0), 0),
      ...this.aside.uAside.value.slice(0, this.aside.uAsides.value).map((v) => `${v.x.toFixed(0)} ${v.z.toFixed(1)}`), ...this.clear.value.map((c) => (c.w > 0 ? `${c.w.toFixed(2)} ${c.z.toFixed(0)}` : '')), ...[...this.casters.values()].map((c) => c.state)].join()
    // On the walk the sun moves all the time; eight new pictures a second are plenty.
    const now = performance.now()
    const from = `${ox} ${oz}`
    if (key === this.drawn || (from === this.drawnFrom && now - this.drawnAt < 125)) return
    this.drawn = key
    this.drawnFrom = from
    this.drawnAt = now
    cast.set(fx - ox, fz - oz, R, cast.w)
    const y = this.terrain.survey(fx, fz) * U.uExag.value
    const cam = this.lamp
    Object.assign(cam, { left: -R, right: R, top: R, bottom: -R, near: 0, far: 8000 })
    cam.position.set(fx - ox, y, fz - oz).addScaledVector(sun, 4000)
    cam.up.set(0, 1, 0)
    if (sun.y > 0.98) cam.up.set(0, 0, -1)
    cam.lookAt(fx - ox, y, fz - oz)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
    this.cast.uShadowM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    const hidden = this.group.children.filter((c) => c.visible && !this.blocks.some((b) => b.mesh === c) && !(c as THREE.Group).isGroup)
    const target = gl.getRenderTarget()
    for (const c of hidden) c.visible = false
    for (const b of this.blocks) if (b.mesh) b.mesh.material = this.depthMat
    const off = [...this.casters.values()].flatMap((c) => (c.not?.visible ? [c.not] : []))
    for (const o of off) o.visible = false
    for (const { mesh, mats } of this.casters.values()) mesh.material = mats[1]
    gl.setRenderTarget(this.film)
    gl.clear()
    gl.render(this.group, cam)
    gl.setRenderTarget(target)
    for (const b of this.blocks) if (b.mesh) b.mesh.material = this.mat
    for (const { mesh, mats } of this.casters.values()) mesh.material = mats[0]
    for (const o of off) o.visible = true
    for (const c of hidden) c.visible = true
  }

  /** The land that can receive shadows: the terrain's own blocks, drawn once more. */
  private lay(fx: number, fz: number, R: number, ox: number, oz: number) {
    const size = this.meta?.block ?? 4096
    let n = 0
    for (let bx = Math.floor((fx - R) / size); bx <= Math.floor((fx + R) / size); bx++)
      for (let bz = Math.floor((fz - R) / size); bz <= Math.floor((fz + R) / size); bz++) {
        const g = this.terrain.settled(bx, bz) && this.terrain['fine'].get(bx + ',' + bz)?.mesh?.geometry
        if (!g) continue
        let l = this.land[n]
        if (!l) {
          this.land.push((l = new THREE.Mesh(g, this.landMat)))
          l.renderOrder = 0.5
          this.group.add(l)
        }
        l.geometry = g
        l.position.set(bx * size - ox, 0, bz * size - oz)
        l.updateMatrixWorld()
        l.visible = true
        n++
      }
    for (; n < this.land.length; n++) this.land[n].visible = false
  }

  /** Returns the credit line, or undefined where there is no town data. */
  async load() {
    const res = await patient((turn) => ask(DATA_BASE + 'towns.json', { turn }))
    if (!res.type.includes('json')) return
    const m: TownsMeta = JSON.parse(new TextDecoder().decode(res.body))
    this.meta = m
    this.blocks = m.blocks.map(([bx, bz]) => ({ bx, bz, state: 'empty' }))
    this.tint(m)
    return m.attribution
  }

  /** All areas painted into one small picture the terrain can look up: red town, green wood or park, blue water. */
  private tint(m: TownsMeta) {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const a of m.areas)
      for (const [x, z] of a.ring) {
        x0 = Math.min(x0, x)
        z0 = Math.min(z0, z)
        x1 = Math.max(x1, x)
        z1 = Math.max(z1, z)
      }
    if (!(x1 > x0)) return
    x0 -= 200
    z0 -= 200
    x1 += 200
    z1 += 200
    const px = Math.max(PHONE ? 110 : 56, Math.max(x1 - x0, z1 - z0) / 4000)
    const c = document.createElement('canvas')
    c.width = Math.ceil((x1 - x0) / px)
    c.height = Math.ceil((z1 - z0) / px)
    const g = c.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, c.width, c.height)
    g.globalCompositeOperation = 'lighter'
    const ink: Record<string, string> = { town: '#f00', wood: '#0f0', park: '#0a0', water: '#00f' }
    for (const a of m.areas) {
      if (!ink[a.kind]) continue
      g.fillStyle = ink[a.kind]
      g.beginPath()
      a.ring.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - x0) / px, (z - z0) / px))
      g.fill()
    }
    const tex = new THREE.CanvasTexture(c)
    tex.flipY = false
    tex.generateMipmaps = false
    tex.minFilter = tex.magFilter = THREE.LinearFilter
    this.terrain.setAreas(tex, x0, z0, c.width * px, c.height * px)
  }

  /** How much of the houses around a point stands, 0 to 1: for arriving in a town that is there already. */
  laid(x: number, z: number) {
    const m = this.meta
    if (!m) return 0
    const near = this.blocks.filter((b) => Math.hypot(Math.max(0, Math.abs((b.bx + 0.5) * m.block - x) - m.block / 2), Math.max(0, Math.abs((b.bz + 0.5) * m.block - z) - m.block / 2)) < 700)
    return near.length ? near.reduce((n, b) => n + (b.state === 'none' ? 1 : b.mesh?.scale.y ?? 0), 0) / near.length : 1
  }

  /** Something of each kind, so that the shaders can be prepared before the first town. */
  samples = () => [this.mat, this.shadeMat].map((m) => new THREE.Mesh(SAMPLE, m))

  /** `coming`: where the camera is going to come down. */
  update(dt: number, fx: number, fz: number, dist: number, ox: number, oz: number, coming: { x: number; z: number; dist: number }[] = []) {
    const m = this.meta
    if (!m) return
    this.focus = { x: fx, z: fz, dist, ox, oz }
    this.step(dt)
    if (!PHONE) {
      const [x, z, R] = this.reach()
      const shown = dist < 4600 && U.uSun.value.y > 0
      this.lay(x, z, shown ? R : -1e9, ox, oz)
    }
    const range = (d: number) => (d > 7000 ? 0 : PHONE ? 3500 : 5500)
    const reach = range(dist)
    const lands = coming.filter((q) => range(q.dist))
    const from = (b: Block, x: number, z: number) => Math.hypot(Math.max(0, Math.abs((b.bx + 0.5) * m.block - x) - m.block / 2), Math.max(0, Math.abs((b.bz + 0.5) * m.block - z) - m.block / 2))
    let next: Block | undefined
    let best = Infinity
    for (const b of this.blocks) {
      const d = from(b, fx, fz)
      const e = Math.min(...lands.map((q) => (from(b, q.x, q.z) < range(q.dist) ? from(b, q.x, q.z) : Infinity)))
      if (b.state === 'empty' && (d < reach || e < Infinity) && Math.min(d, e) < best && this.terrain.firm(b.bx, b.bz)) {
        best = Math.min(d, e)
        next = b
      }
      if (b.state === 'ready' && b.mesh) {
        if ((e === Infinity && (d > 11000 || dist > 30000)) || !this.terrain.settled(b.bx, b.bz)) {
          for (const q of [b.mesh, b.shade]) {
            if (!q) continue
            this.group.remove(q)
            q.geometry.dispose()
          }
          b.mesh = b.shade = b.stands = undefined
          b.state = 'empty'
        } else {
          b.mesh.position.set(b.bx * m.block - ox, 0, b.bz * m.block - oz)
          b.mesh.scale.y = Math.min(1, b.mesh.scale.y + dt / 1.2)
          if (b.shade) {
            b.shade.position.copy(b.mesh.position)
            b.shade.scale.y = b.mesh.scale.y
            b.shade.visible = d < 3200 && dist < 3600
          }
        }
      }
    }
    if (next && !this.busy) void this.fetch(next)
    // Building the shapes takes a few milliseconds of each frame until done.
    // Before the walk can start nobody sees a slow picture, and high over the land a town below must be there before the camera is.
    const end = performance.now() + (!get().ready ? (get().mode === 'overview' ? 10 : 24) : dist > 400 && lands.length ? 8 : 3)
    while (this.job && performance.now() < end) if (this.job.next().done) this.job = undefined
  }

  private async fetch(b: Block) {
    this.busy = true
    b.state = 'loading'
    try {
      this.job = this.build(b, await inflate(await file(`${DATA_BASE}towns/t_${b.bx}_${b.bz}.bin`)))
    } catch (e) {
      console.warn('town block missing', b.bx, b.bz, e)
      b.state = 'none'
      if (!final(e)) void later(15000).then(() => (b.state = 'empty'))
      this.busy = false
    }
  }

  /** Block format: see pipeline/bake_towns.py. */
  private *build(b: Block, raw: Uint8Array): Generator<void, void> {
    const m = this.meta!
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
    const count = view.getUint32(0, true)
    const room = count * 60
    const pos = new Pile(new Float32Array(room * 3))
    const face = new Pile(new Int8Array(room * 4))
    const seat = new Pile(new Uint16Array(room * 4))
    const span = new Pile(new Uint16Array(room * 2))
    const index = new Pile(new Uint32Array(room * 2))
    const sPos = new Pile(new Float32Array(count * 48))
    const sSeat = new Pile(new Uint16Array(count * 64))
    const sEdge = new Pile(new Uint8Array(count * 16))
    const sIndex = new Pile(new Uint32Array(count * 48))
    const X = b.bx * m.block
    const Z = b.bz * m.block
    const near = this.keep.some((k) => Math.abs(X + m.block / 2 - k.x) < k.half + m.block / 2 && Math.abs(Z + m.block / 2 - k.z) < k.half + m.block / 2)
    const survey = this.heightIn(X, Z)
    const stands: Stand[] = []
    let stand: Stand | undefined
    let top = 0
    let o = 4
    // Seat of the building in hand; its further parts share it.
    let at: number[] = [0, 0, 0]
    let wide = 0
    let deep = 0
    let house: House | undefined
    const point = (): P2 => {
      const p: P2 = [view.getUint16(o, true) * m.unit - m.pad, view.getUint16(o + 2, true) * m.unit - m.pad]
      o += 4
      return p
    }
    for (let i = 0; i < count; i++) {
      const roof = raw[o]
      const kind = raw[o + 1]
      const flags = raw[o + 2]
      const rise = raw[o + 3] / 10
      const eaves = Math.max(0.5, view.getUint16(o + 4, true) / 10)
      o += 6
      let base = 0
      if (flags & 4) {
        base = view.getUint16(o, true) / 10
        o += 2
      }
      const sizes = [raw[o++]]
      if (flags & 8) for (let k = raw[o++]; k > 0; k--) sizes.push(raw[o++])
      let rings = sizes.map((n) => Array.from({ length: n }, point))
      let nodes: P3[] = []
      let faces: number[][] = []
      if (roof === 3) {
        nodes = Array.from({ length: raw[o++] }, () => [...point(), (raw[o++] / 255) * rise] as P3)
        for (const r of rings)
          for (let j = 0; j < r.length; j++) {
            const k = raw[o++]
            faces.push(Array.from(raw.subarray(o, o + k)))
            o += k
          }
      } else if (roof === 1 || roof === 2) {
        // Four corners: the ridge runs between the middles of the two short sides.
        let r = rings[0]
        const l = (j: number) => Math.hypot(r[(j + 1) % 4][0] - r[j][0], r[(j + 1) % 4][1] - r[j][1])
        if (l(0) + l(2) > l(1) + l(3)) rings = [(r = [r[1], r[2], r[3], r[0]])]
        const A: P2 = [(r[0][0] + r[1][0]) / 2, (r[0][1] + r[1][1]) / 2]
        const B: P2 = [(r[2][0] + r[3][0]) / 2, (r[2][1] + r[3][1]) / 2]
        const f = roof === 1 ? 0 : Math.min(0.44, (l(0) + l(2)) / 4 / (Math.hypot(B[0] - A[0], B[1] - A[1]) || 1))
        nodes = [[A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, rise], [B[0] + (A[0] - B[0]) * f, B[1] + (A[1] - B[1]) * f, rise]]
        faces = [[0], [1, 0], [1], [0, 1]]
      }
      const outer = rings[0]
      if (outer.length < 3) continue
      const mid = outer.reduce((s, p) => [s[0] + p[0] / outer.length, s[1] + p[1] / outer.length] as P2, [0, 0] as P2)
      if (!(flags & 2)) {
        const its = seatOf({ outline: outer, parts: [], eaves }, survey)
        const { ground } = its
        deep = its.deep
        const [xs, zs] = [0, 1].map((k) => outer.map((p) => p[k]))
        stand = { outline: outer, parts: [], eaves, box: [Math.min(...xs) - SHADE, Math.min(...zs) - SHADE, Math.max(...xs) + SHADE, Math.max(...zs) + SHADE], from: pos.n / 3, to: 0, shade: [sPos.n / 3, 0], ...its }
        stands.push(stand)
        at = [(mid[0] + m.pad) * 8, (mid[1] + m.pad) * 8, ground * 8].map(Math.round)
        // Small houses go by their middle, large ones by how far they reach.
        const out = Math.max(...outer.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1])))
        wide = out > 14 ? Math.min(31, Math.round((out - 2) / 4)) : 0
        if (wide && (kind === 1 || kind === 2)) at[2] += 32768
      } else if (stand && !base) stand.parts.push(...outer)
      if (near) this.occupy(outer, mid, X, Z, (at[2] % 32768) / 8 + eaves + rise + (roof ? 0 : EDGE), (house = flags & 2 && house ? house : { x: X + at[0] / 8 - m.pad, z: Z + at[1] / 8 - m.pad, stays: at[2] > 32767 }))
      if (stand) stand.house ??= house
      const own = [at[0], at[1], at[2], Math.min(2047, Math.round(eaves * 8)) + 2048 * wide]
      top = Math.max(top, (at[2] % 32768) / 8 + eaves + rise)
      let v = pos.n / 3
      const put = (x: number, y: number, z: number, n: P3, part: number, u = 0, l = 0) => {
        pos.push(x, y, z)
        face.push(n[0] * 127, n[1] * 127, n[2] * 127, kind * 8 + part)
        seat.push(...own)
        span.push(Math.max(0, u * 10), l * 10)
        return v++
      }
      const quad = (a: P3, b: P3, c: P3, d: P3, n: P3, part: number, l = 0) => {
        const k = put(...a, n, part, 0, l)
        put(...b, n, part, l, l)
        put(...c, n, part, l, l)
        put(...d, n, part, 0, l)
        index.push(k, k + 1, k + 2, k, k + 2, k + 3)
      }
      /** The outline moved outwards by w. */
      const widen = (r: P2[], w: number) =>
        r.map((p, j) => {
          const a = r[(j + r.length - 1) % r.length]
          const c = r[(j + 1) % r.length]
          const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1
          const lc = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1
          const n = [(p[1] - a[1]) / la, -(p[0] - a[0]) / la]
          const q = [(c[1] - p[1]) / lc, -(c[0] - p[0]) / lc]
          const k = w / Math.max(0.5, 1 + n[0] * q[0] + n[1] * q[1])
          return [p[0] + (n[0] + q[0]) * k, p[1] + (n[1] + q[1]) * k] as P2
        })
      const lid = (rs: P2[][], y: number, part: number) => {
        const V = rs.map((r) => r.map((p) => new THREE.Vector2(...p)))
        const start = v
        for (const r of rs) for (const p of r) put(p[0], y, p[1], [0, 1, 0], part)
        for (const t of THREE.ShapeUtils.triangulateShape(V[0], V.slice(1))) index.push(start + t[0], start + t[1], start + t[2])
      }
      const pitched = faces.length > 0
      const parapet = roof === 0 && eaves > 4 ? (kind === 3 ? EDGE : 0.7) : 0
      const wallTop = eaves + parapet
      const foot = base || deep
      let e = 0
      for (const r of rings) {
        const over = pitched && kind !== 2 ? 0.4 : 0.15
        const wide = pitched || roof === 4 || roof === 5 ? widen(r, over) : r
        for (let j = 0; j < r.length; j++, e++) {
          const p = r[j]
          const q = r[(j + 1) % r.length]
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
          const n: P3 = [(q[1] - p[1]) / l, 0, -(q[0] - p[0]) / l]
          quad([p[0], foot, p[1]], [q[0], foot, q[1]], [q[0], wallTop, q[1]], [p[0], wallTop, p[1]], n, WALL, l)
          if (!pitched) continue
          const f = faces[e]
          const gable = f.length === 1 && Math.abs((nodes[f[0]][0] - p[0]) * n[0] + (nodes[f[0]][1] - p[1]) * n[2]) < 0.35
          const P = wide[j]
          const Q = wide[(j + 1) % r.length]
          if (gable) {
            const t = nodes[f[0]]
            const k = put(p[0], eaves, p[1], n, WALL, 0, 0)
            put(q[0], eaves, q[1], n, WALL, 0, 0)
            put(t[0], eaves + t[2], t[1], n, WALL, 0, 0)
            index.push(k, k + 1, k + 2)
          }
          // Roof plane over this wall, reaching past it as eaves.
          const drop = 0.4 * over
          const line: P3[] = [[P[0], eaves - drop, P[1]], [Q[0], eaves - drop, Q[1]], ...f.map((c) => [nodes[c][0], eaves + nodes[c][2], nodes[c][1]] as P3)]
          if (gable) {
            line[2] = [line[2][0] + n[0] * over, line[2][1], line[2][2] + n[2] * over]
            for (const [s, t] of [[line[1], line[2]], [line[2], line[0]]]) quad([s[0], s[1] - 0.22, s[2]], [t[0], t[1] - 0.22, t[2]], t, s, n, TRIM)
            continue
          }
          quad([P[0], eaves - drop - 0.22, P[1]], [Q[0], eaves - drop - 0.22, Q[1]], line[1], line[0], n, TRIM)
          let [nx, ny, nz] = [0, 0, 0]
          line.forEach((s, c) => {
            const t = line[(c + 1) % line.length]
            nx += (s[1] - t[1]) * (s[2] + t[2])
            ny += (s[2] - t[2]) * (s[0] + t[0])
            nz += (s[0] - t[0]) * (s[1] + t[1])
          })
          const k = (ny < 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1)
          const N: P3 = [nx * k, ny * k, nz * k]
          // Ridge ends over a gable reach out with the eaves.
          for (let c = 2; c < line.length; c++) {
            const id = f[c - 2]
            const g = faces.findIndex((h) => h.length === 1 && h[0] === id)
            if (g < 0) continue
            const [gn, near] = this.side(rings, g, nodes[id])
            if (near) line[c] = [line[c][0] + gn[0] * over, line[c][1], line[c][2] + gn[1] * over]
          }
          const start = v
          for (const s of line) put(...s, N, ROOF, s[1] - eaves + drop)
          if (line.length === 3) index.push(start, start + 1, start + 2)
          else for (const t of THREE.ShapeUtils.triangulateShape(line.map((s) => new THREE.Vector2(s[0], s[2])), [])) index.push(start + t[0], start + t[1], start + t[2])
        }
        if (roof === 4 || roof === 5) {
          // Pointed roofs and domes: rings drawn in towards the middle.
          const steps = roof === 4 ? [[1, 0], [0, 1]] : [[1, 0], [0.94, 0.36], [0.72, 0.7], [0.4, 0.92], [0, 1]]
          for (let c = 1; c < steps.length; c++)
            for (let j = 0; j < wide.length; j++) {
              const s = (p: P2, [w, h]: number[]): P3 => [mid[0] + (p[0] - mid[0]) * w, eaves + rise * h, mid[1] + (p[1] - mid[1]) * w]
              const p = wide[j]
              const q = wide[(j + 1) % wide.length]
              const [A, B, C, D] = [s(p, steps[c - 1]), s(q, steps[c - 1]), s(q, steps[c]), s(p, steps[c])]
              const n = new THREE.Vector3(D[0] + C[0] - A[0] - B[0], D[1] + C[1] - A[1] - B[1], D[2] + C[2] - A[2] - B[2]).cross(new THREE.Vector3(q[0] - p[0], 0, q[1] - p[1])).normalize()
              if (n.y < 0) n.negate()
              quad(A, B, C, D, [n.x, n.y, n.z], ROOF)
            }
        }
      }
      if (roof === 6) lid(rings, eaves, kind === 0 || kind === 3 ? DECK : TRIM)
      if (roof === 0) {
        const inner = parapet ? rings.map((r) => widen(r, -0.45)) : rings
        lid(inner, eaves, DECK)
        if (parapet)
          rings.forEach((r, c) => {
            const s = inner[c]
            for (let j = 0; j < r.length; j++) {
              const h = (j + 1) % r.length
              const l = Math.hypot(r[h][0] - r[j][0], r[h][1] - r[j][1]) || 1
              quad([r[j][0], wallTop, r[j][1]], [r[h][0], wallTop, r[h][1]], [s[h][0], wallTop, s[h][1]], [s[j][0], wallTop, s[j][1]], [0, 1, 0], TRIM)
              quad([s[j][0], eaves, s[j][1]], [s[h][0], eaves, s[h][1]], [s[h][0], wallTop, s[h][1]], [s[j][0], wallTop, s[j][1]], [-(r[h][1] - r[j][1]) / l, 0, (r[h][0] - r[j][0]) / l], TRIM)
            }
          })
      }
      if (!PHONE && !base && eaves > 2)
        for (const r of rings) {
          const wide = widen(r, Math.min(SHADE, 1 + eaves * 0.35))
          const start = sPos.n / 3
          r.forEach((p, j) => {
            for (const [q, a] of [[p, 255], [wide[j], 0]] as [P2, number][]) {
              sPos.push(q[0], survey(q), q[1])
              sSeat.push(...own)
              sEdge.push(a)
            }
            const h = (j + 1) % r.length
            sIndex.push(start + j * 2, start + j * 2 + 1, start + h * 2, start + h * 2, start + j * 2 + 1, start + h * 2 + 1)
          })
        }
      if (stand) {
        stand.to = pos.n / 3
        stand.shade[1] = sPos.n / 3
      }
      if (i % 12 === 0) yield
    }
    const mesh = (mat: THREE.Material, parts: Record<string, [ArrayLike<number> & ArrayBufferView, number, boolean]>, ix: Uint32Array) => {
      const g = new THREE.BufferGeometry()
      for (const [k, [a, n, norm]] of Object.entries(parts)) g.setAttribute(k, new THREE.BufferAttribute(a as THREE.TypedArray, n, norm))
      g.setIndex(new THREE.BufferAttribute(ix, 1))
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(m.block / 2, top / 2, m.block / 2), m.block * 0.95 + top)
      const q = new THREE.Mesh(g, mat)
      q.scale.y = 1e-3
      return q
    }
    b.mesh = mesh(this.mat, { position: [pos.done(), 3, false], aFace: [face.done(), 4, true], aSeat: [seat.done(), 4, false], aSpan: [span.done(), 2, false] }, index.done())
    yield
    if (sIndex.n) {
      b.shade = mesh(this.shadeMat, { position: [sPos.done(), 3, false], aSeat: [sSeat.done(), 4, false], aEdge: [sEdge.done(), 1, true] }, sIndex.done())
      b.shade.renderOrder = 1
      this.group.add(b.shade)
    }
    b.stands = stands
    // It may have changed while they were built.
    this.reseat([[X - 100, Z - 100, X + m.block + 100, Z + m.block + 100]])
    b.state = 'ready'
    if (near) this.version++
    this.busy = false
    this.group.add(b.mesh)
  }

  /** Outward direction of a wall, and whether a ridge point lies on it, which makes it a gable. */
  private side(rings: P2[][], e: number, t: P3): [P2, boolean] {
    let r = rings[0]
    for (const q of rings) {
      r = q
      if (e < q.length) break
      e -= q.length
    }
    const p = r[e]
    const q = r[(e + 1) % r.length]
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    const n: P2 = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]
    return [n, Math.abs((t[0] - p[0]) * n[0] + (t[1] - p[1]) * n[1]) < 0.35]
  }
}
