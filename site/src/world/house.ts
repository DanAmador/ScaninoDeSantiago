import * as THREE from 'three'
import type { PlaceNode } from '../journey'
import { LIFT, THICK, houses, hull, overOf } from './inside'
import { type Room, along, beyond, moved } from './room'
import type { Rooms } from './rooms'
import { spun, unspun } from './shift'
import type { Towns } from './towns'
import { smooth } from './way'

// The house around a room that one looks into from above: plaster and clay like the towns, with walls that sink and a roof that rises and goes in dots. How far
// is said by inside.ts, from where the eye is alone. Whose house it was is not known, so it is a small one of its own, and the house of the map that
// stands on the same spot makes way for it.

/** Metres that the roof reaches past the walls, how thick its edge is, and how steep it is. */
const [EAVES, EDGE, STEEP] = [0.4, 0.2, 0.44]
/** Metres that the walls go down into a slope. */
const FOOT = 3
/** Metres from the eye between which it grows out of the land. */
export const SEEN = [2600, 1900]
/** How thick the walls between the rooms of a building with several are drawn (hall.ts). */
export const CASE = 0.22
/** Kinds of surfaces as in towns.ts. */
const [WALL, ROOF, TRIM] = [0, 1, 3]

type P2 = [number, number]
type P3 = [number, number, number]

/** The largest rectangles that fit into an outline whose sides lie straight: each of them gets a gable roof, and where two meet the higher one is seen. */
export function boxes(outline: readonly P2[]): [number, number, number, number][] {
  const [xs, zs] = [0, 1].map((k) => [...new Set(outline.map((p) => Math.round(p[k] * 1e3) / 1e3))].sort((a, b) => a - b))
  const all: [number, number, number, number][] = []
  const mids = (v: number[], a: number, b: number) => v.slice(a, b).map((q, i) => (q + v[a + i + 1]) / 2)
  for (let a = 0; a < xs.length; a++) for (let b = a + 1; b < xs.length; b++) for (let c = 0; c < zs.length; c++) for (let d = c + 1; d < zs.length; d++)
    if (mids(xs, a, b).every((x) => mids(zs, c, d).every((z) => beyond(outline, x, z) < 0))) all.push([xs[a], zs[c], xs[b], zs[d]])
  return all.filter((p) => !all.some((q) => q !== p && q[0] <= p[0] && q[1] <= p[1] && q[2] >= p[2] && q[3] >= p[3]))
}

