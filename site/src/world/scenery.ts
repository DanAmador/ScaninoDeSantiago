import * as THREE from 'three'
import { FIGURE, PHONE } from '../config'
import type { World } from '../journey'
import { AMOUNT, heed, quality, useQuality } from '../quality'
import { Ground } from './ground'
import { Plants, ROW } from './plants'
import type { Rig } from './rig'
import { near } from './shared'
import { later } from '../net'
import { get } from '../store'
import type { Splats } from './splats'
import type { Box, Terrain } from './terrain'
import { eyes, grove } from './trees'
import type { Towns } from './towns'
import type { Verge } from './tsl'
import { Companion } from './walker/companion'
import { type Stop, smooth } from './way'

/** Metres of path before and after a scan along which something grows, and how much earlier it is fetched and planted. */
const LEAD = 1100
const EARLY = 1500
/** Metres between which the light on the path goes out. */
const SEEN = [600, 200]

/** What makes one place out of land and scan where the camera comes down: Dan himself, the plants around him, the grass
 *  at the edge of the path and at the rim of the scan. High above the land nothing of it is drawn. */
export class Scenery {
  readonly companion = new Companion()
  plants?: Plants
  verge?: Verge
  private at?: Stop['p']
  private ground?: Ground
  private asked = false
  private rim?: object
  private stop: () => void
  /** A tree of nothing, kept so that its shader stays prepared. */
  private sample = grove(new THREE.DataTexture(new Float32Array(8), 2, 1, THREE.RGBAFormat, THREE.FloatType), ROW, { plants: 1, leaves: 1, near: 0, far: 1 })

  constructor(private world: World, private terrain: Terrain, private towns: Towns, private splats: Splats, private gl: THREE.WebGLRenderer) {
    // Around every scan the ground types and the houses stay readable.
    const stops = world.stops.filter((p) => p.splat)
    terrain.keep = stops.map((p) => ({ x: p.x, z: p.z, half: 2000 }))
    towns.keep = stops.map((p) => ({ x: p.x, z: p.z, half: PHONE ? 450 : 900 }))
    this.stop = useQuality.subscribe(() => this.clear())
  }

  /** The figure is small and drawn with the other shaders, so it can be prepared with them. */
  samples = () => {
    if (!FIGURE) return [this.sample.group]
    this.companion.group.visible = true
    return [this.companion.group, this.sample.group]
  }

  private async fetchVerge(scene: THREE.Scene, camera: THREE.Camera) {
    this.asked = true
    const kind = quality()
    try {
      const { Verge, allowNodes } = await import('./tsl')
      allowNodes(this.gl)
      const verge = new Verge(this.world, AMOUNT[kind].tufts)
      await this.gl.compileAsync(verge.group, camera, scene)
      if (kind !== quality()) return verge.dispose()
      this.verge = verge
      this.dress()
      scene.add(verge.group)
    } catch (e) {
      console.warn('no grass', e)
      // Asked again in a while: a phone on the way loses its line now and then.
      void later(15000).then(() => kind === quality() && (this.asked = false))
    }
  }
  private clear() {
    this.plants?.dispose()
    this.verge?.dispose()
    this.plants = this.verge = undefined
    this.asked = false
  }
  /** Brings the grass to the scan that is near now. */
  private dress() {
    const p = this.at
    if (!p || !this.ground || !this.verge) return
    const { x, z, edge } = this.splats.pieceOf(p)
    this.rim = this.splats.live.get(p.id)?.wide
    const metric = this.splats.foot(p).metric
    this.verge.settle(this.ground, { x: p.x + x, z: p.z + z, edge: metric ? 0 : edge, ring: this.splats.live.get(p.id)?.wide?.r }, [p.pass - 60, p.pass + 48])
  }
  private move(p: Stop['p']) {
    this.at = p
    this.ground = new Ground(this.world, this.terrain, this.towns, this.splats, p.pass - LEAD - EARLY, p.pass + LEAD + EARLY)
    if (this.plants) this.plants.ground = this.ground
    this.dress()
  }

