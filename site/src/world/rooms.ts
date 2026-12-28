import * as THREE from 'three'
import { DATA_BASE } from '../config'
import type { PlaceNode } from '../journey'
import { type Room, WALL, along, beyond, moved, roomOf } from './room'
import { GRADED } from './setup'
import { unspun } from './shift'
import { smooth } from './way'

// The drawn walls, floor and ceiling of the rooms that indoor scans were made in. They stand behind the scan and are seen where it has
// gaps, in its own soft colours (pipeline/rooms.py): nothing on them pretends to have been filmed. Only their inner sides are drawn, so
// from outside one looks into the room, and from inside nothing of the map is left.

/** What one room needs to be drawn. */
export interface Lit { tint: THREE.Vector3; look: THREE.Vector4; dusk: number }
interface Shell { group: THREE.Group; paint: THREE.ShaderMaterial; hole: THREE.ShaderMaterial; map?: THREE.Texture; url: string; room: Room; walls: [number, number][]; low: number; high: number }

const PLACE = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
/** Metres before its walls from which on a room closes round the eye. */
const NEARING = 1.5
/** Cells of the picture beside each other: the walls in the order of the outline, the floor, the ceiling. */
const CELL = 32

/** Its inner side. Walls go from corner i to the next one, u along them, v upwards. */
function inner(r: Room) {
  const walls = moved(r.outline, r.wall ?? WALL)
  const [low, high] = [r.floor - 0.03, r.top + 0.5 * (r.wall ?? WALL)]
  const n = walls.length
  const [pos, uv, index]: number[][] = [[], [], []]
  const put = (x: number, y: number, z: number, cell: number, u: number, v: number) => { pos.push(x, y, z); uv.push((cell + (0.5 + (CELL - 1) * u) / CELL) / (n + 2), (0.5 + (CELL - 1) * v) / CELL); return pos.length / 3 - 1 }
  const ring = walls.map(([x, z]) => new THREE.Vector2(x, z))
  const round = THREE.ShapeUtils.area(ring) > 0
  const face = (a: number, b: number, c: number) => (round ? index.push(a, b, c) : index.push(a, c, b))
  walls.forEach(([x, z], i) => {
    const [a, b] = walls[(i + 1) % n]
    const [p, q, s, t] = [put(x, low, z, i, 0, 0), put(a, low, b, i, 1, 0), put(a, high, b, i, 1, 1), put(x, high, z, i, 0, 1)]
    face(p, q, s)
    face(p, s, t)
  })
  const [xs, zs] = [walls.map((q) => q[0]), walls.map((q) => q[1])]
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  for (const [cell, y] of [[n, low], [n + 1, high]]) {
    const at = walls.map(([x, z]) => put(x, y, z, cell, (x - x0) / (x1 - x0), (z - z0) / (z1 - z0)))
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, [])) {
      // Seen from within: the floor from above, the ceiling from below.
      const up = (ring[b].x - ring[a].x) * (ring[c].y - ring[a].y) - (ring[b].y - ring[a].y) * (ring[c].x - ring[a].x) < 0
      if (up === (cell === n)) index.push(at[a], at[b], at[c])
      else index.push(at[a], at[c], at[b])
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return { g, walls, low, high }
}

export class Rooms {
  group = new THREE.Group()
  /** The eye is in one of them, and it stands whole: nothing of the land can be seen. */
  inside = false
  private all = new Map<string, Shell>()