/** Walls and roof as one mesh. within: it stands in a larger house, so it has no roof of its own and its walls end at the floor. Heights count from the floor; those of the walls come from uTall, and the roof lies on `eaves`. */
export function shape(r: Room, thick = THICK, within = false) {
  const { walls: inner, sides, high } = hull(r)
  const outer = moved(inner, thick)
  const eaves = high - r.floor + 0.08
  const foot = within ? -0.2 : -FOOT
  const [pos, face, span, side, index, tops]: number[][] = [[], [], [], [], [], []]
  const put = ([x, y, z]: P3, n: P3, part: number, of: number, u = 0, l = 0) => { pos.push(x, y, z); face.push(...n, part); span.push(u, l); side.push(of); return side.length - 1 }
  const quad = (q: P3[], n: P3, part: number, of: number[], l = 0) => {
    const [a, b, c, d] = q.map((p, i) => put(p, n, part, of[i], i === 1 || i === 2 ? l : 0, l))
    index.push(a, b, c, a, c, d)
  }
  outer.forEach(([x, z], i) => {
    const j = (i + 1) % outer.length
    const [[a, b], [p, q], [s, t]] = [outer[j], inner[i], inner[j]]
    const n: P3 = [sides[i].out[0], 0, sides[i].out[1]]
    quad([[x, foot, z], [a, foot, b], [a, eaves, b], [x, eaves, z]], n, WALL, [-1, -1, i, i], Math.hypot(a - x, b - z))
    // What is cut open, and the step to the next wall where that one is higher or lower.
    quad([[x, eaves, z], [a, eaves, b], [s, eaves, t], [p, eaves, q]], [0, 1, 0], TRIM, [i, i, i, i])
    tops.push(...index.slice(-6))
    const m = [sides[i], sides[j]].map((v) => v.out)
    const l = Math.hypot(a - s, b - t) || 1
    quad([[s, eaves, t], [a, eaves, b], [a, eaves, b], [s, eaves, t]], [(b - t) / l, 0, -(a - s) / l].map((v) => v * (m[0][0] * (b - t) - m[0][1] * (a - s) > 0 ? 1 : -1)) as P3, TRIM, [i, i, j, j])
    tops.push(...index.slice(-6))
  })
  for (const [x0, z0, x1, z1] of within ? [] : boxes(outer)) {
    // The ridge runs along the longer side. (u, v): along it and across.
    const long = x1 - x0 >= z1 - z0
    const at = (u: number, y: number, v: number): P3 => (long ? [u, y, v] : [v, y, u])
    const [a, b, c, d] = long ? [x0, x1, z0, z1] : [z0, z1, x0, x1]
    const mid = (c + d) / 2
    const [rise, drop] = [((d - c) / 2) * STEEP, EAVES * STEEP]
    for (const [end, s] of [[a, -1], [b, 1]]) {
      const n = at(s, 0, 0)
      const k = [at(end, 0, c), at(end, 0, d), at(end, rise, mid)].map((p) => put(p, n, WALL, -3))
      index.push(...k)
    }
    for (const [edge, s] of [[c, -1], [d, 1]]) {
      const l = Math.hypot(1, STEEP)
      const n = at(0, 1 / l, (s * STEEP) / l)
      const [low, top] = [-drop, rise]
      const line: P3[] = [at(a - EAVES, low, edge + s * EAVES), at(b + EAVES, low, edge + s * EAVES), at(b + EAVES, top, mid), at(a - EAVES, top, mid)]
      const k = line.map((p, i) => put(p, n, ROOF, -3, i < 2 ? 0 : rise + drop))
      index.push(k[0], k[1], k[2], k[0], k[2], k[3])
      const under = (p: P3): P3 => [p[0], p[1] - EDGE, p[2]]
      quad([under(line[0]), under(line[1]), line[1], line[0]], at(0, 0, s), TRIM, [-3, -3, -3, -3])
      for (const [p, q, e] of [[line[1], line[2], 1], [line[3], line[0], -1]] as [P3, P3, number][]) quad([under(p), under(q), q, p], at(e, 0, 0), TRIM, [-3, -3, -3, -3])
    }
  }
  const g = new THREE.BufferGeometry()
  for (const [k, a, n] of [['position', pos, 3], ['aFace', face, 4], ['aSpan', span, 2], ['aSide', side, 1]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n))
  g.setIndex(index)
  // The tops and ends of the walls once more, to take the land away over them: beside a low wall it may lie higher than that.
  const cap = new THREE.BufferGeometry()
  for (const k of ['position', 'aFace', 'aSpan', 'aSide']) cap.setAttribute(k, g.getAttribute(k))
  cap.setIndex(tops)
  return { g, cap, eaves, outer }
}

const vert = (common: string, walls: number) => /* glsl */ `
${common}
#ifdef SLOPE
attribute float aLand; // metres above the floor that a low wall has at least, because the land lies as high beside it
#endif
attribute vec4 aFace; // direction, and what it is
attribute vec2 aSpan; // walls: metres along and whole length; roofs: metres above the eaves
attribute float aSide; // the wall whose upper edge this is, -1 at its foot, -3 on the roof
uniform float uTall[${walls}], uEaves, uUp, uR;
varying vec3 vWorld, vFace, vCut, vAt;
varying vec4 vAway;
varying vec2 vSpan;
varying float vUp, vTop, vR, vRoof;
flat varying int vWhat;
void main() {
  vec3 p = position;
  vRoof = step(aSide, -2.0);
  if (vRoof > 0.5) p.y += uEaves + uUp * ${LIFT.toFixed(1)};
  else if (aSide > -0.5) p.y = min(uTall[int(aSide + 0.5)], uEaves);
#ifdef SLOPE
  if (aSide > -0.5) p.y = min(max(p.y, aLand), uEaves);
#endif
  vAt = position;
  vUp = p.y;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vFace = normalize(mat3(modelMatrix) * aFace.xyz);
  vWhat = int(aFace.w + 0.5);
  vSpan = aSpan;
  vTop = uEaves;
  vR = uR;
  vCut = vec3(0.0);
  vAway = vec4(0.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}`
