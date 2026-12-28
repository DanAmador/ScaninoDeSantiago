import * as THREE from 'three'
import type { BuildingNode, PlaceNode } from '../journey'
import { type Block, type BlockState, STRONG, blockOf, footed, laidOf, levelOf, openOf, outOf, seated } from './block'
import { CASE, SEEN, built, shape } from './house'
import { moved, roomOf } from './room'
import type { Rooms } from './rooms'
import { U } from './shared'
import type { Spots } from './splats'
import type { Terrain } from './terrain'
import type { Towns } from './towns'
import { smooth } from './way'

// A building with several rooms, drawn as one house: its real outline and its courts, plaster and clay like the towns, one level floor. Its roof rises and goes in
// dots, its walls sink, and its rooms lie open in it. How far is said by block.ts, from where the eye is alone. The rooms themselves are drawn by rooms.ts;
// here they get their outer sides. The house of the map makes way for it. How its rooms lie was made up, and the page says so.

type P2 = [number, number]
type P3 = [number, number, number]
/** Metres that the eaves reach past the walls, how thick their edge is, how far the walls go down into the slope, and how long a piece of them is at most. */
const [EAVES, EDGE, FOOT, PIECE] = [0.6, 0.35, 9, 3]
/** Metres that the floor lies below that of the rooms, and that a wall is higher than the land beside it. */
const [UNDER, RIM] = [0.12, 0.3]
const [WALL, ROOF, TRIM, FLOOR, LAWN] = [0, 1, 3, 4, 5]
/** Cells along one side of the picture of its outline. */
const N = 512

