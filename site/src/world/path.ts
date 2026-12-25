import * as THREE from 'three'
import type { PlaceNode, Route } from '../journey'
import type { Box, Terrain } from './terrain'
import { REDUCED_MOTION } from '../config'
import { GLSL, U } from './shared'
import { STEP, calm } from './way'

/** Alpha 0 adds light, alpha 1 covers; the shaders slide between the two with daylight. */
const PREMULTIPLIED = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const

/** Half the width in metres of the band that carries the trodden path. */
const WIDE = '2.6'
const vert = /* glsl */ `
${GLSL}
attribute float aH, aS, aSide;
attribute vec2 aPrev, aNext;
uniform float uPx;
varying float vU, vS, vFog, vNear, vReal, vDeep;
varying vec2 vXZ;
vec4 view(vec2 xz, float h) {
  vec4 w = modelMatrix * vec4(xz.x, 0.0, xz.y, 1.0);
  w.y = h * uExag + mix(0.12, 2.0, smoothstep(60.0, 900.0, uDist)) + uDist * 0.0015;
  return viewMatrix * w;
}
void main() {
  vec4 v = view(position.xz, aH);
  vec4 a = view(aPrev, aH), b = view(aNext, aH);
  float depth = length(v.xyz);
  vec4 cv = projectionMatrix * v, ca = projectionMatrix * a, cb = projectionMatrix * b;
  vec2 sv = cv.xy / cv.w * uView;
  vec2 da = ca.w > 0.0 ? sv - ca.xy / ca.w * uView : vec2(0.0);
  vec2 db = cb.w > 0.0 ? cb.xy / cb.w * uView - sv : vec2(0.0);
  vec2 dir = normalize(normalize(da + 1e-6) + normalize(db + 1e-6) + 1e-6);
  // Pull towards the eye without moving on screen, so the ribbon does not sink into nearby slopes.
  v.xyz *= 0.985;
  cv = projectionMatrix * v;
  float px = uPx * clamp(uDist / max(depth, 1.0), 0.45, 1.7);
  // Near by it has the width of a real path and lies flat on the land.
  vReal = smoothstep(4.0, 14.0, projectionMatrix[1][1] * uView.y / max(depth, 1.0)) * (1.0 - smoothstep(300.0, 900.0, uDist));
  vDeep = depth;
  vec2 way = normalize(aNext - aPrev + 1e-5);
  vec4 bank = view(position.xz + vec2(-way.y, way.x) * aSide * ${WIDE}, aH);
  bank.xyz *= 0.985;
  cv = mix(cv + vec4(vec2(-dir.y, dir.x) * aSide * px / uView * cv.w, 0.0, 0.0), projectionMatrix * bank, vReal);
  vXZ = (modelMatrix * vec4(position.x, 0.0, position.z, 1.0)).xz;
  vU = aSide;
  vS = aS;
  vFog = haze(depth, 400.0);
  vNear = smoothstep(uDist * 0.05, uDist * 0.30, depth);
  gl_Position = cv;
}`
const frag = /* glsl */ `
precision highp float;
${GLSL}
uniform float uGhost;
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
varying float vU, vS, vFog, vNear, vReal, vDeep;
varying vec2 vXZ;
// Underfoot it is earth, trodden pale in the middle and ragged at the edges, with a light that runs ahead of the walker.
vec4 trodden() {
  vec2 g = vec2(vS, vU * ${WIDE});
  float n = grain(g * 2.6) * 0.5 + grain(g * 0.8 + 7.0) * 0.5;
  float u = vU + 0.07 * sin(vS * 0.21) + 0.045 * sin(vS * 0.53 + 1.0);
  float body = 1.0 - smoothstep(0.34, 0.72, abs(u) + (n - 0.5) * 0.42);
  float worn = exp(-pow(u / 0.26, 2.0)) * (0.7 + 0.5 * n);
  float day = max(uSun.y, 0.0) * smoothstep(-0.02, 0.05, uSun.y);
  vec3 earth = mix(vec3(0.375, 0.325, 0.250), vec3(0.560, 0.500, 0.405), worn) * uLook[2] * (0.86 + 0.28 * n) * (skyFill() + day * sunLight());
  float to = vS - uProgress;
  float bead = exp(-pow((fract(vS / 9.0 - uTime * ${REDUCED_MOTION ? '0.0' : '0.16'}) - 0.5) * 9.0 / 1.3, 2.0) - vU * vU * 11.0);
  float lead = smoothstep(1.5, 10.0, to) * exp(-max(to, 0.0) / 70.0);
  vec3 light = vec3(1.0, 0.66, 0.30) * lead * (exp(-vU * vU * 7.0) * mix(0.42, 0.09, uDay) + bead * mix(0.75, 0.24, uDay));
  float seen = 1.0 - haze(vDeep, 0.0);
  float vis = 1.0 - uRoom;
  return vec4((mix(uAir[1], earth, seen) * body * 0.92 + light * mix(0.35, 1.0, seen)) * vis, body * 0.92 * vis);
}
void main() {
  float core = exp(-vU * vU * 42.0), glow = exp(-vU * vU * 4.5) - 0.011;
  float walked = 1.0 - smoothstep(-60.0, 60.0, vS - uProgress);
  float head = exp(-abs(vS - uProgress) / (uDist * 0.06));
  vec3 warm = vec3(1.0, 0.62, 0.28);
  vec3 c = mix(vec3(0.90, 0.56, 0.40) * 0.60, warm, walked) * (core * 0.72 + glow * 0.24);
  c += vec3(1.0, 0.85, 0.62) * core * (0.12 * walked + 0.5 * head) + warm * glow * head * 0.3;
  float show = (1.0 - vFog * 0.75) * uGhost * vNear * (1.0 - uRoom);
  // The line runs on under a scan, whose own ground then carries it. The faint pass that shows through hills would show
  // through the scan as well.
  if (uGhost < 0.5) for (int k = 0; k < SLOTS; k++) show *= 1.0 - uPlace[k].w * (1.0 - smoothstep(0.7, 1.3, length(vXZ - uPlace[k].xy) / uPlace[k].z));
  // Light adds itself to a dark land. By day it becomes a painted line with a soft bright edge.
  float line = exp(-vU * vU * 26.0), edge = exp(-vU * vU * 7.0) - 0.001;
  vec3 paint = mix(vec3(0.97, 0.86, 0.70), mix(vec3(0.90, 0.47, 0.22), vec3(0.83, 0.27, 0.09), walked), line);
  paint = mix(paint, vec3(1.0, 0.93, 0.78), head * line * 0.8);
  float cover = max(line, edge * 0.62) * uDay;
  gl_FragColor = vec4(mix(c, paint * cover, uDay) * show, cover * show);
  // What shows through hills from far off would only be in the way on foot.
  if (vReal > 0.0) gl_FragColor = mix(gl_FragColor, uGhost < 0.5 ? vec4(0.0) : trodden(), vReal);
  if (uGhost < 0.5) gl_FragColor *= smoothstep(300.0, 900.0, uDist);
}`

