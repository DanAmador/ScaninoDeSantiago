import * as THREE from 'three'
import { DATA_BASE } from '../config'
import type { PlaceNode } from '../journey'
import { type BlockState, type Near, roomState } from './block'
import { type State, houses, hull, overOf, stateOf } from './inside'
import { type Room, along, beyond, roomOf } from './room'
import { GRADED, wayOf } from './setup'
import { unspun } from './shift'
import { smooth } from './way'

// The drawn walls, floor and ceiling of the rooms that indoor scans were made in. They stand behind the scan and are seen where it has
// gaps, in its own soft colours (pipeline/rooms.py): nothing on them pretends to have been filmed. Only their inner sides are drawn, so
// from outside one looks into the room, and from inside nothing of the map is left. Where one looks into a room from above its walls are as high as
// inside.ts says, and the house around them is drawn by house.ts.

/** What one room needs to be drawn. */
export interface Lit { tint: THREE.Vector3; look: THREE.Vector4; dusk: number }
interface Shell { group: THREE.Group; paint: THREE.ShaderMaterial; hole: THREE.ShaderMaterial; map?: THREE.Texture; url: string; room: Room; walls: [number, number][]; low: number; high: number; /** Heights of its walls, metres above its floor. */ tall: { value: number[] }; top: { value: number }; /** What is in it, seen from above. */ above?: THREE.Texture }

/** aSide: the wall whose upper edge a corner belongs to, -1 at its foot, -2 on the ceiling, -3 on the floor. */
const PLACE = `attribute float aSide; uniform float uTall[8], uLow; uniform vec4 uBox; varying vec2 vUv, vAt; varying float vTop, vFloor;
  void main() {
    vUv = uv;
    vFloor = step(aSide, -2.5);
    vTop = step(aSide, -1.5) - vFloor;
    vAt = (position.xz - uBox.xy) / uBox.zw;
    vec3 p = position;
    if (aSide > -0.5) {
      float h = uLow + uTall[int(aSide + 0.5)];
      vUv.y = mix(0.5, float(CELL) - 0.5, (h - uLow) / (p.y - uLow)) / float(CELL);
      p.y = h;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`
/** Metres before its walls from which on a room closes round the eye. */
const NEARING = 1.5
/** Cells of the picture beside each other: the walls in the order of the outline, the floor, the ceiling. */
const CELL = 32

/** Its inner side. Walls go from corner i to the next one, u along them, v upwards. */
function inner(r: Room) {
  const { walls, high } = hull(r)
  const low = r.floor - 0.03
  const n = walls.length
  const [pos, uv, index, side]: number[][] = [[], [], [], []]
  const put = (x: number, y: number, z: number, cell: number, u: number, v: number, of = -1) => { pos.push(x, y, z); side.push(of); uv.push((cell + (0.5 + (CELL - 1) * u) / CELL) / (n + 2), (0.5 + (CELL - 1) * v) / CELL); return pos.length / 3 - 1 }
  const ring = walls.map(([x, z]) => new THREE.Vector2(x, z))
  const round = THREE.ShapeUtils.area(ring) > 0
  const face = (a: number, b: number, c: number) => (round ? index.push(a, b, c) : index.push(a, c, b))
  walls.forEach(([x, z], i) => {
    const [a, b] = walls[(i + 1) % n]
    const [p, q, s, t] = [put(x, low, z, i, 0, 0), put(a, low, b, i, 1, 0), put(a, high, b, i, 1, 1, i), put(x, high, z, i, 0, 1, i)]
    face(p, q, s)
    face(p, s, t)
  })
  const [xs, zs] = [walls.map((q) => q[0]), walls.map((q) => q[1])]
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  for (const [cell, y] of [[n, low], [n + 1, high]]) {
    const at = walls.map(([x, z]) => put(x, y, z, cell, (x - x0) / (x1 - x0), (z - z0) / (z1 - z0), cell === n ? -3 : -2))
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
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1))
  g.setIndex(index)
  return { g, walls, low, high, box: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) }
}