  /** The studio shows a scan without the land: no plants either. */
  bare = false
  update(dt: number, scene: THREE.Scene, camera: THREE.Camera, rig: Rig, origin: { x: number; z: number }) {
    const { terrain, companion } = this
    const height = (x: number, z: number) => terrain.height(x, z)
    // The nearest scan along the path.
    const v = rig.stops.reduce((a, b) => (Math.abs(b.s - rig.s) < Math.abs(a.s - rig.s) ? b : a))
    const { seat } = v
    const wide = this.splats.live.get(v.p.id)?.wide
    // It is asked for again once its rim is known.
    if (this.at === v.p && this.rim !== wide) this.dress()
    if (FIGURE) {
      companion.update(dt, { ...rig.way.walker(rig.u, rig.now), place: v.p, seat, firm: this.splats.live.get(v.p.id)?.rim?.firm }, origin, camera.position, height, seat ? rig.base(v.p) : 0, !rig.moving, this.covers(camera.position, rig, origin))
      // Where the drone filmed him he is in the scan as well. There is only one of him.
      this.splats.sit(v.p.id, seat ? 1 - companion.shown : 1)
      if (wide) this.splats.guest(v.p.id, v.spot.x, v.spot.z, 1 - companion.shown * rig.near)
    } else companion.feet.set(rig.pose.x - origin.x, 0, rig.pose.z - origin.z)
    this.near = smooth(SEEN[0], SEEN[1], rig.pose.dist)
    near.walk = rig.near

    const [far, dist] = [Math.abs(v.s - rig.s), rig.pose.dist]
    // Metres of path as the ground of this scan counts them: in a visit the walk stands behind the end of its day.
    const s = rig.s - v.p.s + v.p.pass
    if (far > LEAD + EARLY || dist > 4500 || rig.pose.lift > 1e4 || this.bare) {
      this.plants?.update(origin, camera.position, rig.pose, false)
      this.verge?.update(origin, s, companion.feet, camera.position, false)
      return
    }
    if (this.at !== v.p) this.move(v.p)
    if (!this.plants) {
      this.plants = new Plants(this.ground!, AMOUNT[quality()].rings)
      this.splats.group.add(this.plants.group)
    }
    if (!this.asked) void this.fetchVerge(scene, camera)
    this.plants.update(origin, camera.position, rig.pose, dist < 1700 && rig.room < 0.4)
    const l = this.splats.live.get(v.p.id)
    this.verge?.update(origin, s, companion.feet, camera.position, dist < 75 && rig.room < 0.4, l?.wide ? l.fx.grow.value * l.piece.edge : 0)
    eyes.uShy.value.set(v.p.x + (l?.piece.x ?? 0) - origin.x, v.p.z + (l?.piece.z ?? 0) - origin.z, l?.wide?.mean ?? 0, l?.wide ? l.wide.wood * l.open * smooth(0, 0.5, l.fx.t.value) : 0)
    if (rig.near > 0.5) heed(dt)
  }
  /** Dan stands between the eye and what somebody looks at closely. */
  private covers(eye: THREE.Vector3, { pose }: Rig, origin: { x: number; z: number }) {
    if (get().mode !== 'place') return false
    const { feet } = this.companion
    const [dx, dz] = [pose.x - origin.x - eye.x, pose.z - origin.z - eye.z]
    const l = Math.hypot(dx, dz) || 1
    const [x, z] = [feet.x - eye.x, feet.z - eye.z]
    const along = (x * dx + z * dz) / l
    return along > -0.5 && along < l && Math.abs(x * dz - z * dx) / l < 0.5 + 0.22 * Math.max(0, along)
  }
  /** The land has changed its shape. */
  relay(where?: Box[], moving = false) {
    if (where) this.plants?.follow(where)
    if (where) this.verge?.follow(where)
    if (!moving) this.verge?.relay()
  }
  /** A light on the path shows from afar where the walk is. Close by the picture itself does. */
  private near = 0
  get light() {
    return 1 - (FIGURE ? smooth(0.1, 0.6, this.companion.shown) : this.near)
  }
  dispose() {
    this.stop()
    this.clear()
    this.companion.dispose()
    this.sample.dispose()
  }
}
