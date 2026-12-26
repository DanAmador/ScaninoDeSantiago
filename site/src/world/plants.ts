import * as THREE from 'three'
import type { AMOUNT, Quality } from '../quality'
import { type Ground, KIND, chance } from './ground'
import { U } from './shared'
import type { Box } from './terrain'
import { eyes, grove } from './trees'

/** Woods, hedges and gorse, all with real leaves (trees.ts), fewer and larger ones the further off they stand. Only a small table says
 *  what stands where; every leaf is worked out from it on the graphics card. */
type Ring = (typeof AMOUNT)[Quality]['rings'][number]
export const ROW = 128

function table(ring: Ring) {
  const data = new Float32Array(ROW * Math.ceil((ring.plants * 2) / ROW) * 4)
  const tex = new THREE.DataTexture(data, ROW, data.length / ROW / 4, THREE.RGBAFormat, THREE.FloatType)
  tex.needsUpdate = true
  return { ...ring, data, tex, next: new Float32Array(data.length) }
}
/** What grows at a point of the grid: kind (0 broad tree, 1 tall tree, 2 bush), size in metres and bloom (1 gorse, 2 heather). */
function growing(id: number, x: number, z: number, i: number, j: number, step: number): [number, number, number] | undefined {
  const [a, b] = [chance(i, j, 3), 0.7 + 0.6 * chance(i, j, 4)]
  const patch = chance(Math.floor(x / 90), Math.floor(z / 90), 9)
  const big = step > 20 ? 1.5 : step > 10 ? 1.2 : 1
  if (id === KIND.forest) return a < 0.86 ? (patch < 0.55 ? [1, 15 * b * (1 + (big - 1) * 0.35), 0] : [0, 10.5 * b * big, 0]) : undefined
  if (id === KIND.grass || id === KIND.crop) {
    // Hedges stand on the borders of fields, single trees in the open.
    const [u, v] = [Math.abs(((x + z) / 84) % 1), Math.abs(((z * 2 - x) / 132) % 1)]
    if ((Math.min(u, 1 - u) * 84 < step * 0.55 || Math.min(v, 1 - v) * 66 < step * 0.55) && a < 0.62) return a < 0.2 ? [0, 9 * b * big, 0] : [2, 3.4 * b * big, 0]
    return a > 0.985 ? [0, 9 * big, 0] : undefined
  }
  if (id === KIND.scrub) return a < 0.05 ? [1, 9, 0] : a < 0.6 ? [2, (1.6 + 2.2 * (b - 0.7)) * big, patch < 0.45 ? 1 : patch < 0.75 ? 2 : 0] : undefined
  // Gardens of a village.
  if (id === KIND.town) return a < 0.035 ? [1, 9 * b, 0] : a < 0.15 ? [0, 7 * b, 0] : a < 0.27 ? [2, 2.4 * b, 0] : undefined
  return id === KIND.wetland && a < 0.5 ? [2, 2.2 * big, 0] : undefined
}

export class Plants {
  readonly group = new THREE.Group()
  private rings: (ReturnType<typeof table> & { wood: ReturnType<typeof grove>; n: number })[] = []
  private from = { x: Infinity, z: 0, key: '' }
  private job?: Generator<void, void>
  /** For measuring: how many stand, and the longest piece of work in one frame. */
  readonly stats = { plants: 0, ms: 0 }

  constructor(public ground: Ground, rings: readonly Ring[]) {
    this.rings = rings.map((ring) => {
      const t = table(ring)
      return { ...t, n: 0, wood: grove(t.tex, ROW, ring) }
    })
    for (const r of this.rings) this.group.add(r.wood.group)
  }

  /** Fills the tables anew around the eye, a little in every frame, and shows them all at once. */
  private *plant(x0: number, z0: number, az: number, exag: number): Generator<void, void> {
    const { terrain } = this.ground
    const [ax, az_] = [-Math.sin(az), -Math.cos(az)]
    let all = 0
    for (const r of this.rings) {
      const found: [number, number, number][] = []
      const [i0, i1, j0, j1] = [x0 - r.far, x0 + r.far, z0 - r.far, z0 + r.far].map((v) => Math.floor(v / r.step))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const [x, z] = [(i + 0.5) * r.step - x0, (j + 0.5) * r.step - z0]
        const d = Math.hypot(x, z)
        // Only what lies ahead, and a little behind.
        if (d < r.far && d > r.near * 0.6 && x * ax + z * az_ > d * 0.35 - 45) found.push([d, i, j])
      }
      yield
      found.sort((a, b) => a[0] - b[0])
      yield
      const to = r.next.fill(0)
      let n = 0
      for (let k = 0; k < found.length && n < r.plants; k++) {
        if (k % 24 === 23) yield
        const [, i, j] = found[k]
        const [x, z] = [(i + 0.15 + 0.7 * chance(i, j, 1)) * r.step, (j + 0.15 + 0.7 * chance(i, j, 2)) * r.step]
        const g = growing(this.ground.kind(x, z), x, z, i, j, r.step)
        if (!g || !this.ground.free(x, z, Math.min(g[1] * 0.3, 5))) continue
        const h = terrain.height(x, z)
        if (h < 0.6 || terrain.wetAt(x, z)) continue
        to.set([x, h * exag - 0.1, z, g[1], g[0], g[2], chance(i, j, 7), 0], n++ * 8)
      }
      r.n = n
      all += n
    }
    for (const r of this.rings) {
      r.data.set(r.next)
      r.tex.needsUpdate = true
      r.wood.count(r.n)
    }
    this.stats.plants = all
  }

  /** The land changes its shape: what stands there goes with it. */
  follow(where?: Box[]) {
    if (this.job) this.late = true
    const { terrain } = this.ground
    for (const r of this.rings) {
      let any = false
      for (let i = 0; i < r.n * 8; i += 8) {
        const [x, z] = [r.data[i], r.data[i + 2]]
        if (where && !where.some((b) => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3])) continue
        r.data[i + 1] = terrain.height(x, z) * U.uExag.value - 0.1
        any = true
      }
      if (any) r.tex.needsUpdate = true
    }
  }
  /** It moved while new ones were being chosen. */
  private late = false

  update(o: { x: number; z: number }, eye: THREE.Vector3, focus: { x: number; z: number; az: number }, shown: boolean) {
    this.group.visible = shown
    if (!shown) return
    const { terrain } = this.ground
    const [x, z] = [eye.x + o.x, eye.z + o.z]
    const key = `${Math.round(focus.az * 4)}|${this.ground.state}|${terrain.version}`
    if (!this.job && (Math.hypot(x - this.from.x, z - this.from.z) > 9 || key !== this.from.key)) {
      this.from = { x, z, key }
      this.job = this.plant(x, z, focus.az, U.uExag.value)
    }
    if (this.job) {
      const t = performance.now()
      while (performance.now() - t < 1.5) if (this.job.next().done) {
        this.job = undefined
        if (this.late) this.follow()
        this.late = false
        break
      }
      this.stats.ms = Math.max(this.stats.ms, performance.now() - t)
    }
    eyes.uOrg.value.set(o.x, 0, o.z)
    eyes.uEye.value.copy(eye)
    eyes.uFoc.value.set(focus.x - o.x, terrain.height(focus.x, focus.z) * U.uExag.value + 1, focus.z - o.z)
  }

  dispose() {
    for (const r of this.rings) {
      r.tex.dispose()
      r.wood.dispose()
    }
    this.group.removeFromParent()
    this.group.clear()
  }
}