/** Everything of the house but its rooms. aSide: which wall this is the upper edge of; -1 at its foot and on the floor, -3 on the roof; the courts have one number for all. */
function whole(k: Block) {
  const { roof } = k.b.plan!
  const [pos, face, span, side, index]: number[][] = [[], [], [], [], []]
  const put = ([x, y, z]: P3, n: P3, part: number, of: number, u = 0, l = 0) => { pos.push(x, y, z); face.push(...n, part); span.push(u, l); side.push(of); return side.length - 1 }
  const quad = (q: P3[], n: P3, part: number, of: number[], u: [number, number] = [0, 0], l = 0) => {
    const [a, b, c, d] = q.map((p, i) => put(p, n, part, of[i], u[+(i === 1 || i === 2)], l))
    index.push(a, b, c, a, c, d)
  }
  /** One ring of walls. inward: metres to the other side of it, where the house is. of: the number of a wall. */
  const walls = (ring: P2[], inner: P2[], of: (i: number) => number) => ring.forEach((p, i) => {
    const j = (i + 1) % ring.length
    const [q, s, t] = [ring[j], inner[i], inner[j]]
    const l = Math.hypot(q[0] - p[0], q[1] - p[1])
    const many = Math.max(1, Math.ceil(l / PIECE))
    // Out is where the inner side is not.
    const k = Math.sign((s[0] - p[0]) * (q[1] - p[1]) - (s[1] - p[1]) * (q[0] - p[0])) || 1
    const n: P3 = [(-(q[1] - p[1]) / l) * k, 0, ((q[0] - p[0]) / l) * k]
    const at = (a: P2, b: P2, f: number, y: number): P3 => [a[0] + (b[0] - a[0]) * f, y, a[1] + (b[1] - a[1]) * f]
    for (let m = 0; m < many; m++) {
      const [f, g] = [m / many, (m + 1) / many]
      quad([at(p, q, f, -FOOT), at(p, q, g, -FOOT), at(p, q, g, 0), at(p, q, f, 0)], n, WALL, [-1, -1, of(i), of(i)], [f * l, g * l], l)
      quad([at(s, t, f, -UNDER), at(s, t, g, -UNDER), at(s, t, g, 0), at(s, t, f, 0)], [-n[0], 0, -n[2]], WALL, [-1, -1, of(i), of(i)])
      quad([at(p, q, f, 0), at(p, q, g, 0), at(s, t, g, 0), at(s, t, f, 0)], [0, 1, 0], TRIM, [of(i), of(i), of(i), of(i)])
    }
    // The step to the next wall where that one is higher or lower.
    if (of(i) !== of(j)) {
      const [x, z] = [t[0] - q[0], t[1] - q[1]], w = Math.hypot(x, z) || 1
      quad([[t[0], 0, t[1]], [q[0], 0, q[1]], [q[0], 0, q[1]], [t[0], 0, t[1]]], [z / w, 0, -x / w], TRIM, [of(i), of(i), of(j), of(j)])
    }
  })
  walls(k.ring, moved(k.ring, -STRONG), (i) => i)
  // That round a court stands in the court: right behind it there may be a room.
  for (const c of k.courts) walls(moved(c, -0.35), c, () => k.ring.length)
  const flat = (ring: P2[], holes: P2[][], y: number, part: number) => {
    const v2 = (r: P2[]) => r.map(([x, z]) => new THREE.Vector2(x, z))
    const own = [ring, ...holes].flat().map(([x, z]) => put([x, y, z], [0, 1, 0], part, -1))
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v2(ring), holes.map(v2))) index.push(own[a], own[b], own[c])
  }
  flat(k.ring, k.courts, -UNDER, FLOOR)
  for (const c of k.courts) {
    flat(c, [], -UNDER - 0.06, FLOOR)
    flat(moved(c, -2.6), [], -UNDER, LAWN)
  }
  // Each side of the outline carries one plane of the roof, down to its eaves.
  const tops = roof!.tops.map(([x, z, h]): P3 => [x - k.x, h, z - k.z])
  let n = 0
  for (const [r, ring] of [k.ring, ...k.courts].entries()) {
    const edge = moved(ring, r ? -EAVES : EAVES)
    ring.forEach((p, i) => {
      const j = (i + 1) % ring.length, own = roof!.planes[n++].map((t) => tops[t])
      if (!own.length) return
      const l = Math.hypot(ring[j][0] - p[0], ring[j][1] - p[1]), out = r ? [-(ring[j][1] - p[1]) / l, (ring[j][0] - p[0]) / l] : [k.sides[i].out[0], k.sides[i].out[1]]
      const s = r && Math.sign((own[0][0] - p[0]) * out[0] + (own[0][2] - p[1]) * out[1]) > 0 ? -1 : 1
      const [a, b] = [out[0] * s, out[1] * s]
      const far = own.reduce((m, q) => (q[1] > m[1] ? q : m)), steep = far[1] / Math.max(0.1, -((far[0] - p[0]) * a + (far[2] - p[1]) * b)), w = Math.hypot(1, steep)
      const up: P3 = [(a * steep) / w, 1 / w, (b * steep) / w]
      const row: P3[] = [[edge[i][0], -EAVES * steep, edge[i][1]], [edge[j][0], -EAVES * steep, edge[j][1]], ...own]
      const at = row.map((q) => put(q, up, ROOF, -3, q[1] + EAVES * steep))
      // On the map, along the wall and away from it: there it is a plain outline.
      for (const [c, d, e] of THREE.ShapeUtils.triangulateShape(row.map((q) => new THREE.Vector2(q[0], q[2])), [])) index.push(at[c], at[d], at[e])
      const under = (q: P3): P3 => [q[0], q[1] - EDGE, q[2]]
      quad([under(row[0]), under(row[1]), row[1], row[0]], [a, 0, b], TRIM, [-3, -3, -3, -3])
    })
  }
  const g = new THREE.BufferGeometry()
  for (const [key, a, m] of [['position', pos, 3], ['aFace', face, 4], ['aSpan', span, 2], ['aSide', side, 1], ['aLand', side.map(() => -99), 1]] as const) g.setAttribute(key, new THREE.Float32BufferAttribute(a, m))
  g.setIndex(index)
  return g
}

interface Case { p: PlaceNode; mesh: THREE.Mesh; mats: THREE.ShaderMaterial[]; tall: { value: number[] } }
interface Drawn { k: Block; group: THREE.Group; mesh: THREE.Mesh; mats: THREE.ShaderMaterial[]; u: ReturnType<typeof built>['u']; cases: Case[]; spots: Spots; map: THREE.Texture; land: number; /** Its floor. */ level: number}

