import { SplatMesh, dyno } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { DATA_BASE, PHONE, REDUCED_MOTION } from '../../config'
import type { PlaceNode } from '../../journey'
import { file } from '../../net'
import { quality } from '../../quality'
import { GLSL, U } from '../shared'
import { spun } from '../shift'
import { sunk } from '../shown'
import type { Footing } from '../splats'
import { type Field, fieldOf, shape } from './field'
import { W, WATER, wake } from './glsl'
import { type V3, placed, rebase } from './rebase'
import { lay } from './ripples'
import { type Water, lookOf, moved, sound } from './settings'

const vert = /* glsl */ `
varying vec3 vWorld;
varying vec2 vOwn;
void main() {
  vOwn = position.xz;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vWorld = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
const frag = /* glsl */ `
precision highp float;
${GLSL}
${WATER}
uniform sampler2D uField, uProbe;
uniform vec4 uBox, uPiece;    // west, north, width, depth of the field; middle, radius of what is shown of the scan
uniform vec4 uProbeAt;        // where the probe stood, from the middle of the place; w: 1 if there is one
uniform vec3 uBody, uTone;
uniform vec3 uTurn;           // cosine and sine by which the scan was turned since the probe looked, and how much larger it is
uniform vec4 uWaves;
uniform vec4 uRings[3];       // where, how strong, how far
uniform float uLevel, uClear, uShow, uDepth;
varying vec3 vWorld;
varying vec2 vOwn;
// What the scan shows in a direction from where the probe stood, and how far away it is there. Open sky: nothing.
vec4 seenFrom(vec3 d, float lod, out float far) {
  d.xz = vec2(d.x * uTurn.x - d.z * uTurn.y, d.x * uTurn.y + d.z * uTurn.x);
  vec2 q = 0.5 + 0.5 * d.xz / max(length(d.xz), 1e-4) * sqrt(max(1.0 - d.y, 0.0) / 1.3) * 0.985;
  float s = textureLod(uProbe, vec2(0.5 + 0.5 * q.x, q.y), 1.5).g;
  far = 0.2 * exp(s * 5.8) * uTurn.z;
  return vec4(textureLod(uProbe, vec2(0.5 * q.x, q.y), lod).rgb, 1.0 - smoothstep(0.93, 0.98, s));
}
vec4 mirror(vec3 at, vec3 r, float gone, float blur) {
  if (uProbeAt.w < 0.5) return vec4(0.0);
  vec3 p = at - uProbeAt.xyz, d = r;
  float far = 3.0, b = dot(p, r), c = dot(p, p), t = 2.0, miss = 0.0;
  // From the probe the same thing lies in another direction. A few guesses at its distance find it.
  for (int i = 0; i < ${PHONE ? 4 : 6}; i++) {
    seenFrom(d, 1.0, far);
    float next = max(sqrt(max(b * b - c + far * far, 0.0)) - b, 0.0);
    miss = abs(next - t) / (0.3 + t);
    t = mix(t, next, i == 0 ? 1.0 : 0.65);
    d = normalize(p + r * t);
  }
  // Where the guesses do not agree, or the probe did not look (low walls close to it), only the tone of what is there is shown.
  float low = smoothstep(-0.10, -0.27, d.y), vague = max(low, smoothstep(0.10, 0.45, miss));
  d.y = max(d.y, -0.24);
  vec4 m = seenFrom(normalize(d), max(clamp(sqrt(gone) * 45.0, 0.0, 5.0), max(4.5 * vague, blur)), far);
  m.rgb *= 1.0 - 0.45 * low;
  // Beside the water there are walls. A gap between their points is not the sky.
  m.a = max(m.a, 1.0 - smoothstep(0.15, 0.40, d.y));
  return m;
}
void main() {
  vec4 q = texture2D(uField, (vOwn - uBox.xy) / uBox.zw);
  vec2 px = dFdx(vWorld.xz), pz = dFdy(vWorld.xz);
  float show = uShow * q.g * (1.0 - smoothstep(0.74, 0.96, length(vOwn - uPiece.xy) / uPiece.z));
  vec3 dir = vWorld - cameraPosition;
  float dist = length(dir), high, gone;
  dir /= dist;
  vec2 slope;
  vec3 c;
  {
    if (q.a > 0.5 || abs(q.b - uLevel) > 0.045 || q.r < -0.06 || show < 0.01) discard;
    float splash = 0.0;
    // It comes to rest at its edges.
    slope = ripple(vWorld.xz, px, pz, uWaves * mix(0.35, 1.0, smoothstep(0.0, uDepth, q.r)), gone, high);
    for (int i = 0; i < 3; i++) if (uRings[i].z > 0.0) {
      vec2 v = vOwn - uRings[i].xy;
      float l = length(v) + 1e-3, k = 62.0 / uRings[i].w, beat = 0.75 + 0.25 * sin(uFlow * 2.3 + l * 3.0) * sin(uFlow * 3.7);
      float wave = sin(k * l - uFlow * 17.0) + 0.5 * sin(1.63 * k * l - uFlow * 23.0 + 1.0);
      slope += v / l * wave * (0.11 + 0.14 * exp(-l * 9.0)) * uRings[i].z * beat * exp(-l / (0.42 * uRings[i].w)) * smoothstep(0.0, 0.03, l);
      // Where it lands the water is broken and full of air.
      float air = ripNoise(v + vec2(uFlow * 0.9, 0.0), 0.31, px, pz) + ripNoise(v.yx - vec2(uFlow * 0.7, 0.0), 0.17, px, pz);
      splash = max(splash, smoothstep(0.5, 1.0, uRings[i].z) * smoothstep(0.115, 0.0, l + 0.018 * air) * (0.62 + 0.16 * air));
    }
    vec3 r = reflect(dir, normalize(vec3(-slope.x, 1.0, -slope.y)));
    r.y = max(abs(r.y), 0.01);
    // Looking steeply down one sees into the water, and of the ceiling only where it is light.
    float steep = smoothstep(0.45, 0.85, -dir.y);
    vec4 m = mirror(vec3(vOwn.x, uLevel, vOwn.y), normalize(r), gone, 5.0 * steep);
    m.rgb *= uTone;
    vec3 light = mix(seaLight() * 0.75, vec3(1.0), 0.6) * uTone;
    // Murky water glows a little where one looks straight down into it.
    vec3 body = uBody * light * (0.82 + 0.45 * max(-dir.y, 0.0));
    float deep = max(q.r, 0.0) * 1.6 + 0.02;
    body = shoal(body, vec3(0.30, 0.29, 0.22) * light, deep, uClear * 0.5);
    // Never lighter than the stone it shows, and a little darker where one looks flat over it.
    m.rgb *= mix(0.80, 1.0, steep);
    c = watery(slope, gone, dir, body, m, mix(1.7, 1.0, steep));
    c = mix(c, vec3(0.80, 0.83, 0.82) * light, clamp(splash, 0.0, 0.75));
    // Where stone and water touch there is a thin dark line.
    c *= mix(0.62, 1.0, smoothstep(-0.02, 0.05, q.r));
  }
  c = mix(c, sky(dir), haze(dist, vWorld.y));
  gl_FragColor = vec4(c + (hash12(gl_FragCoord.xy + 3.0) - 0.5) / 255.0, show);
}`

/** Colour and, beside it, distance of all that a scan shows above its water, seen once from one point (scripts/bake-water.py). */
interface Probe { at: [number, number, number] }
/** at: where the coast scans really stand, in metres of the map, so that their shores are drawn into it rightly.
 *  frames: the transform.offset these numbers were written for, see rebase.ts.
 *  zero: scans that see the sea but have no water drawn: how high the origin of their photos lies above it. */
interface File { places: Record<string, Water[]>; probes: Record<string, Probe>; at: Record<string, [number, number]>; frames?: Record<string, V3>; zero?: Record<string, number> }
const soon = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const none = new THREE.DataTexture(new Uint8Array(4), 1, 1)
none.needsUpdate = true
const NO_WATER: Water[] = []
const still: Field = { texture: none, x: 0, z: 0, w: 1, h: 1, at: () => [-1, 0, 0, 0] }
interface Bed {
  /** What was drawn: as handed over, and as text the part that decides where it is, and the rest. */
  from: Water[]
  where: string
  look: string
  /** The picture of the shores is coarse while somebody drags them. */
  rough?: number
  dressed?: boolean
  field: Field
  list: Water[]
  meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[]
  /** Handed to the modifier of the scan. */
  pool: ReturnType<typeof poolOf>
  probe: THREE.Texture
}
const row = (f: Footing, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(f.rotation.clone().invert()).multiplyScalar(f.scale)
const poolOf = (f: Footing) => ({
  field: dyno.dynoSampler2D(none as THREE.Texture),
  box: dyno.dynoVec4(new THREE.Vector4(0, 0, 1, 1)),
  east: dyno.dynoVec3(row(f, 1, 0, 0)),
  big: dyno.dynoFloat(f.scale),
  up: dyno.dynoVec3(row(f, 0, 1, 0)),
  south: dyno.dynoVec3(row(f, 0, 0, 1)),
  off: dyno.dynoVec3(f.offset.clone()),
  on: dyno.dynoFloat(0),
})

export class Waters {
  private file: File = { places: {}, probes: {}, at: {} }
  private beds = new Map<string, Bed>()
  private time = 0
  private slow = 0
  private busy = 1e9
  private places: PlaceNode[] = []
  private seas: { from: Water[]; x: number; z: number; w: Water; colour: THREE.Vector3; clear: number; waves: number }[] = []
  /** Counts up whenever the shores of the coast scans change, see terrain.ts. */
  version = 0
  /** false: the small waters in the scans stay as they were photographed. The sea is part of the map and is always there. */
  on = true
  /** A scan that is looked at just as it was trained: without its new water. For the studio only. */
  bare?: string
  private file_ = file(DATA_BASE + 'water.json').then((b) => {
    this.file = { ...this.file, ...JSON.parse(new TextDecoder().decode(b)) }
    this.gather()
  }).catch((e) => console.warn('no water', e))
  /** No scan waits longer than this for its water. */
  ready = Promise.race([this.file_, soon(2500)])

  constructor() { wake() }
  /** The coast scans tell the sea its colour. */
  know(places: PlaceNode[]) {
    this.places = places
    this.gather()
  }
  private gather() {
    const seas = this.places.flatMap((p) => {
      const from = this.list(p)
      // Moved by hand, its shore moves along.
      const { east = 0, south = 0 } = p.scene?.shift ?? {}
      const at = this.at(p)
      const [x, z] = at ? [at[0] + east, at[1] + south] : [p.x, p.z]
      return from.filter((w) => w.kind === 'sea').map((w) => ({ from, x, z, w, colour: new THREE.Vector3(...lookOf(w).colour), clear: lookOf(w).clearness, waves: lookOf(w).waves }))
    })
    if (seas.length === this.seas.length && seas.every((s, i) => s.from === this.seas[i].from && s.x === this.seas[i].x && s.z === this.seas[i].z)) return
    this.seas = seas
    this.version++
  }
  /** A square of the map's shoreline with the shores of the scans in it. */
  shape = (raw: Uint8Array, c: { x: number; z: number; size: number; n: number }) => shape(raw, c, this.seas)

  /** What was measured for a place, also what is switched off, in the numbers of the splat that is shown. */
  listAll = (id: string): Water[] => {
    const list = this.file.places[id]
    return list ? rebase(list, this.file.frames?.[id], this.places.find((p) => p.id === id)?.transform?.offset) : NO_WATER
  }
  /** What is drawn, where the scan stands now. */
  list = (p: PlaceNode) => moved(sound(p.scene?.water ?? this.listAll(p.id)), p.scene?.shift)
  /** Where the 0 of a coast scan truly lies on the map. */
  private at(p: PlaceNode) {
    const at = this.file.at[p.id]
    return at && placed(at, this.file.frames?.[p.id], p.transform?.offset)
  }
  /** A coast scan stands so that its sea meets that of the map: metres its origin lies above the sea. */
  tide(p: PlaceNode) {
    const w = this.list(p).find((q) => q.kind === 'sea')
    const zero = this.file.zero?.[p.id]
    if (!w && zero !== undefined) return (zero - (p.transform?.offset?.[1] ?? 0)) * (p.scene?.shift?.size ?? 1)
    // Raised by hand it stands higher, and the sea stays where it is.
    return w && -w.level - (p.scene?.shift?.up ?? 0)
  }
  /** Lowers the ground a scan lends to the land wherever there is water, or old foam would stand out of the new sea. */
  sink(p: PlaceNode, data: Uint8Array, patch: { n: number; cell: number }) {
    return this.list(p).length ? sunk(data, patch, this.bed(p).field.at) : data
  }

  private bed(p: PlaceNode, foot?: Footing) {
    const list = this.list(p)
    const old = this.beds.get(p.id)
    const due = !!old?.rough && performance.now() - old.rough > 250
    if (old?.from === list && !(foot && !old.pool) && !due) return old
    const where = JSON.stringify(list.map((w) => [w.kind, w.level, w.outline, w.holes, w.open, w.spouts]))
    const look = JSON.stringify(list.map((w) => [w.colour, w.clearness, w.waves, w.flow]))
    const same = old?.where === where
    const moving = !!old && !same
    let field = still
    try {
      field = same && !due ? old.field : fieldOf(list, moving ? 64 : 256)
    } catch (e) {
      console.warn('water of', p.id, e)
    }
    const bed: Bed = { from: list, where, look, field, list, meshes: [], pool: old?.pool as Bed['pool'], probe: old?.probe ?? none, rough: moving || (same && old?.rough && !due) ? performance.now() : undefined }
    if (old && old.field !== field && old.field.texture !== none) old.field.texture.dispose()
    old?.meshes.forEach((m) => this.scrap(m))
    this.beds.set(p.id, bed)
    return bed
  }
  private scrap(m: Bed['meshes'][0]) {
    m.removeFromParent()
    m.geometry.dispose()
    m.material.dispose()
  }

  /** What a scan shows of itself, minus its old water: soft, mirrored points below the level go, stone stays and is wet. */
  hide<T extends { apply: (i: any) => any }>(p: PlaceNode, foot: Footing, then: T): T {
    if (!this.list(p).length && !__STUDIO__) return then
    const at = this.at(p)
    const { east = 0, south = 0 } = p.scene?.shift ?? {}
    const off = at ? Math.hypot(at[0] + east - p.x, at[1] + south - p.z) : 0
    if (off > 5) console.warn(`${p.id} stands ${off.toFixed(0)} m beside its place on the map: its shore will not meet the sea`)
    const pool = poolOf(foot)
    if (this.list(p).length) this.bed(p, foot).pool = pool
    else this.beds.set(p.id, { from: [], where: '', look: '', field: still, list: [], meshes: [], pool, probe: none })
    return dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
      const d = dyno.dyno({
        inTypes: { gsplat: dyno.Gsplat, big: 'float', field: 'sampler2D', box: 'vec4', east: 'vec3', up: 'vec3', south: 'vec3', off: 'vec3', on: 'float' },
        outTypes: { gsplat: dyno.Gsplat },
        statements: ({ inputs: i, outputs: o }) => dyno.unindentLines(`
          ${o.gsplat} = ${i.gsplat};
          if (${i.on} > 0.0) {
            vec3 wAt = vec3(dot(${i.gsplat}.center, ${i.east}), dot(${i.gsplat}.center, ${i.up}), dot(${i.gsplat}.center, ${i.south})) + ${i.off};
            vec4 wQ = texture(${i.field}, (wAt.xz - ${i.box}.xy) / ${i.box}.zw);
            float wUp = wAt.y - wQ.b;
            vec3 wC = ${i.gsplat}.rgba.rgb;
            float gone = 0.0, wet = 0.0;
            // Scraps of blue sky that float over a coast.
            float scrap = max(${i.gsplat}.scales.x, max(${i.gsplat}.scales.y, ${i.gsplat}.scales.z)) * ${i.big};
            scrap = smoothstep(0.5, 0.9, scrap) * smoothstep(0.10, 0.18, wC.b - wC.r) * smoothstep(0.40, 0.52, wC.b) * smoothstep(5.0, 9.0, wUp);
            if (wQ.a > 0.5) {
              // Rock is warm or grey and stays, also where nobody drew it. Sea and foam are blue or white.
              float cold = smoothstep(-0.03, 0.03, wC.b - wC.r), pale = smoothstep(0.60, 0.72, min(wC.r, wC.b));
              gone = smoothstep(-1.0, 1.5, wQ.r) * max(1.0 - smoothstep(0.0, 0.35, wUp), max(cold, pale) * max(1.0 - smoothstep(2.0, 3.5, wUp), smoothstep(6.0, 14.0, wQ.r)));
              gone = max(gone, scrap);
              wet = (1.0 - smoothstep(0.3, 1.5, wUp)) * smoothstep(-9.0, -1.0, wQ.r) * (1.0 - pale) * 0.8;
            } else {
              gone = smoothstep(0.0, 0.05, wQ.r) * (1.0 - smoothstep(0.015, 0.045, wUp));
              wet = (1.0 - smoothstep(0.02, 0.07, wUp)) * smoothstep(-0.10, -0.02, wQ.r);
            }
            ${o.gsplat}.rgba.a *= 1.0 - gone * ${i.on};
            ${o.gsplat}.rgba.rgb *= 1.0 - 0.38 * wet * ${i.on};
          }`),
      })
      return { gsplat: then.apply({ gsplat: d.apply({ gsplat, ...pool }).gsplat }).gsplat }
    }) as unknown as T
  }

  /** The surfaces themselves, in the group of their scan. */
  private dress(p: PlaceNode, bed: Bed, group: THREE.Group, foot: Footing, piece: { x: number; z: number; edge: number }) {
    const { field: f } = bed
    bed.dressed = true
    const { turn = 0, size = 1 } = p.scene?.shift ?? {}
    bed.pool.field.value = f.texture
    bed.pool.box.value.set(f.x, f.z, f.w, f.h)
    for (const w of bed.list) {
      // The sea is that of the map.
      if (w.kind === 'sea') continue
      const { colour, clearness, waves, flow } = lookOf(w)
      const broad = w.kind === 'river'
      const own = { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }
      const xs = w.outline.map((q) => q[0])
      const zs = w.outline.map((q) => q[1])
      const pad = 0.07
      const [x0, x1, z0, z1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad]
      const spouts = w.spouts ?? (w.kind === 'spout' ? [[(x0 + x1) / 2, (z0 + z1) / 2, 1]] : [])
      const geometry = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, w.level + (broad ? 0.06 : 0), (z0 + z1) / 2)
      const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: frag, transparent: true, polygonOffset: broad, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
        uniforms: {
          ...U, ...W, uRipAt: own, uField: { value: f.texture }, uProbe: { value: none }, uProbeAt: { value: new THREE.Vector4(0, 0, 0, 0) }, uTurn: { value: new THREE.Vector3(Math.cos(turn), Math.sin(turn), size) }, uBox: { value: new THREE.Vector4(f.x, f.z, f.w, f.h) },
          uPiece: { value: foot.metric ? new THREE.Vector4(0, 0, 1e6) : new THREE.Vector4(piece.x, piece.z, piece.edge) },
          uBody: { value: new THREE.Vector3(...colour) }, uTone: { value: new THREE.Vector3(1, 1, 1) }, uLevel: { value: w.level }, uClear: { value: clearness }, uShow: { value: 0 },
          uWaves: { value: w.kind === 'river' ? new THREE.Vector4(0, 0.012, 0.022, 0.03).multiplyScalar(waves) : new THREE.Vector4(0.003, 0.004, 0.005, 0.004).multiplyScalar(waves) },
          uDepth: { value: broad ? 2 : 0.25 },
          uRings: { value: [0, 1, 2].map((k) => new THREE.Vector4(spouts[k]?.[0] ?? 0, spouts[k]?.[1] ?? 0, REDUCED_MOTION ? 0 : (spouts[k]?.[2] ?? 0) * waves, Math.min(3, Math.max(0.5, Math.min(x1 - x0, z1 - z0))))) },
        },
      }))
      // After the land and before the points: a point in front is drawn over it, a point behind or below it is hidden.
      m.renderOrder = 3
      m.userData = { scale: broad ? 0.09 : 0.03, flow }
      bed.meshes.push(m)
      group.add(m)
    }
    const probe = this.file.probes[p.id]
    if (probe) {
      const show = (t: THREE.Texture) => bed.meshes.forEach((m) => {
        m.material.uniforms.uProbe.value = t
        m.material.uniforms.uProbeAt.value.set(...spun(probe.at, turn, size), 1)
      })
      if (bed.probe !== none) show(bed.probe)
      else new THREE.TextureLoader().load(`${DATA_BASE}water/${encodeURIComponent(p.id)}.webp`, (t) => {
        if (this.beds.get(p.id)?.pool !== bed.pool) return t.dispose()
        t.flipY = false
        t.minFilter = THREE.LinearMipmapLinearFilter
        show((this.beds.get(p.id)!.probe = t))
      }, undefined, () => console.warn('no mirror for', p.id))
    }
  }

  /** Once a frame for every scan that is here. `t`: how far it has risen. */
  update(p: PlaceNode, l: { group: THREE.Group; foot: Footing; piece: { x: number; z: number; edge: number }; mesh?: SplatMesh }, t: number, tint: THREE.Vector3) {
    const known = this.beds.get(p.id)
    if (!known?.pool) return false
    // The scan may have been turned or made larger by hand.
    const { pool } = known
    pool.big.value = l.foot.scale
    pool.east.value.copy(row(l.foot, 1, 0, 0))
    pool.up.value.copy(row(l.foot, 0, 1, 0))
    pool.south.value.copy(row(l.foot, 0, 0, 1))
    pool.off.value.copy(l.foot.offset)
    const some = this.list(p).length > 0
    const bed = some ? this.bed(p, l.foot) : known
    if (!some && bed.meshes.length) bed.meshes.splice(0).forEach((m) => this.scrap(m))
    if (some && !bed.dressed) this.dress(p, bed, l.group, l.foot, l.piece)
    // While something rises or loads, pictures are slow for other reasons.
    if (t > 0.01 && t < 0.99) this.busy = 0
    const sea = bed.list.some((w) => w.kind === 'sea')
    const part = (a: number, b: number) => ((this.on || sea) && some && this.bare !== p.id ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 0)
    // First the new water is there, then the old points go, or for a moment one would see through both.
    const show = part(0.66, 0.80)
    const hide = part(0.80, 0.92)
    const changed = bed.pool.on.value !== hide || known !== bed
    bed.pool.on.value = hide
    for (const m of bed.meshes) {
      const u = m.material.uniforms
      m.visible = show > 0
      u.uShow.value = show
      m.material.depthWrite = show > 0.98
      u.uTone.value.copy(tint)
      lay(u.uRipAt.value, p.x, p.z, this.time, m.userData.scale, 0.9, m.userData.flow, 0.45)
      // These waves count from the place, not from the drawing origin.
      for (const v of u.uRipAt.value as THREE.Vector4[]) {
        const { x, z } = l.group.position
        v.z -= v.x * x + v.y * z
        v.w -= -v.y * x + v.x * z
      }
    }
    return changed
  }
  /** Once a frame: the sea. ox, oz: the drawing origin, fx, fz: what is looked at. */
  tick(dt: number, ox: number, oz: number, fx: number, fz: number, dist: number) {
    if (!REDUCED_MOTION) this.time += dt
    W.uFlow.value = this.time
    // Slow pictures: first fewer waves, with everything else that gets lighter; if that is not enough, the scans keep their own water.
    const light = quality() === 'light'
    W.uLite.value = +light
    this.busy += dt
    if (!light && !this.on) {
      // Somebody chose the full picture.
      this.on = true
      this.slow = 0
    }
    if (light && this.on && this.busy > 4 && !REDUCED_MOTION && (this.slow = Math.max(0, this.slow + (dt > 1 / 26 ? dt : -dt))) > 5) this.on = false
    if (__STUDIO__) this.gather()
    lay(W.uRipAt.value, ox, oz, this.time, 1, -0.25)
    // The whole sea in sight takes the colour it has in the nearest scan of the coast.
    const sum = new THREE.Vector3(0.055, 0.175, 0.265).multiplyScalar(0.15)
    let total = 0.15
    let clear = 0.15 * 6
    let swell = 0.15
    for (const s of this.seas) {
      const far = (s.x - fx) ** 2 + (s.z - fz) ** 2
      const w = ((2.5e5 * 1.2) / (far + 2.5e5)) * Math.exp(-far / 9e6) * (1 - Math.min(1, Math.max(0, (dist - 8000) / 22000)))
      sum.addScaledVector(s.colour, w)
      total += w
      clear += s.clear * w
      swell += s.waves * w
    }
    const k = Math.min(1, dt * 1.5)
    W.uSea.value.lerp(sum.divideScalar(total), k)
    W.uSeaClear.value += (clear / total - W.uSeaClear.value) * k
    W.uSwell.value += (swell / total - W.uSwell.value) * k
  }
  drop(id: string) {
    const b = this.beds.get(id)
    if (!b) return
    b.meshes.forEach((m) => this.scrap(m))
    if (b.field.texture !== none) b.field.texture.dispose()
    if (b.probe !== none) b.probe.dispose()
    this.beds.delete(id)
  }
}
export const waters = new Waters()
