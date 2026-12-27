import * as THREE from 'three'
import type { PlaceNode, Route } from '../journey'
import type { Box, Terrain } from './terrain'
import { REDUCED_MOTION } from '../config'
import { GLSL, U } from './shared'
import { STEP, calm, smooth } from './way'

/** Alpha 0 adds light, alpha 1 covers; the shaders slide between the two with daylight. */
const PREMULTIPLIED = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const

/** Half the width in metres of the band that carries the trodden path. */
const HALF = 2.6
const WIDE = HALF.toFixed(1)
/** How finely the path is cut by the distance to the nearest scan, where the camera comes down: up to so many metres away there are so many
 *  metres between two rows of corners, and so many corners in a row. The land there is made of pieces of 0.25 to 16 m. */
const FINE = [[40, 0.4, 13], [75, 0.8, 9], [260, 4, 5]]
const vert = /* glsl */ `
${GLSL}
// aFit: how much of its width it has on the map; on a steep bank less, see drape().
attribute float aH, aS, aSide, aFit;
attribute vec2 aPrev, aNext;
uniform float uPx;
varying float vU, vS, vFog, vNear, vReal, vDeep, vFit;
varying vec2 vXZ;
vec4 view(vec2 xz, float h) {
  vec4 w = modelMatrix * vec4(xz.x, 0.0, xz.y, 1.0);
  // Close by it lies on the very shape of the land, see drape().
  w.y = h * uExag + mix(0.03, 2.0, smoothstep(60.0, 900.0, uDist)) + uDist * 0.0015 * smoothstep(15.0, 80.0, uDist);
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
  // Pull towards the eye without moving on screen, so the ribbon does not sink into nearby slopes, nor into the bumps
  // between two of its corners.
  float pull = min(0.985, 1.0 - min(0.08, 0.35 / max(depth, 1.0)));
  v.xyz *= pull;
  cv = projectionMatrix * v;
  // On the way the path that lies ahead is the broad one. Over the whole route it is the part that was walked.
  float px = uPx * clamp(uDist / max(depth, 1.0), 0.45, 1.7) * mix(1.0, mix(1.15, 0.6, smoothstep(-0.02, 0.02, (uProgress - aS) / uDist)), 1.0 - smoothstep(9000.0, 20000.0, uDist));
  // Near by it has the width of a real path and lies flat on the land.
  vReal = smoothstep(4.0, 14.0, projectionMatrix[1][1] * uView.y / max(depth, 1.0)) * (1.0 - smoothstep(300.0, 900.0, uDist));
  vDeep = depth;
  vec2 way = normalize(aNext - aPrev + 1e-5);
  vec4 bank = view(position.xz + vec2(-way.y, way.x) * aSide * aFit * ${WIDE}, aH);
  bank.xyz *= pull;
  vec4 cb_ = projectionMatrix * bank;
  // Both must go to the same side of the line, or half way from one to the other they would cancel out and leave a hair.
  vec2 off = vec2(-dir.y, dir.x) * aSide;
  if (cb_.w > 0.0 && dot(cb_.xy / cb_.w * uView - cv.xy / cv.w * uView, off) < 0.0) off = -off;
  cv = mix(cv + vec4(off * px / uView * cv.w, 0.0, 0.0), cb_, vReal);
  vXZ = (modelMatrix * vec4(position.x, 0.0, position.z, 1.0)).xz;
  vU = aSide;
  vFit = aFit;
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
varying float vU, vS, vFog, vNear, vReal, vDeep, vFit;
varying vec2 vXZ;
// Underfoot it is earth, trodden pale in the middle and ragged at the edges, with a light that runs ahead of the walker.
vec4 trodden() {
  vec2 g = vec2(vS, vU * ${WIDE});
  float n = grain(g * 2.6) * 0.5 + grain(g * 0.8 + 7.0) * 0.5;
  float u = vU + 0.07 * sin(vS * 0.21) + 0.045 * sin(vS * 0.53 + 1.0);
  float body = 1.0 - smoothstep(0.34, 0.72, abs(u) + (n - 0.5) * 0.42);
  float level = smoothstep(0.3, 0.9, vFit); // a bank that faces the eye would glow
  float worn = exp(-pow(u / 0.26, 2.0)) * (0.7 + 0.5 * n) * mix(0.35, 1.0, level);
  float day = max(uSun.y, 0.0) * smoothstep(-0.02, 0.05, uSun.y);
  vec3 earth = mix(vec3(0.375, 0.325, 0.250), vec3(0.560, 0.500, 0.405), worn) * uLook[2] * (0.86 + 0.28 * n) * (skyFill() + day * sunLight());
  float to = vS - uProgress;
  float bead = exp(-pow((fract(vS / 9.0 - uTime * ${REDUCED_MOTION ? '0.0' : '0.16'}) - 0.5) * 9.0 / 1.3, 2.0) - vU * vU * 11.0);
  float lead = smoothstep(1.5, 10.0, to) * exp(-max(to, 0.0) / 70.0);
  vec3 light = vec3(1.0, 0.66, 0.30) * lead * (exp(-vU * vU * 7.0) * mix(0.42, 0.09, uDay) + bead * mix(0.75, 0.24, uDay)) * level;
  float seen = 1.0 - haze(vDeep, 0.0);
  float vis = 1.0 - uRoom;
  return vec4((mix(uAir[1], earth, seen) * body * 0.92 + light * mix(0.35, 1.0, seen)) * vis, body * 0.92 * vis);
}
void main() {
  float core = exp(-vU * vU * 42.0), glow = exp(-vU * vU * 4.5) - 0.011;
  float walked = 1.0 - smoothstep(-60.0, 60.0, vS - uProgress);
  float head = exp(-abs(vS - uProgress) / (uDist * 0.06));
  // From high above it shows how far one has come. On the way it leads: what is ahead glows, brightest where one goes next, and lights
  // run along it; what lies behind is only a trace.
  float way = 1.0 - smoothstep(9000.0, 20000.0, uDist);
  float to = (vS - uProgress) / uDist;
  float next = way * (1.0 - walked) * exp(-max(to, 0.0) / 1.6);
  float run = next * exp(-pow((fract(vS / 420.0 - uTime * ${REDUCED_MOTION ? '0.0' : '0.22'}) - 0.5) * 5.5, 2.0)) * smoothstep(0.0, 0.12, to);
  float lit = mix(walked, 0.12 + 0.88 * max(next, 0.35 * (1.0 - walked)), way);
  vec3 warm = vec3(1.0, 0.62, 0.28);
  vec3 c = mix(vec3(0.90, 0.56, 0.40) * mix(0.60, 0.38, way), warm, lit) * (core * 0.72 + glow * 0.24);
  c += vec3(1.0, 0.85, 0.62) * core * (0.12 * lit + 0.5 * head + 0.55 * run) + warm * glow * (head * 0.3 + run * 0.35);
  // The faint pass is stronger where one goes next: there it is mostly trees and houses that stand before the path.
  float show = (1.0 - vFog * 0.75) * (uGhost < 0.5 ? mix(uGhost, 0.42, next) : uGhost) * vNear * (1.0 - uRoom);
  // The line runs on under a scan, whose own ground then carries it. The faint pass that shows through hills would show
  // through the scan as well.
  if (uGhost < 0.5) for (int k = 0; k < SLOTS; k++) show *= 1.0 - (uPlace[k].w > 1.5 ? uPlace[k].w - 2.0 : uPlace[k].w) * (1.0 - smoothstep(0.7, 1.3, length(vXZ - uPlace[k].xy) / uPlace[k].z));
  // Light adds itself to a dark land. By day it becomes a painted line with a soft bright edge.
  float line = exp(-vU * vU * 26.0), edge = exp(-vU * vU * 7.0) - 0.001;
  vec3 paint = mix(vec3(0.97, 0.86, 0.70), mix(vec3(0.90, 0.47, 0.22), vec3(0.83, 0.27, 0.09), mix(walked, next, way)), line);
  paint = mix(paint, vec3(0.62, 0.42, 0.32), way * walked);
  paint = mix(paint, vec3(1.0, 0.93, 0.78), max(head * 0.8, run * 0.9) * line);
  float cover = max(line, edge * mix(0.62, 0.62 + 0.25 * next - 0.42 * walked, way)) * uDay;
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

/** The same line with more corners near these points. nx, nz: across it, turning evenly from one bend to the next. */
function dense(line: { x: number[]; z: number[]; s: number[] }, near: { x: number; z: number }[]) {
  const { x, z, s } = line
  const last = x.length - 1
  const side = x.map((_, i) => {
    const [a, b] = [Math.max(0, i - 1), Math.min(last, i + 1)]
    const [dx, dz] = [x[b] - x[a], z[b] - z[a]]
    const l = Math.hypot(dx, dz) || 1
    return [-dz / l, dx / l]
  })
  const out = { x: [] as number[], z: [] as number[], s: [] as number[], nx: [] as number[], nz: [] as number[], row: [] as number[] }
  for (let i = 0; i <= last; i++) {
    const j = Math.min(last, i + 1)
    const long = Math.hypot(x[j] - x[i], z[j] - z[i])
    let gap = Infinity
    // Further off than this it stays as it is, and nearly all of it is.
    const reach = long + FINE[FINE.length - 1][0]
    for (const p of near) {
      if (Math.abs(p.x - x[i]) > reach || Math.abs(p.z - z[i]) > reach) continue
      const t = Math.min(1, Math.max(0, ((p.x - x[i]) * (x[j] - x[i]) + (p.z - z[i]) * (z[j] - z[i])) / (long * long || 1)))
      gap = Math.min(gap, Math.hypot(x[i] + (x[j] - x[i]) * t - p.x, z[i] + (z[j] - z[i]) * t - p.z))
    }
    const [, step, row] = FINE.find(([d]) => gap < d) ?? [0, 0, 2]
    const n = i === last || !step ? 1 : Math.max(1, Math.ceil(long / step))
    for (let k = 0; k < n; k++) {
      const f = k / n
      const mix = (a: number, b: number) => a + (b - a) * f
      const [nx, nz] = [mix(side[i][0], side[j][0]), mix(side[i][1], side[j][1])]
      const l = Math.hypot(nx, nz) || 1
      out.x.push(mix(x[i], x[j]))
      out.z.push(mix(z[i], z[j]))
      out.s.push(mix(s[i], s[j]))
      out.nx.push(nx / l)
      out.nz.push(nz / l)
      out.row.push(row)
    }
  }
  return out
}

/** So many rows of corners are looked at together. */
const CHUNK = 64
const boxed = (x: number[], z: number[]) => Array.from({ length: Math.ceil(x.length / CHUNK) }, (_, k): Box => {
  const [a, b] = [x, z].map((v) => v.slice(k * CHUNK, (k + 1) * CHUNK))
  return [Math.min(...a), Math.min(...b), Math.max(...a), Math.max(...b)]
})

/** The walked line as a soft ribbon of light, one mesh per stage. */
export class PathRibbon {
  group = new THREE.Group()
  private parts: { x: number[]; z: number[]; nx?: number[]; nz?: number[]; at: number[]; boxes: Box[]; stage: number; geo: THREE.BufferGeometry }[] = []
  /** The simplest line of each stage, enough to measure distance to it. */
  private byStage: THREE.BufferGeometry[] = []
  readonly px = { value: 9 }

  /** near: where the camera comes down to the path. */
  constructor(route: Route, private terrain: Terrain, near: { x: number; z: number }[] = []) {
    const mats = [1, 0.2].map(
      (ghost, i) =>
        new THREE.ShaderMaterial({
          vertexShader: vert,
          fragmentShader: frag,
          uniforms: { ...U, uPx: this.px, uGhost: { value: ghost } },
          transparent: true,
          depthWrite: false,
          depthTest: i === 0, // the second, faint pass shows the path through hills
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -8,
          ...PREMULTIPLIED,
          side: THREE.DoubleSide,
        }),
    )
    // Three versions of the line. Drawn from afar, the full one folds over itself into a scribble.
    for (let level = 0; level < 3; level++) for (let k = 0; k < route.first.length; k++) {
      const from = route.first[k]
      const to = k + 1 < route.first.length ? route.first[k + 1] + 1 : route.x.length
      const simple = thin(route, from, to, [STEP, 90, 900][level])
      const line = level ? { ...simple, nx: undefined, nz: undefined, row: undefined } : dense(simple, near)
      const n = line.x.length
      // First corner of every row, and how many there are in all.
      const at = [0]
      for (let i = 0; i < n; i++) at.push(at[i] + (line.row?.[i] ?? 2))
      const all = at[n]
      const cx = line.x[0]
      const cz = line.z[0]
      const pos = new Float32Array(all * 3)
      const prev = new Float32Array(all * 2)
      const next = new Float32Array(all * 2)
      const side = new Float32Array(all)
      const s = new Float32Array(all)
      const idx: number[] = []
      for (let i = 0; i < n; i++) {
        const R = at[i + 1] - at[i]
        const a = Math.max(0, i - 1)
        const b = Math.min(n - 1, i + 1)
        // Close corners say the direction across it; two points of the line itself would make a kink in every bend.
        const [ax, az, bx, bz] = line.nx ? [line.x[i] - line.nz![i], line.z[i] + line.nx[i], line.x[i] + line.nz![i], line.z[i] - line.nx[i]] : [line.x[a], line.z[a], line.x[b], line.z[b]]
        for (let e = 0; e < R; e++) {
          const q = at[i] + e
          pos[q * 3] = line.x[i] - cx
          pos[q * 3 + 2] = line.z[i] - cz
          prev[q * 2] = ax - cx
          prev[q * 2 + 1] = az - cz
          next[q * 2] = bx - cx
          next[q * 2 + 1] = bz - cz
          side[q] = (e / (R - 1)) * 2 - 1
          s[q] = line.s[i]
        }
        if (i === n - 1) break
        // To the next row, which may have more corners or fewer.
        const S = at[i + 2] - at[i + 1]
        for (let a = 0, b = 0; a < R - 1 || b < S - 1; ) {
          const [p, q] = [at[i] + a, at[i + 1] + b]
          if (b === S - 1 || (a < R - 1 && (a + 1) / (R - 1) <= (b + 1) / (S - 1))) idx.push(p, p + 1, q), a++
          else idx.push(p, q + 1, q), b++
        }
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geo.setAttribute('aPrev', new THREE.BufferAttribute(prev, 2))
      geo.setAttribute('aNext', new THREE.BufferAttribute(next, 2))
      geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1))
      geo.setAttribute('aS', new THREE.BufferAttribute(s, 1))
      geo.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(all), 1))
      geo.setAttribute('aFit', new THREE.BufferAttribute(new Float32Array(all).fill(1), 1))
      geo.setIndex(idx)
      for (const m of mats) {
        const mesh = new THREE.Mesh(geo, m)
        mesh.frustumCulled = false
        mesh.renderOrder = m === mats[1] ? 5 : 2
        mesh.userData = { cx, cz, level, stage: k }
        this.group.add(mesh)
      }
      this.parts.push({ x: line.x, z: line.z, nx: line.nx, nz: line.nz, at, boxes: boxed(line.x, line.z), stage: k, geo })
      if (level === 2) this.byStage.push(geo)
    }
  }

  /** Lays the line on the land, right across its width, only where that has changed if this is known. */
  drape(where?: Box[]) {
    for (const p of this.parts) {
      const a = p.geo.getAttribute('aH') as THREE.BufferAttribute
      const h = a.array as Float32Array
      const f = p.geo.getAttribute('aFit') as THREE.BufferAttribute
      let [first, last] = [Infinity, -1]
      for (let i = 0; i < p.x.length; i++) {
        // Most of the line is far away from any one change.
        if (where && i % CHUNK === 0) {
          const c = p.boxes[i / CHUNK]
          if (!where.some((b) => c[2] >= b[0] - HALF && c[0] <= b[2] + HALF && c[3] >= b[1] - HALF && c[1] <= b[3] + HALF)) { i += CHUNK - 1; continue }
        }
        const [x, z] = [p.x[i], p.z[i]]
        if (where && !where.some((b) => x >= b[0] - HALF && x <= b[2] + HALF && z >= b[1] - HALF && z <= b[3] + HALF)) continue
        first = Math.min(first, i)
        last = i
        const R = p.at[i + 1] - p.at[i]
        // How steep it is across, over its whole band: a stone does not pinch it.
        const bank = p.nx ? (this.terrain.height(x + p.nx[i] * HALF, z + p.nz![i] * HALF) - this.terrain.height(x - p.nx[i] * HALF, z - p.nz![i] * HALF)) / (2 * HALF) : 0
        // It turns its whole face to the eye there: a footpath along a bank, not a road.
        const fit = Math.max(0.25, (1 - 0.55 * smooth(0.25, 0.6, Math.abs(bank))) / Math.hypot(1, bank))
        for (let e = 0; e < R; e++) {
          const off = p.nx ? ((e / (R - 1)) * 2 - 1) * HALF * fit : 0
          f.setX(p.at[i] + e, fit)
          h[p.at[i] + e] = this.terrain.height(x + (p.nx?.[i] ?? 0) * off, z + (p.nz?.[i] ?? 0) * off)
        }
      }
      if (last < 0) continue
      for (const b of [a, f]) {
        if (where) b.addUpdateRange(p.at[first], p.at[last + 1] - p.at[first])
        else b.clearUpdateRanges()
        b.needsUpdate = true
      }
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
