import type { World } from '../journey'
import type { Splats } from './splats'
import type { Terrain } from './terrain'
import type { Towns } from './towns'

/** Repeatable chance: the same spot always grows the same plant. */
export const chance = (x: number, z: number, k = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(k, 1274126177)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** The mapped ground types, see landcover.json. */
export const KIND = { none: 0, forest: 1, crop: 2, grass: 3, scrub: 4, sand: 5, rock: 6, wetland: 7, town: 8, water: 9 } as const

/** What is where near the path, and whether something can grow there. */
export class Ground {
  private road = new Set<number>()
  constructor(world: World, readonly terrain: Terrain, private towns: Towns, private splats: Splats, from: number, to: number) {
    const { route } = world
    for (let s = from; s < to; s += 2) {
      const p = route.at(s)
      this.road.add(this.cell(p.x, p.z, 4))
    }
  }
  private cell = (x: number, z: number, g: number) => Math.floor(x / g + 100000) * 262144 + Math.floor(z / g + 100000)

  /** Type of ground, with bent borders like those that are drawn. */
  kind(x: number, z: number) {
    const [i, j] = [Math.floor(x / 9), Math.floor(z / 9)]
    return this.terrain.kindAt(x + (chance(i, j, 5) - 0.5) * 30, z + (chance(i, j, 6) - 0.5) * 30)
  }
  /** Changes when something else stands there than before. */
  get state() {
    return `${this.towns.version}|${[...this.splats.live.values()].map((l) => (l.raw || !l.foot.metric ? l.place.id : '') + (l.wide ? (l.grown > 0.5 ? '+' : '-') : '')).join()}`
  }
  /** Grass that stands on the surroundings of a phone scan. They come only when the camera is there: until then it grows on them. `luck` as below. */
  lent = (x: number, z: number, luck: number) => [...this.splats.live.values()].some((l) => l.wide && this.splats.covers(l, x, z) > 0.02 + 0.33 * luck)
  /** Nothing grows on the path, in a house, or where a scan has its own ground. `r`: room it needs, 0 for grass, which alone may grow in the gaps of a scan. `luck`, 0 to 1: how far into the soft edge of a scan
   *  it dares, so that grass thins out there and does not end in a line. own: only the ground of its subject counts, not that of its surroundings. */
  free(x: number, z: number, r: number, luck = 0.2, own = false) {
    for (const [a, b] of r > 1 ? [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] : [[0, 0]]) if (this.road.has(this.cell(x + a, z + b, 4)) || this.towns.built(x + a, z + b)) return false
    for (const l of this.splats.live.values()) {
      if (l.wide && !own) {
        // What stands in the land leaves the ground of the scan with its crown as well.
        const c = r > 1 ? r * 0.8 : 0
        for (const [a, b] of c ? [[0, 0], [c, 0], [-c, 0], [0, c], [0, -c]] : [[0, 0]]) if (this.splats.covers(l, x + a, z + b) > 0.02 + 0.33 * luck || (r > 0 && this.splats.holds(l, x + a, z + b))) return false
        continue
      }
      const [dx, dz] = [x - l.place.x - l.piece.x, z - l.place.z - l.piece.z]
      if (!l.foot.metric && Math.hypot(dx, dz) < l.piece.edge * (l.wide ? 1 - 0.2 * luck : 0.66) + (r > 1 ? 2.5 : 0)) return false
      const m = l.fx.mask.value.image as { data?: Uint8Array; width: number }
      if (!l.foot.metric || !l.raw || !m.data) continue
      const n = m.width
      const i = Math.floor((x - l.place.x) / 4 + n / 2)
      const j = Math.floor((z - l.place.z) / 4 + n / 2)
      if (i >= 0 && j >= 0 && i < n && j < n && m.data[(j * n + i) * 4 + 3] > 30 + 60 * luck) return false
    }
    return true
  }
}
