import * as THREE from 'three'
import { attribute, exp, float, mix, mx_noise_float, normalWorld, normalize, positionGeometry, positionWorld, sin, smoothstep, uniform, varying, vec3 } from 'three/tsl'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { REDUCED_MOTION } from '../../config'
import type { World } from '../../journey'
import { type Ground, KIND, chance } from '../ground'
import { trail } from '../way'
import { hash12, leaf, lit, seen, uTime } from './air'

/** Metres of path in one bed, and how many beds are planted at once: some behind, most ahead. */
const BED = 8
const [BEHIND, AHEAD] = [6, 16]
/** As many tufts as in this many beds stand around a small scan, and hide where it ends. */
const RIM = 7

/** Grass and flowers along the path, bent by the wind and by whoever walks there. Beds are planted ahead and taken
 *  away behind, one or two in a frame. */
export class Verge {
  readonly group = new THREE.Group()
  private him = uniform(new THREE.Vector3(0, -1e4, 0))
  private at: THREE.InstancedBufferAttribute
  private hue: THREE.InstancedBufferAttribute
  private grass: THREE.Mesh<THREE.InstancedBufferGeometry>
  private stone: THREE.Mesh
  private beds: number[]
  /** Positions are kept relative to the scan. `edge`: radius of its own ground. */
  private middle = { x: 0, z: 0, edge: 0 }
  private ground!: Ground
  private stones: number[] = []
  private rim = 0
  private state = ''