/** The roof goes in dots that get smaller. */
const dots = /* glsl */ `
varying vec3 vAt;
varying float vRoof;
uniform float uUp;
void dissolve() {
  if (vRoof > 0.5 && dotted(vAt, uUp)) discard;
}`

/** Floor and lawn of a building with several rooms: large slabs, hardly seen, and grass in its court. */
const floors = /* glsl */ `
  if (part == 4) {
    vec2 slab = vAt.xz / 1.6;
    vec2 off_ = abs(fract(slab) - 0.5), wide_ = max(fwidth(slab), vec2(1e-4));
    float joint = max(smoothstep(0.485 - wide_.x, 0.495, off_.x) / (1.0 + 20.0 * wide_.x), smoothstep(0.485 - wide_.y, 0.495, off_.y) / (1.0 + 20.0 * wide_.y));
    paint = vec3(0.540, 0.485, 0.410) * (0.985 + 0.03 * hash12(floor(slab) + 7.0)) * (1.0 - 0.09 * joint);
  } else if (part == 5) {
    vec2 q = vAt.xz * 0.16 + 0.35 * sin(vAt.zx * 0.41);
    paint = mix(vec3(0.355, 0.400, 0.215), vec3(0.385, 0.420, 0.232), 0.5 + 0.25 * sin(q.x * 6.3) + 0.25 * sin(q.y * 6.3 + q.x * 2.0));
  }
  float open = 1.0, lit = 0.0;`