/** Resamples a stretch of the line at even steps, averaging away wiggles smaller than a step. */
function thin(route: Route, from: number, to: number, step: number) {
  const a = route.s[from]
  const b = route.s[to - 1]
  const n = Math.max(2, Math.round((b - a) / step) + 1)
  const x: number[] = []
  const z: number[] = []
  const s: number[] = []
  for (let i = 0; i < n; i++) {
    const c = a + ((b - a) * i) / (n - 1)
    const [mx, mz] = calm(route, c, step, a, b)
    x.push(i ? (i === n - 1 ? route.x[to - 1] : mx) : route.x[from])
    z.push(i ? (i === n - 1 ? route.z[to - 1] : mz) : route.z[from])
    s.push(c)
  }
  return { x, z, s }
}

/** The walked line as a soft ribbon of light, one mesh per stage. */
export class PathRibbon {
  group = new THREE.Group()
  private parts: { x: number[]; z: number[]; stage: number; geo: THREE.BufferGeometry }[] = []
  /** The simplest line of each stage, enough to measure distance to it. */
  private byStage: THREE.BufferGeometry[] = []
  readonly px = { value: 9 }

  constructor(route: Route, private terrain: Terrain) {
    const mats = [1, 0.2].map(
      (ghost, i) =>
        new THREE.ShaderMaterial({
          vertexShader: vert,
          fragmentShader: frag,
          uniforms: { ...U, uPx: this.px, uGhost: { value: ghost } },
          transparent: true,
          depthWrite: false,
          depthTest: i === 0, // the second, faint pass shows the path through hills
          ...PREMULTIPLIED,
          side: THREE.DoubleSide,
        }),
    )
    // Three versions of the line. Drawn from afar, the full one folds over itself into a scribble.
    for (let level = 0; level < 3; level++) for (let k = 0; k < route.first.length; k++) {
      const from = route.first[k]
      const to = k + 1 < route.first.length ? route.first[k + 1] + 1 : route.x.length
      const line = thin(route, from, to, [STEP, 90, 900][level])
      const n = line.x.length
      const cx = line.x[0]
      const cz = line.z[0]
      const pos = new Float32Array(n * 6)
      const prev = new Float32Array(n * 4)
      const next = new Float32Array(n * 4)
      const side = new Float32Array(n * 2)
      const s = new Float32Array(n * 2)
      const idx: number[] = []
      for (let i = 0; i < n; i++)
        for (let e = 0; e < 2; e++) {
          const q = i * 2 + e
          const a = Math.max(0, i - 1)
          const b = Math.min(n - 1, i + 1)
          pos.set([line.x[i] - cx, 0, line.z[i] - cz], q * 3)
          prev.set([line.x[a] - cx, line.z[a] - cz], q * 2)
          next.set([line.x[b] - cx, line.z[b] - cz], q * 2)
          side[q] = e ? 1 : -1
          s[q] = line.s[i]
          if (e && i < n - 1) idx.push(q - 1, q, q + 1, q, q + 2, q + 1)
        }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geo.setAttribute('aPrev', new THREE.BufferAttribute(prev, 2))
      geo.setAttribute('aNext', new THREE.BufferAttribute(next, 2))
      geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1))
      geo.setAttribute('aS', new THREE.BufferAttribute(s, 1))
      geo.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(n * 2), 1))
      geo.setIndex(idx)
      for (const m of mats) {
        const mesh = new THREE.Mesh(geo, m)
        mesh.frustumCulled = false
        mesh.renderOrder = m === mats[1] ? 5 : 2
        mesh.userData = { cx, cz, level, stage: k }
        this.group.add(mesh)
      }
      this.parts.push({ x: line.x, z: line.z, stage: k, geo })
      if (level === 2) this.byStage.push(geo)
    }
  }

  /** Lays the line on the land, only where that has changed if this is known. */
  drape(where?: Box[]) {
    for (const p of this.parts) {
      const a = p.geo.getAttribute('aH') as THREE.BufferAttribute
      let any = false
      for (let i = 0; i < p.x.length; i++) {
        if (where && !where.some((b) => p.x[i] >= b[0] && p.x[i] <= b[2] && p.z[i] >= b[1] && p.z[i] <= b[3])) continue
        any = true
        const h = this.terrain.height(p.x[i], p.z[i])
        a.setX(i * 2, h)
        a.setX(i * 2 + 1, h)
      }
      if (any) a.needsUpdate = true
    }
  }

  update(ox: number, oz: number, dist: number, fx: number, fz: number) {
    // Distant stages use a simpler line than the one underfoot.
    const levels = this.parts.filter((p) => p.geo === this.byStage[p.stage]).map((p) => {
      let d = Infinity
      for (let i = 0; i < p.x.length; i++) d = Math.min(d, Math.hypot(p.x[i] - fx, p.z[i] - fz))
      const e = Math.max(dist, d * 0.7)
      return e > 25000 ? 2 : e > 1000 ? 1 : 0
    })
    for (const m of this.group.children) {
      m.visible = m.userData.level === levels[m.userData.stage]
      m.position.set(m.userData.cx - ox, 0, m.userData.cz - oz)
    }
  }
}