  constructor(places: PlaceNode[]) {
    // All are made at once: that is little work, and the shaders get ready with the others behind the still picture.
    for (const p of places) this.shell(p)
  }
  private shell(p: PlaceNode): Shell | undefined {
    const room = roomOf(p)
    const had = this.all.get(p.id)
    if (had && had.room === room) return had
    if (had) this.forget(p.id, had)
    if (!room) return
    const { g, walls, low, high } = inner(room)
    // The land in the room is taken out of the picture first, or a slope would lie on its floor: whatever is drawn after this is before it.
    // Nothing of the map stands between the eye and a room it is so close to.
    const hole = new THREE.ShaderMaterial({ transparent: true, colorWrite: false, depthFunc: THREE.AlwaysDepth, vertexShader: PLACE, fragmentShader: 'void main() { gl_FragDepth = 1.0; gl_FragColor = vec4(0.0); }' })
    const paint = new THREE.ShaderMaterial({
      transparent: true, vertexShader: PLACE,
      uniforms: { uMap: { value: null }, uK: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uGrade: { value: new THREE.Vector4(1, 0, 1, 1) }, uDusk: { value: 1 } },
      // The same light as on the points of the scan, see emergence() in splats.ts.
      fragmentShader: `uniform sampler2D uMap; uniform float uK, uDusk; uniform vec3 uTint; uniform vec4 uGrade; varying vec2 vUv;
        ${GRADED}
        void main() {
          vec3 c = graded(texture2D(uMap, vUv).rgb, uGrade);
          c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.92) * uTint, uDusk);
          gl_FragColor = vec4(c, uK);
        }`,
    })
    const [a, b] = [new THREE.Mesh(g, hole), new THREE.Mesh(g, paint)]
    // After all of the land, and before the scans (4).
    a.renderOrder = 3.4
    b.renderOrder = 3.5
    a.frustumCulled = b.frustumCulled = false
    const group = new THREE.Group().add(a, b)
    group.visible = false
    const s = { group, paint, hole, url: DATA_BASE + room.colours, room, walls, low, high }
    this.all.set(p.id, s)
    this.group.add(group)
    return s
  }
  private forget(id: string, s: Shell) {
    this.all.delete(id)
    this.group.remove(s.group)
    ;(s.group.children[0] as THREE.Mesh).geometry.dispose()
    s.paint.dispose()
    s.hole.dispose()
    s.map?.dispose()
    ;(s.paint.uniforms.uMap.value as THREE.Texture | null)?.dispose()
  }
  begin() {
    this.inside = false
    for (const s of this.all.values()) s.group.visible = false
  }
  /** Fetches its colours, before anybody comes to it. */
  fetch(p: PlaceNode) {
    const s = this.shell(p)
    if (!s || s.map) return s
    s.map = new THREE.TextureLoader().load(s.url, () => (s.paint.uniforms.uMap.value = s.map), undefined, () => console.warn('no colours for the room of', p.id))
    Object.assign(s.map, { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter })
    return s
  }
  /** k: how far it stands as the walk has it. Between its walls it always stands whole, also while its scan is still on its way: that comes on top.
   *  at: where the scan stands in the picture. plain: the colour of its walls until their own have come. */
  show(p: PlaceNode, k: number, at: THREE.Vector3, eye: THREE.Vector3, lit: Lit, plain: THREE.Vector3) {
    const s = this.shell(p)
    if (!s) return
    k = Math.max(k, this.reached(s, p, at, eye))
    if (k <= 0) return
    this.fetch(p)
    if (!s.paint.uniforms.uMap.value) {
      const one = new THREE.DataTexture(new Uint8Array([...plain.toArray().map((v) => 255 * Math.min(1, Math.max(0, v))), 255]), 1, 1)
      one.needsUpdate = true
      s.paint.uniforms.uMap.value = one
    }
    const { turn = 0, size = 1 } = p.scene?.shift ?? {}
    s.group.position.copy(at)
    s.group.rotation.y = turn - s.room.turn
    s.group.scale.setScalar(size)
    s.group.visible = true
    const u = s.paint.uniforms
    u.uK.value = k
    u.uTint.value.copy(lit.tint)
    u.uGrade.value.copy(lit.look)
    u.uDusk.value = lit.dusk
    if (k > 0.999 && this.off(s, p, at, eye) < 0) this.inside = true
  }
  /** Is the eye between the drawn walls? */
  within(p: PlaceNode, at: THREE.Vector3, eye: THREE.Vector3) {
    const s = this.all.get(p.id)
    return !!s && this.off(s, p, at, eye) < 0
  }
  /** How far the eye has come in: 1 a step behind its walls. */
  entered(p: PlaceNode, at: THREE.Vector3, eye: THREE.Vector3) {
    const s = this.shell(p)
    return s ? smooth(0.3, -1, this.off(s, p, at, eye)) : 0
  }
  /** Metres from the eye to the drawn walls, floor and ceiling: below zero between them. */
  private off(s: Shell, p: PlaceNode, at: THREE.Vector3, eye: THREE.Vector3) {
    const [x, y, z] = along(s.room, unspun([eye.x - at.x, eye.y - at.y, eye.z - at.z], p.scene?.shift))
    return Math.max(beyond(s.walls, x, z) + 0.05, s.low - y, y - s.high)
  }
  /** How far the walls have to stand for this eye: whole once it is between them, whatever has been loaded. */
  private reached = (s: Shell, p: PlaceNode, at: THREE.Vector3, eye: THREE.Vector3) => smooth(NEARING, 0, this.off(s, p, at, eye))
  dispose() {
    for (const [id, s] of [...this.all]) this.forget(id, s)
  }
}