  constructor(private world: World, private tufts: number) {
    const count = tufts * (BEHIND + AHEAD + RIM)
    this.beds = new Array(BEHIND + AHEAD).fill(NaN)
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)
    this.hue = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2)
    this.grass = this.sow()
    this.stone = this.carve()
    this.group.add(this.grass, this.stone)
  }

  private sow() {
    const g = new THREE.InstancedBufferGeometry()
    const pos: number[] = []
    // Seven blades to a tuft, broad at the foot and bent outwards; the last two carry the flower.
    for (let k = 0; k < 7; k++) {
      const [c, s] = [Math.cos(k * 2.4), Math.sin(k * 2.4)]
      const [root, out, tip, w] = [0.03 + 0.03 * k, 0.22 + 0.06 * (k % 4), 1 - 0.07 * k, 0.062]
      const p = (side: number, y: number) => pos.push(c * (root + out * y * y) - s * side * w, y * tip, s * (root + out * y * y) + c * side * w)
      for (const [a, b] of [[-1, 0], [1, 0], [0.72, 0.55], [-1, 0], [0.72, 0.55], [-0.72, 0.55], [-0.72, 0.55], [0.72, 0.55], [0, 1]]) p(a, b)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    for (const a of [this.at, this.hue]) a.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aAt', this.at)
    g.setAttribute('aHue', this.hue)
    g.instanceCount = this.at.count
    const at = attribute('aAt', 'vec4') as any
    const hue = attribute('aHue', 'vec2') as any
    const y = positionGeometry.y as any
    const r = hash12(at.xz.mul(7.3)) as any
    // Gusts run over the verge.
    const time = REDUCED_MOTION ? float(0) : (uTime as any)
    // Two crossing waves do for a gust: this runs for every corner of every blade.
    const gust = sin(at.x.mul(0.11).add(at.z.mul(0.07)).add(time.mul(0.8))).mul(sin(at.z.mul(0.13).sub(at.x.mul(0.05)).add(time.mul(0.47)))).mul(0.6) as any
    const sway = gust.mul(0.5).add(sin(time.mul(1.9).add(r.mul(40))).mul(0.10)).mul(y.mul(y)).mul(at.w)
    // Under his feet it gives way.
    const off = at.xz.sub(this.him.xz) as any
    const near = exp(off.dot(off).mul(-1.6)).mul(smoothstep(1.2, 0.3, at.y.sub(this.him.y).abs())) as any
    const press = near.mul(y).mul(0.55)
    const aside = off.div(off.length().add(0.05)) as any
    const m = new MeshBasicNodeMaterial({ side: THREE.DoubleSide })
    m.positionNode = positionGeometry.mul(at.w).mul(vec3(1, float(1).sub(near.mul(0.6)), 1)).add(at.xyz)
      .add(vec3(sway.add(aside.x.mul(press)), 0, sway.mul(0.4).add(aside.y.mul(press)))) as any
    // At the foot it has the colour of the land it grows from.
    const foot = vec3(0.27, 0.295, 0.175)
    const green = mix(foot, mix(vec3(0.43, 0.455, 0.25), vec3(0.62, 0.58, 0.38), hue.x) as any, smoothstep(0, 0.9, y)) as any
    const bloom = mix(vec3(0.80, 0.68, 0.22), mix(vec3(0.72, 0.20, 0.13), vec3(0.86, 0.84, 0.78), smoothstep(0.62, 0.64, r)) as any, smoothstep(0.30, 0.32, r)) as any
    const paint = varying(mix(green, bloom, hue.y.mul(smoothstep(0.62, 0.78, y))).mul(mix(vec3(1), leaf, 0.75)))
    m.colorNode = seen(lit(paint, normalize(vec3(0.1, 1, 0.1)))) as any
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    return mesh
  }

  /** Moves to another scan. `stones`: metres of path at which a waymarker stands. */
  settle(ground: Ground, middle: { x: number; z: number; edge: number }, stones: number[]) {
    this.ground = ground
    this.middle = middle
    this.stones = stones
    this.relay()
    this.stone.geometry.dispose()
    this.stone.geometry = this.cut()
  }

  /** A granite waymarker as they stand along the way: sloping top, scallop shell, yellow arrow. */
  private cut() {
    const pos: number[] = []
    const col: number[] = []
    const tri = (a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, paint: number[]) => { for (const p of [a, b, c]) { pos.push(p.x, p.y, p.z); col.push(...paint) } }
    const quad = (p: THREE.Vector3[], paint: number[]) => { tri(p[0], p[1], p[2], paint); tri(p[0], p[2], p[3], paint) }
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const [granite, blue, yellow] = [[0.56, 0.55, 0.53], [0.16, 0.27, 0.44], [0.86, 0.66, 0.13]]
    for (const s of this.stones) {
      const [x, z] = trail(this.world.route, s)
      const [a, b] = [trail(this.world.route, s - 6), trail(this.world.route, s + 6)]
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
      const side = 2.3
      const [px, pz] = [x + Math.cos(yaw) * side, z - Math.sin(yaw) * side]
      const start = pos.length
      const [w, d, low, high] = [0.17, 0.13, 1.0, 1.16]
      const f = [v(-w, -0.4, -d), v(w, -0.4, -d), v(w, low, -d), v(-w, low, -d)]
      const k = [v(w, -0.4, d), v(-w, -0.4, d), v(-w, high, d), v(w, high, d)]
      // Its face looks back at whoever comes.
      quad([f[1], f[0], f[3], f[2]], granite); quad([k[1], k[0], k[3], k[2]], granite)
      quad([f[0], k[1], k[2], f[3]], granite); quad([k[0], f[1], f[2], k[3]], granite)
      quad([f[2], f[3], k[2], k[3]], granite)
      const e = -d - 0.006
      quad([v(0.11, 0.62, e), v(-0.11, 0.62, e), v(-0.11, 0.88, e), v(0.11, 0.88, e)], blue)
      for (let i = 0; i < 9; i++) {
        const t = -1.15 + (i / 8) * 2.3
        const R = 0.105 - 0.012 * Math.abs(t)
        const q = v(Math.sin(t) * R, 0.70 + Math.cos(t) * R, e - 0.004)
        const n = v(Math.cos(t), -Math.sin(t), 0).multiplyScalar(0.0075)
        tri(q.clone().add(n), q.clone().sub(n), v(0, 0.665, e - 0.004), yellow)
      }
      // The arrow points on along the way.
      quad([v(0.028, 0.28, e), v(-0.028, 0.28, e), v(-0.028, 0.45, e), v(0.028, 0.45, e)], yellow)
      tri(v(0.085, 0.43, e), v(-0.085, 0.43, e), v(0, 0.55, e), yellow)
      const turn = new THREE.Matrix4().makeRotationY(yaw)
      const p = new THREE.Vector3()
      const y = this.ground.terrain.height(px, pz)
      for (let i = start; i < pos.length; i += 3) {
        p.fromArray(pos, i).applyMatrix4(turn)
        pos.splice(i, 3, p.x + px - this.middle.x, p.y + y, p.z + pz - this.middle.z)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }
  private carve() {
    const m = new MeshBasicNodeMaterial({ side: THREE.DoubleSide })
    const p = positionWorld as any
    const speck = mx_noise_float(p.mul(38)).mul(0.07).add(mx_noise_float(p.mul(5)).mul(0.08)).add(1) as any
    m.colorNode = seen(lit((attribute('color', 'vec3') as any).mul(speck), normalWorld)) as any
    const mesh = new THREE.Mesh(this.cut(), m)
    mesh.frustumCulled = false
    return mesh
  }

  private plant(slot: number, bed: number) {
    const { route } = this.world
    this.beds[slot] = bed
    const s0 = bed * BED
    const [a, b] = [trail(route, s0), trail(route, s0 + BED)]
    const [dx, dz] = [(b[0] - a[0]) / BED, (b[1] - a[1]) / BED]
    this.grow(slot, (k) => {
      const [r1, r2, r3] = [chance(bed, k, 21), chance(bed, k, 22), chance(bed, k, 23)]
      const off = (1.25 + 11 * r2 ** 1.8) * (k % 2 ? 1 : -1)
      return [a[0] + dx * BED * r1 - dz * off, a[1] + dz * BED * r1 + dx * off, r1, r2, r3]
    }, bed)
  }
  /** Around the scan: thick where its own ground ends, thinning out into the land. */
  private skirt(part: number) {
    const { x, z, edge } = this.middle
    this.grow(BEHIND + AHEAD + part, (k) => {
      const [r1, r2, r3] = [chance(part, k, 31), chance(part, k, 32), chance(part, k, 33)]
      // The first of them close the seam between its ground and the land.
      const r = Math.max(edge, 1.3) * (0.67 + 0.36 * r1) + (k < this.tufts / 3 ? 0 : (2.5 * edge + 6) * r2 ** 2.4)
      return [x + Math.cos(r3 * 6.2832) * r, z + Math.sin(r3 * 6.2832) * r, r1, r2, chance(part, k, 34)]
    }, part, 0.12, this.tufts / 3)
  }
  private grow(slot: number, spot: (k: number) => number[], bed: number, paved = 0.85, thick = 0) {
    const from = slot * this.tufts
    for (let k = 0; k < this.tufts; k++) {
      const i = from + k
      const [x, z, r1, r2, r3] = spot(k)
      const id = this.ground.kind(x, z)
      const grows = id === KIND.sand ? 0.15 : id === KIND.rock || id === KIND.water || this.ground.terrain.wetAt(x, z) ? 0 : id === KIND.town ? paved : 1
      // In patches, thinning out away from the path.
      const patch = chance(Math.floor(x / 5), Math.floor(z / 5), 24)
      if (r3 > grows * Math.max(0.35 + 0.65 * patch, +(k < thick)) || !this.ground.free(x, z, 0)) {
        this.at.setXYZW(i, 0, -1e4, 0, 0)
        continue
      }
      const tall = (0.42 + 0.60 * chance(bed, k, 25) ** 2) * (1 - 0.3 * r2) * (id === KIND.crop ? 1.3 : 1)
      this.at.setXYZW(i, x - this.middle.x, this.ground.terrain.height(x, z) - 0.04, z - this.middle.z, tall)
      this.hue.setXY(i, id === KIND.crop ? 0.75 + 0.25 * patch : 0.55 * patch * r1, chance(bed, k, 26) < 0.10 * patch + 0.02 ? 1 : 0)
    }
    for (const q of [this.at, this.hue]) q.addUpdateRange(from * q.itemSize, this.tufts * q.itemSize)
    this.at.needsUpdate = this.hue.needsUpdate = true
  }

  /** `s`: where on the path the picture is. `feet`: where Dan stands, relative to the rendering origin. */
  update(origin: { x: number; z: number }, s: number, feet: THREE.Vector3, shown: boolean) {
    this.group.visible = shown
    if (!shown) return
    this.group.position.set(this.middle.x - origin.x, 0, this.middle.z - origin.z)
    this.him.value.copy(feet).sub(this.group.position)
    if (this.state !== this.ground.state) {
      this.state = this.ground.state
      this.beds.fill(NaN)
      this.rim = this.middle.edge ? 0 : RIM
    }
    const first = Math.floor(s / BED) - BEHIND
    if (this.rim < RIM) this.skirt(this.rim++)
    const n = this.beds.length
    for (let k = 0, made = 0; k < n && made < 2; k++) {
      // From where he is outwards, the way ahead first.
      const bed = first + ((k + BEHIND) % n)
      const slot = ((bed % n) + n) % n
      if (this.beds[slot] === bed) continue
      this.plant(slot, bed)
      made++
    }
  }
  /** Land comes into place piece by piece: what stands on it is planted again. */
  relay() {
    this.state = ''
  }

  dispose() {
    this.group.removeFromParent()
    for (const m of [this.grass, this.stone]) {
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
    }
  }
}