const markVert = /* glsl */ `
${GLSL}
attribute float aH, aKind, aFade, aTop;
varying float vKind, vFade, vTop;
uniform float uDpr;
void main() {
  vec4 w = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
  float high = smoothstep(20000.0, 90000.0, uDist);
  float lift = (aKind > 1.5 ? 0.004 : (aKind > 0.5 ? 0.030 : 0.012)) * (1.0 - high * 0.88);
  w.y = aH * uExag + uDist * lift * aTop;
  vec4 v = viewMatrix * w;
  float d = length(v.xyz);
  vKind = aKind;
  vTop = aTop;
  vFade = aFade * (1.0 - haze(d, 400.0) * 0.8) * (1.0 - uRoom) * smoothstep(uDist * 0.03, uDist * 0.2, d) * mix(1.0, 0.35, smoothstep(uDist * 2.5, uDist * 9.0, d));
  v.xyz *= 0.98;
  gl_Position = projectionMatrix * v;
  float far_ = 1.0 - 0.5 * smoothstep(30000.0, 250000.0, uDist);
  gl_PointSize = (aKind > 1.5 ? mix(46.0, 30.0, uDay) : (aKind > 0.5 ? 19.0 : 9.0)) * far_ * uDpr * clamp(uDist / d, 0.3, 1.5);
}`
const markFrag = /* glsl */ `
precision highp float;
${GLSL}
varying float vKind, vFade, vTop;
uniform float uLine;
void main() {
  vec3 warm = vec3(1.0, 0.80, 0.55), cool = vec3(0.55, 0.66, 0.86);
  if (uLine > 0.5) {
    float a = 0.42 * vFade * (0.25 + 0.75 * vTop);
    gl_FragColor = vec4(mix(warm, vec3(1.0, 0.97, 0.90), uDay) * a, a * uDay);
    return;
  }
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = vKind > 1.5 ? exp(-r * r * 9.0) * 0.9 + exp(-r * r * 90.0)
          : vKind > 0.5 ? smoothstep(0.36, 0.22, r) + exp(-r * r * 5.0) * 0.35
          : smoothstep(0.75, 0.4, r) * 0.55;
  a *= smoothstep(1.0, 0.8, r);
  vec3 tone = vKind < 0.5 ? cool : (vKind > 1.5 ? vec3(1.0, 0.78, 0.48) : warm);
  // By day: a pale dot with a warm rim.
  float dot_ = smoothstep(0.42, 0.34, r), rim = smoothstep(0.62, 0.50, r);
  float cover = (vKind < 0.5 ? smoothstep(0.75, 0.5, r) * 0.5 : rim) * uDay;
  vec3 paint = vKind < 0.5 ? vec3(0.36, 0.45, 0.58) : mix(vec3(0.83, 0.30, 0.10), vec3(1.0, 0.97, 0.90), dot_);
  gl_FragColor = vec4(mix(tone * a, paint * cover, uDay) * vFade, cover * vFade);
}`