export class Rooms {
  group = new THREE.Group()
  /** The eye is in one of them, and it stands whole: nothing of the land can be seen. */
  inside = false
  /** How the houses stand that one looks into from above, by the id of the room: written in every frame, for the points of the scan and for the house. */
  readonly states = new Map<string, State>()
  /** The rooms of a house that the walk is at or goes between, for the frame that comes. */
  near: readonly Near[] = []
  /** Where the scan of a room ends that was cut by hand, for the picture on its floor: middle and radius in metres along its walls. */
  bound: (p: PlaceNode) => [number, number, number] | undefined = () => undefined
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
    const { g, walls, low, high, box } = inner(room)
    // The land in the room is taken out of the picture first, or a slope would lie on its floor: whatever is drawn after this is before it.
    // Nothing of the map stands between the eye and a room it is so close to.
    const [tall, top] = [{ value: Array.from({ length: 8 }, () => high - low) }, { value: 1 }]
    const own = { uTall: tall, uTop: top, uLow: { value: low }, uBox: { value: box } }
    const hole = new THREE.ShaderMaterial({ transparent: true, colorWrite: false, depthFunc: THREE.AlwaysDepth, vertexShader: PLACE, uniforms: own, defines: { CELL }, fragmentShader: 'uniform float uTop; varying float vTop; void main() { if (vTop > 0.5 && uTop < 0.99) discard; gl_FragDepth = 1.0; gl_FragColor = vec4(0.0); }' })
    const paint = new THREE.ShaderMaterial({
      transparent: true, vertexShader: PLACE, defines: { CELL },
      uniforms: { ...own, uMap: { value: null }, uK: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uGrade: { value: new THREE.Vector4(1, 0, 1, 1) }, uDusk: { value: 1 }, uAbove: { value: null }, uOn: { value: 0 }, uGrown: { value: 1e3 }, uHeart: { value: new THREE.Vector4(...(room.heart ?? [0, 0, 0, 0])) }, uSpan: { value: box }, uBound: { value: new THREE.Vector3() } },
      // The same light as on the points of the scan, see emergence() in splats.ts.
      fragmentShader: `uniform sampler2D uMap, uAbove; uniform float uK, uDusk, uTop, uOn, uGrown; uniform vec4 uHeart, uSpan; uniform vec3 uBound; varying float vTop, vFloor; uniform vec3 uTint; uniform vec4 uGrade; varying vec2 vUv, vAt;
        ${GRADED}
        void main() {
          vec3 c = texture2D(uMap, vUv).rgb;
          if (vFloor > 0.5) {
            // Where its points are not shown yet the picture stays.
            float on = uOn;
            vec2 at = uSpan.xy + vAt * uSpan.zw;
            if (uGrown < 100.0) { on = max(on, smoothstep(-0.4, 0.4, length(max(max(uHeart.xy - at, at - uHeart.zw), 0.0)) - uGrown)); }
            // What somebody took away from the scan is not shown in its picture either.
            if (uBound.z > 0.0) on *= 1.0 - smoothstep(0.85, 1.0, length(at - uBound.xy) / uBound.z);
            if (on > 0.0) { vec4 q = texture2D(uAbove, vAt); c = mix(c, q.rgb, q.a * on); }
          }
          c = graded(c, uGrade);
          c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.92) * uTint, uDusk);
          gl_FragColor = vec4(c, vTop > 0.5 ? uK * uTop : uK);
          if (gl_FragColor.a < 0.004) discard;
        }`,
    })
    const [a, b] = [new THREE.Mesh(g, hole), new THREE.Mesh(g, paint)]
    // After all of the land, and before the scans (4).
    a.renderOrder = 3.4
    b.renderOrder = 3.5
    a.frustumCulled = b.frustumCulled = false
    const group = new THREE.Group().add(a, b)
    group.visible = false
    const s = { group, paint, hole, url: DATA_BASE + room.colours, room, walls, low, high, tall, top }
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
    s.above?.dispose()
    ;(s.paint.uniforms.uMap.value as THREE.Texture | null)?.dispose()
  }
  begin() {
    this.inside = false
    this.states.clear()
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
   *  at: where the scan stands in the picture. plain: the colour of its walls until their own have come. off: from how far one looks into it from above.
   *  open: how the house stands that it is a room of. there: how far the points of its scan are in the picture; until then a picture of it lies on the floor. */
  show(p: PlaceNode, k: number, at: THREE.Vector3, eye: THREE.Vector3, lit: Lit, plain: THREE.Vector3, off = 0, open?: BlockState, there = 1) {
    const s = this.shell(p)
    if (!s) return
    const state = houses.on && (open || overOf(p)) && this.state(p, at, eye, off, open)
    // A house with a roof has its room in it as soon as that begins to lift.
    k = state ? +(state.roof > 0) : Math.max(k, this.reached(s, p, at, eye))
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
    // In a house with a level floor nothing of the land has to be taken away.
    s.group.children[0].visible = !open
    const u = s.paint.uniforms
    u.uK.value = k
    if (open && s.room.above && !s.above) {
      const map = (s.above = new THREE.TextureLoader().load(DATA_BASE + s.room.above, () => (u.uAbove.value = map), undefined, () => console.warn('no picture from above of', p.id)))
      Object.assign(map, { flipY: false, anisotropy: 4, colorSpace: THREE.NoColorSpace })
    }
    u.uOn.value = open && u.uAbove.value ? 1 - there : 0
    u.uGrown.value = open && u.uAbove.value && state ? state.grown : 1e3
    u.uBound.value.set(...(this.bound(p) ?? [0, 0, 0]))
    u.uTint.value.copy(lit.tint)
    u.uGrade.value.copy(lit.look)
    u.uDusk.value = lit.dusk
    if (state) {
      state.walls.forEach((h, i) => (s.tall.value[i] = h + s.room.floor - s.low))
      s.top.value = state.ceiling
      if (state.full) this.inside = true
    } else if (k > 0.999 && this.off(s, p, at, eye) < 0) this.inside = true
  }
  /** How its house stands for this eye. */
  state(p: PlaceNode, at: THREE.Vector3, eye: THREE.Vector3, off: number, open?: BlockState) {
    let state = this.states.get(p.id)
    if (!state) {
      const [r, own] = [p.room!, along(p.room!, unspun([eye.x - at.x, eye.y - at.y, eye.z - at.z], p.scene?.shift))]
      this.states.set(p.id, (state = open ? roomState(r, own, open, this.near.find((q) => q.p === p)?.k ?? 0, Math.max(0, ...(wayOf(p.scene)?.eyes ?? []).map((e) => unspun([...e], p.scene?.shift)[1]))) : stateOf(r, own, off / (p.scene?.shift?.size ?? 1))))
    }
    return state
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