export class Hall {
  group = new THREE.Group()
  /** How each house stands now, by its id. */
  private states = new Map<BuildingNode, BlockState>()
  private all = new Map<Block, Drawn>()
  private levels = new Map<Block, { y: number; at: number; asked: number }>()
  constructor(private buildings: BuildingNode[], private terrain: Terrain, private towns: Towns) {
    // At once: that is little work, and its shaders get ready with the others behind the still picture.
    for (const k of this.blocks()) this.raise(k).group.visible = false
  }

  // Not every room needs to have walls.
  private blocks = () => this.buildings.flatMap((b) => b.rooms.map(blockOf).find(Boolean) ?? [])
  /** Height of its floor on this land. */
  level(k: Block) {
    const had = this.levels.get(k)
    if (had && had.at === this.terrain.version && ++had.asked < 400) return had.y
    const y = levelOf(k, (x, z) => this.terrain.survey(x, z))
    this.levels.set(k, { y, at: this.terrain.version, asked: 0 })
    return y
  }
  /** Height of the place of a room in such a house, or nothing. The same while the studio works on it without the house. */
  seat(p: PlaceNode) {
    const k = laidOf(p)
    return k && seated(p, this.level(k))
  }
  /** What the camera stays above. land: how high it lies there. */
  foot(x: number, z: number, land: number) {
    for (const k of this.blocks()) if (outOf(k, x, z) < 6) return footed(k, x, z, land, this.level(k))
    return land
  }
  /** Is this in one of them, or within `r` of it? */
  covers = (x: number, z: number, r = 0.8) => this.blocks().some((k) => outOf(k, x, z) < r)
  /** How the house stands that a scan is one of the rooms of. */
  state = (p: PlaceNode) => { const k = blockOf(p); return k && this.states.get(k.b) }
  /** The rooms that one can look into now. */
  opened = () => this.blocks().flatMap((k) => ((this.states.get(k.b)?.roof ?? 0) > 0 ? k.rooms : []))