/** Lights for places, quiet dots for unprocessed drone flights, and the walker. */
export class Markers {
  group = new THREE.Group()
  private pts: THREE.BufferGeometry
  private lines: THREE.BufferGeometry
  readonly dpr = { value: 1 }
  /** One for each place, and the last for the walker. */
  fade: Float32Array

  constructor(private places: PlaceNode[], private terrain: Terrain) {
    const n = places.length + 1
    this.fade = new Float32Array(n).fill(1)
    const make = (count: number) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
      for (const k of ['aH', 'aKind', 'aFade', 'aTop']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(count).fill(1), 1))
      return g
    }
    this.pts = make(n)
    this.lines = make(places.length * 4)
    const uniforms = (line: number) => ({ ...U, uDpr: this.dpr, uLine: { value: line } })
    const mat = (line: number) =>
      new THREE.ShaderMaterial({
        vertexShader: markVert,
        fragmentShader: markFrag,
        uniforms: uniforms(line),
        transparent: true,
        depthWrite: false,
        depthTest: line === 1,
        ...PREMULTIPLIED,
      })
    places.forEach((p, i) => {
      const kind = p.assets.length ? 1 : 0
      this.pts.getAttribute('position').setXYZ(i, p.x, 0, p.z)
      this.pts.getAttribute('aKind').setX(i, kind)
      const pos = this.lines.getAttribute('position')
      const top = this.lines.getAttribute('aTop')
      // A stem up to the light, and a thin line to the route for places beside it.
      const off = (p.routeDistance ?? 0) > 40 ? p.nearest : [p.x, p.z]
      pos.setXYZ(i * 4, p.x, 0, p.z)
      pos.setXYZ(i * 4 + 1, p.x, 0, p.z)
      pos.setXYZ(i * 4 + 2, p.x, 0, p.z)
      pos.setXYZ(i * 4 + 3, off[0], 0, off[1])
      ;[0, 1, 0.1, 0.1].forEach((t, k) => top.setX(i * 4 + k, t))
      for (let k = 0; k < 4; k++) this.lines.getAttribute('aKind').setX(i * 4 + k, kind)
    })
    this.pts.getAttribute('aKind').setX(n - 1, 2)
    const p = new THREE.Points(this.pts, mat(0))
    const l = new THREE.LineSegments(this.lines, mat(1))
    for (const o of [l, p]) {
      o.frustumCulled = false
      o.renderOrder = 3
      this.group.add(o)
    }
  }

  drape() {
    this.places.forEach((p, i) => {
      const h = this.terrain.height(p.x, p.z)
      this.pts.getAttribute('aH').setX(i, h)
      for (let k = 0; k < 3; k++) this.lines.getAttribute('aH').setX(i * 4 + k, h)
      this.lines.getAttribute('aH').setX(i * 4 + 3, this.terrain.height(p.nearest[0], p.nearest[1]))
    })
    this.pts.getAttribute('aH').needsUpdate = this.lines.getAttribute('aH').needsUpdate = true
  }

  update(ox: number, oz: number, walker: { x: number; z: number }) {
    this.group.position.set(-ox, 0, -oz)
    const n = this.places.length
    this.pts.getAttribute('position').setXYZ(n, walker.x, 0, walker.z)
    this.pts.getAttribute('aH').setX(n, this.terrain.height(walker.x, walker.z))
    this.pts.getAttribute('position').needsUpdate = this.pts.getAttribute('aH').needsUpdate = true
    const f = this.pts.getAttribute('aFade')
    const lf = this.lines.getAttribute('aFade')
    for (let i = 0; i <= n; i++) {
      f.setX(i, this.fade[i])
      if (i < n) for (let k = 0; k < 4; k++) lf.setX(i * 4 + k, this.fade[i])
    }
    f.needsUpdate = lf.needsUpdate = true
  }
}

export function makeSky() {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { ...U, uInv: { value: new THREE.Matrix4() } },
      vertexShader: /* glsl */ `
        uniform mat4 uInv; varying vec3 vDir;
        void main() { vec4 p = uInv * vec4(position.xy, 0.5, 1.0); vDir = mat3(inverse(viewMatrix)) * (p.xyz / p.w); gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        precision highp float; ${GLSL} varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = sky(d);
          vec2 g = vec2(atan(d.z, d.x) * 160.0, d.y * 170.0);
          float r = hash12(floor(g) + 11.0);
          float disc = smoothstep(0.99985, 0.99994, dot(d, uSun)) * (1.0 - uRoom);
          c = mix(c, min(uAir[7] * 0.55 + 0.35, vec3(1.0)), disc * smoothstep(-0.012, 0.0, d.y));
          float star = step(0.985, r) * smoothstep(0.28, 0.0, length(fract(g) - 0.5)) * (1.0 - uRoom);
          c += vec3(0.8, 0.85, 1.0) * star * smoothstep(0.25, 0.75, d.y) * smoothstep(-0.05, -0.20, uSun.y) * (0.35 + 0.25 * sin(uTime + r * 900.0));
          gl_FragColor = vec4(c + (hash12(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return mesh
}
