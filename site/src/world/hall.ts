import * as THREE from 'three'
import type { BuildingNode, PlaceNode } from '../journey'
import { U } from './shared'
import type { Spots } from './splats'
import { smooth } from './way'

// From room to room of one building the camera looks down on what lies between them. Until its walls and its roof are drawn, that is one calm, pale floor in the
// outline of the building, and the drawn house of the map makes way for it. It says nothing about where doors or other rooms are.

/** Cells along one side of the picture of its outline. */
const N = 512

export class Hall {
  private of?: BuildingNode
  private spots: Spots = []
  /** How far it lies there, from where the camera is alone: the same forwards and backwards. dist, fx, fz: from how far it looks, and at which spot. */
  static much(b: BuildingNode | undefined, dist: number, fx: number, fz: number) {
    const p = b?.plan
    return p ? smooth(100, 55, dist) * smooth(1.6, 1.1, Math.hypot(fx - p.x, fz - p.z) / p.half) : 0
  }
  /** by: the scan the camera is at or comes to. Gives the spots from which houses go, while there is a floor. */
  update(by: PlaceNode | undefined, v: { fx: number; fz: number; dist: number; ox: number; oz: number }) {
    const b = by?.of
    const k = Hall.much(b, v.dist, v.fx, v.fz)
    U.uHall.value.w = k
    if (!b?.plan || k <= 0) return
    if (this.of !== b) this.draw(b)
    const { x, z, half } = b.plan
    U.uHall.value.set(x - v.ox, z - v.oz, half, k)
    return { x, z, r: 0, on: +(k > 0.3), spots: this.spots, open: 1, room: true }
  }
  private draw(b: BuildingNode) {
    this.of = b
    const { rings, x, z, half } = b.plan!
    const g = Object.assign(document.createElement('canvas'), { width: N, height: N }).getContext('2d')!
    g.fillRect(0, 0, N, N)
    g.beginPath()
    const at = (v: number) => ((v + half) / (2 * half)) * N
    for (const r of rings) {
      r.forEach(([a, c], i) => (i ? g.lineTo(at(a - x), at(c - z)) : g.moveTo(at(a - x), at(c - z))))
      g.closePath()
    }
    g.fillStyle = '#fff'
    // The courts lie within the outline, and are left out. A little soft at the rim, which is where the terrain draws its line.
    g.filter = `blur(${((0.25 / (2 * half)) * N).toFixed(2)}px)`
    g.fill('evenodd')
    const { data } = g.getImageData(0, 0, N, N)
    this.spots = []
    const step = N / half
    for (let j = step / 2; j < N; j += step) for (let i = step / 2; i < N; i += step) if (data[(Math.floor(j) * N + Math.floor(i)) * 4]) this.spots.push([x - half + (i / N) * 2 * half, z - half + (j / N) * 2 * half, 0])
    const map = new THREE.CanvasTexture(g.canvas)
    map.flipY = false
    map.generateMipmaps = false
    map.minFilter = THREE.LinearFilter
    U.uHallMap.value?.dispose()
    U.uHallMap.value = map
  }
  dispose() {
    U.uHall.value.w = 0
    U.uHallMap.value?.dispose()
    U.uHallMap.value = null
  }
}