/** Both materials of something that looks like the houses of the towns and has walls of many heights: as it is seen, and as the sun sees it. */
export function built(towns: Towns, walls: number, { eaves, slope = walls > 8 }: { eaves: number; slope?: boolean }) {
  const { vertex, fragment, depth, uniforms } = towns.plaster()
  // Always plaster, never one of the darker walls: it is the one that one comes to.
  const u = { uTall: { value: Array.from({ length: walls }, () => eaves) }, uEaves: { value: eaves }, uUp: { value: 0 }, uR: { value: 0.137 } }
  const make = (f: string) => new THREE.ShaderMaterial({
    vertexShader: vert(vertex, walls), fragmentShader: f.replace(/void main\(\) \{/, `${dots}\nvoid main() {\n  dissolve();`).replace('  float open = 1.0, lit = 0.0;', floors),
    uniforms: { ...uniforms, ...u }, defines: slope ? { SLOPE: 1 } : {}, side: THREE.DoubleSide, transparent: true, depthWrite: true,
  })
  return { u, mats: [make(fragment), make(depth)], vertex: vert(vertex, walls), uniforms: { ...uniforms, ...u } }
}

interface Built { p: PlaceNode; room: Room; group: THREE.Group; mesh: THREE.Mesh; cap: THREE.Mesh; mats: THREE.ShaderMaterial[]; u: Record<'uTall' | 'uEaves' | 'uUp' | 'uR', THREE.IUniform> }

export class Houses {
  group = new THREE.Group()
  private all = new Map<string, Built>()

  constructor(private places: PlaceNode[], private towns: Towns) {
    this.raise()
  }
  /** One for every room that one looks into from above. Called again where that can change. */
  raise() {
    for (const p of this.places) {
      const room = overOf(p)
      const had = this.all.get(p.id)
      if (had && had.room === room) continue
      if (had) this.drop(p.id, had)
      if (!room) continue
      const { g, cap: tops, eaves } = shape(room)
      const { u, mats, vertex, uniforms } = built(this.towns, 8, { eaves })
      const mesh = new THREE.Mesh(g, mats[0])
      mesh.frustumCulled = false
      // After the land has been taken out of the room, and before the points of the scan (rooms.ts).
      mesh.renderOrder = 3.6
      const cap = new THREE.Mesh(tops, new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: 'void main() { gl_FragDepth = 1.0; gl_FragColor = vec4(0.0); }', uniforms, side: THREE.DoubleSide, transparent: true, colorWrite: false, depthFunc: THREE.AlwaysDepth }))
      cap.frustumCulled = false
      cap.renderOrder = 3.4
      const group = new THREE.Group().add(mesh, cap)
      group.visible = false
      this.group.add(group)
      this.all.set(p.id, { p, room, group, mesh, cap, mats, u })
      this.towns.casters.set(p.id, { mesh, mats, not: cap, state: '' })
    }
  }
  private drop(id: string, b: Built) {
    this.all.delete(id)
    this.towns.casters.delete(id)
    this.towns.open(id)
    this.group.remove(b.group)
    for (const m of [b.mesh, b.cap]) m.geometry.dispose()
    ;(b.cap.material as THREE.Material).dispose()
    for (const m of b.mats) m.dispose()
  }
  /** After the scans have been placed. base: height of the place. off: from how far one looks into it from above. */
  update(rooms: Rooms, v: { ox: number; oz: number; eye: THREE.Vector3; base: (p: PlaceNode) => number; exag: number; off: (p: PlaceNode) => number }) {
    for (const [id, { p, room, group, cap, u }] of this.all) {
      const { turn = 0, size = 1 } = p.scene?.shift ?? {}
      const at = new THREE.Vector3(p.x - v.ox, v.base(p) * v.exag, p.z - v.oz)
      const up = smooth(SEEN[0], SEEN[1], at.distanceTo(v.eye))
      group.visible = up > 0 && houses.on
      if (!group.visible) { this.towns.open(id); continue }
      const s = rooms.state(p, at, v.eye, v.off(p))
      group.position.copy(at)
      group.position.y += room.floor * size
      group.rotation.y = turn - room.turn
      group.scale.set(size, size * Math.max(1e-3, up), size)
      s.walls.forEach((h, i) => (u.uTall.value[i] = s.roof > 0 || h < u.uEaves.value - 0.09 ? h : u.uEaves.value))
      u.uUp.value = s.roof
      cap.visible = s.roof > 0
      this.towns.open(id, this.spots(p, room), up)
      this.towns.casters.get(id)!.state = `${up.toFixed(2)} ${s.roof.toFixed(2)} ${s.walls.map((h) => h.toFixed(1))}`
    }
  }
  /** Where it stands, every two metres. */
  private known = new WeakMap<Room, [number, number, number][]>()
  private spots(p: PlaceNode, r: Room) {
    let out = this.known.get(r)
    if (out) return out
    this.known.set(r, (out = []))
    const ring = moved(hull(r).walls, THICK)
    const { turn, size } = p.scene?.shift ?? {}
    const [c, s] = [Math.cos(r.turn), Math.sin(r.turn)]
    const [a, b, d, e] = [Math.min(...ring.map((q) => q[0])), Math.max(...ring.map((q) => q[0])), Math.min(...ring.map((q) => q[1])), Math.max(...ring.map((q) => q[1]))]
    for (let i = 0; i <= Math.ceil((b - a) / 2); i++) for (let j = 0; j <= Math.ceil((e - d) / 2); j++) {
      const [x, z] = [Math.min(b, a + 2 * i), Math.min(e, d + 2 * j)]
      if (beyond(ring, x, z) > 0.01) continue
      const [u, , w] = spun([x * c - z * s, 0, z * c + x * s], turn, size)
      out.push([p.x + u, p.z + w, 0])
    }
    return out
  }
  /** Is this in one of them, or within `r` of it? Nothing grows there. */
  covers = (x: number, z: number, r = 0.8) => [...this.all.values()].some(({ p, room }) => {
    if (Math.abs(x - p.x) + Math.abs(z - p.z) > 80) return false
    const [a, , b] = along(room, unspun([x - p.x, 0, z - p.z], p.scene?.shift))
    return beyond(hull(room).walls, a, b) < THICK + r
  })
  dispose() {
    for (const [id, b] of [...this.all]) this.drop(id, b)
  }
}