  /** Before the scans are placed. off: from how far one looks into it from above. */
  update(v: { ox: number; oz: number; eye: THREE.Vector3; exag: number; off: (p: PlaceNode) => number }) {
    this.states.clear()
    U.uHall.value.w = 0
    const now = new Set(this.blocks())
    for (const k of new Set([...this.all.keys(), ...now])) {
      const at = new THREE.Vector3(k.x - v.ox, this.level(k) * v.exag, k.z - v.oz)
      const up = now.has(k) ? smooth(SEEN[0], SEEN[1], at.distanceTo(v.eye)) : 0
      const d = this.all.get(k) ?? (up > 0 ? this.raise(k) : undefined)
      if (!d) continue
      d.group.visible = up > 0
      if (up <= 0) { this.towns.open(k.b.id); continue }
      this.fit(d)
      const s = openOf(k, [v.eye.x - at.x, v.eye.y - at.y, v.eye.z - at.z], v.off(k.rooms[0]))
      this.states.set(k.b, s)
      d.group.position.copy(at)
      d.group.scale.y = Math.max(1e-3, up)
      ;[...s.walls, s.court].forEach((h, i) => (d.u.uTall.value[i] = h))
      d.u.uUp.value = s.roof
      this.towns.open(k.b.id, d.spots, up, s.roof)
      this.towns.casters.get(k.b.id)!.state = `${up.toFixed(2)} ${s.roof.toFixed(2)} ${s.sunk.toFixed(2)} ${s.walls.map((h) => h.toFixed(1))}`
      // The land under it is not drawn: it would lie on its floor.
      U.uHall.value.set(at.x, at.z, k.half, 1)
      U.uHallMap.value = d.map
    }
  }
  /** The outer sides of its rooms, once those know how high their walls are. */
  dress(rooms: Rooms) {
    for (const [k, { cases }] of this.all) for (const { p, mesh, tall } of cases) {
      const s = rooms.states.get(p.id), open = this.states.get(k.b)
      mesh.visible = !!s && !!open && open.roof > 0
      if (mesh.visible) s!.walls.forEach((h, i) => (tall.value[i] = h))
      this.towns.casters.get(p.id)!.state = mesh.visible ? s!.walls.map((h) => h.toFixed(1)).join() : ''
    }
  }
  /** How high the land lies beside each piece of its walls. */
  private fit(d: Drawn) {
    const level = this.level(d.k)
    if (d.land === this.terrain.version && Math.abs(d.level - level) < 0.01) return
    d.land = this.terrain.version
    d.level = level
    const [pos, side, land] = ['position', 'aSide', 'aLand'].map((n) => d.mesh.geometry.getAttribute(n) as THREE.BufferAttribute)
    for (let i = 0; i < side.count; i++) {
      const of = side.getX(i)
      if (of < 0 || of >= d.k.ring.length) continue
      // A little outside of it, where the land is still to be seen.
      const n = d.k.sides[of].out, [x, z] = [d.k.x + pos.getX(i) + n[0] * 0.6, d.k.z + pos.getZ(i) + n[1] * 0.6]
      land.setX(i, this.terrain.survey(x, z) - level + RIM)
    }
    land.needsUpdate = true
  }
  private raise(k: Block): Drawn {
    const make = built(this.towns, k.ring.length + 1, { eaves: k.eaves })
    const mesh = new THREE.Mesh(whole(k), make.mats[0])
    const group = new THREE.Group().add(mesh)
    const cases = k.rooms.map((p): Case => {
      const room = roomOf(p)!, { g, eaves } = shape(room, CASE, true)
      const { mats, u } = built(this.towns, 8, { eaves })
      const m = new THREE.Mesh(g, mats[0])
      const { turn = 0, size = 1 } = p.scene?.shift ?? {}
      m.position.set(p.x - k.x, 0, p.z - k.z)
      m.rotation.y = turn - room.turn
      m.scale.setScalar(size)
      this.towns.casters.set(p.id, { mesh: m, mats, state: '' })
      group.add(m)
      return { p, mesh: m, mats, tall: u.uTall }
    })
    // After the rooms, and before the points of the scans (rooms.ts).
    for (const m of [mesh, ...cases.map((c) => c.mesh)]) { m.frustumCulled = false; m.renderOrder = 3.6 }
    this.group.add(group)
    this.towns.casters.set(k.b.id, { mesh, mats: make.mats, state: '' })
    const d: Drawn = { k, group, mesh, mats: make.mats, u: make.u, cases, land: -1, level: 0, ...this.plan(k) }
    this.all.set(k, d)
    return d
  }
  /** Where it stands, every two metres, and the same as a picture for the land. */
  private plan(k: Block) {
    const g = Object.assign(document.createElement('canvas'), { width: N, height: N }).getContext('2d')!
    g.fillRect(0, 0, N, N)
    g.beginPath()
    const at = (v: number) => ((v + k.half) / (2 * k.half)) * N
    moved(k.ring, -STRONG / 2).forEach(([a, c], i) => (i ? g.lineTo(at(a), at(c)) : g.moveTo(at(a), at(c))))
    g.closePath()
    g.fillStyle = '#fff'
    g.fill()
    const { data } = g.getImageData(0, 0, N, N)
    const spots: Spots = []
    const step = N / k.half
    for (let j = step / 2; j < N; j += step) for (let i = step / 2; i < N; i += step) if (data[(Math.floor(j) * N + Math.floor(i)) * 4]) spots.push([k.x - k.half + (i / N) * 2 * k.half, k.z - k.half + (j / N) * 2 * k.half, 0])
    const map = new THREE.CanvasTexture(g.canvas)
    Object.assign(map, { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter })
    return { spots, map }
  }
  dispose() {
    U.uHall.value.w = 0
    U.uHallMap.value = null
    for (const [k, d] of this.all) {
      this.towns.open(k.b.id)
      for (const [id, { mesh, mats }] of [[k.b.id, d] as const, ...d.cases.map((c) => [c.p.id, c] as const)]) {
        this.towns.casters.delete(id)
        mesh.geometry.dispose()
        for (const m of mats) m.dispose()
      }
      d.map.dispose()
    }
    this.all.clear()
    this.group.clear()
  }
}
