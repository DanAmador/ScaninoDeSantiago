// Moves the camera through the whole walk, and gives back every position. Built twice by settings.mjs: from the old source and the new one.
import * as THREE from 'three'
import { loadWorld } from 'site/src/journey'
import { get, set } from 'site/src/store'
import { Rig } from 'site/src/world/rig'
import { blockOf, footed, levelOf, openOf, outOf, seated } from 'site/src/world/block'
import { U } from 'site/src/world/shared'
import { footing, risen } from 'site/src/world/splats'
import { pieceOf } from 'site/src/world/shapes'
import { shownOf } from 'site/src/world/wide'
import { Terrain } from 'site/src/world/terrain'
import { Towns } from 'site/src/world/towns'

const ground = (x: number, z: number) => 60 + 40 * Math.sin(x / 700) * Math.cos(z / 900)
/** The floors of the buildings with several rooms, as hall.ts lays them. */
export function floors(world: any, land: (x: number, z: number) => number, height = land) {
  const all = world.buildings.flatMap((b: any) => b.rooms.map(blockOf).find(Boolean) ?? []).map((k: any) => ({ k, y: levelOf(k, land), spots: Array.from({ length: 14400 }, (_, i) => [k.x - k.half + (((i % 120) + 0.5) / 60) * k.half, k.z - k.half + ((Math.floor(i / 120) + 0.5) / 60) * k.half, 0]).filter(([x, z]) => outOf(k, x, z) <= 0) }))
  return {
    seat: (p: any) => { const k = blockOf(p); return k && seated(p, all.find((q: any) => q.k === k).y) },
    foot: (x: number, z: number) => { const q = all.find(({ k }: any) => outOf(k, x, z) < 6); return q ? footed(q.k, x, z, height(x, z), q.y) : height(x, z) },
    covers: (x: number, z: number) => all.some(({ k }: any) => outOf(k, x, z) < 1),
    /** The houses of the map on its ground make way by exactly where the camera is, see hall.ts. */
    open: (towns: any, eye: any, full: (p: any) => number) => {
      for (const { k, y, spots } of all) towns.open(k.b.id, spots, 1, openOf(k, [eye.x - k.x, eye.y - y, eye.z - k.z], full(k.rooms[0])).roof)
    },
  }
}
export async function make(change?: (w: any) => void, aspect = 1.75, portraitReady = true) {
  const world = await loadWorld()
  change?.(world)
  set({ mode: 'overview', playing: false, active: undefined, ready: portraitReady, failed: {}, waiting: undefined })
  const rig = new Rig(world)
  const feet = new Map<string, any>()
  rig.foot = (p) => feet.get(p.id) ?? (feet.set(p.id, footing(p, p.splat && world.info[p.splat.url])), feet.get(p.id))
  rig.formed = () => 1
  const { seat, foot } = floors(world, ground)
  rig.base = (p) => seat(p) ?? ground(p.x, p.z) + 1.5
  const camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 1e6)
  const origin = { x: 0, z: 0 }
  const step = (dt = 1 / 20) => {
    rig.update(dt, camera, foot, () => 1, origin)
    return [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov, rig.near, rig.room, rig.u]
  }
  return { world, rig, camera, step, get, set, ground, U }
}
/** The walk by itself, then somebody pressing everything there is, by a fixed row of random numbers. */
export async function tour(aspect: number) {
  const a = await make(undefined, aspect)
  const out: number[][] = []
  a.rig.togglePlay()
  for (let i = 0; i < 60000 && a.get().playing; i++) out.push(a.step())
  const played = out.length
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const splats = a.world.places.filter((p: any) => p.splat)
  for (let k = 0; k < 400; k++) {
    const p = splats[Math.floor(rnd() * splats.length)]
    const what = Math.floor(rnd() * 9)
    if (what === 0) a.rig.visit(p)
    else if (what === 1) a.rig.enter(p)
    else if (what === 2) a.rig.orbit(rnd() * 4 - 2, rnd() - 0.5)
    else if (what === 3) a.rig.zoom(0.5 + rnd())
    else if (what === 4) a.rig.walk((rnd() - 0.4) * 5000)
    else if (what === 5) { const q = a.rig.neighbour(rnd() < 0.5 ? 1 : -1); if (q) a.rig.visit(q) }
    else if (what === 6) a.rig.leave()
    else if (what === 7) a.rig.pan(rnd() * 90, rnd() * 90, 800, 0.7)
    else a.rig.orbit(rnd() * 0.3, 0.02)
    for (let i = 0; i < 10 + rnd() * 90; i++) out.push(a.step())
  }
  return { played, out }
}

/** The real land with its houses, all of it, for a route in this world. */
export async function land(world: any) {
  const terrain: any = new Terrain(world.terrain)
  await terrain.loadCoarse()
  for (const f of terrain.fine.values()) { await terrain.loadFine(f); f.morph = 1 }
  const towns: any = new Towns(terrain)
  towns.tint = () => {}
  await towns.load()
  towns.keep = world.stops.map((p: any) => ({ x: p.x, z: p.z, half: 900 }))
  for (const b of towns.blocks) {
    const m = towns.meta.block
    if (!towns.keep.some((k: any) => Math.hypot((b.bx + 0.5) * m - k.x, (b.bz + 0.5) * m - k.z) < 900 + m)) continue
    await towns.fetch(b)
    while (towns.job && !towns.job.next().done);
    towns.job = undefined; towns.busy = false
  }
  return { terrain, towns, height: (x: number, z: number) => terrain.height(x, z) }
}
/** The camera on that land. */
export async function real(world: any, on: any, aspect = 1.75) {
  set({ mode: 'path', playing: false, active: undefined, ready: true, failed: {}, waiting: undefined })
  const rig: any = new Rig(world)
  const feet = new Map<string, any>()
  rig.foot = (p: any) => feet.get(p.id) ?? (feet.set(p.id, footing(p, p.splat && world.info[p.splat.url])), feet.get(p.id))
  rig.formed = () => 1
  const { seat, foot, covers, open } = floors(world, (x, z) => on.terrain.survey(x, z), on.height)
  const height = foot
  rig.base = (p: any) => seat(p) ?? on.height(p.x, p.z) + (p.scene?.shift?.up ?? 0)
  rig.roof = (x: number, z: number) => (covers(x, z) ? -1e4 : on.towns.top(x, z))
  rig.part = (...sight: any[]) => (on.towns as any).part([], ...sight)
  const camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 1e6)
  const origin = { x: 0, z: 0 }
  rig.aspect = aspect; rig.ground = height; rig.replan()
  const step = (dt = 1 / 60) => { rig.update(dt, camera, height, () => 1, origin); open(on.towns, camera.position, rig.full); on.towns.step(dt) }
  rig.put(); step(1e-4)
  return { world, rig, camera, step, get, set, height }
}
/** The houses as they are drawn, wall by wall, around the scans: how much of a picture they fill, and how near the eye comes to one. */
export function walls(world: any, on: any, reach = 500) {
  const size = on.towns.meta.block, CELL = 25
  const all: { tri: Float32Array; house: any; box: number[]; half: number }[] = []
  const cells = new Map<string, number[]>()
  for (const b of on.towns.blocks) {
    if (!b.mesh || !b.stands) continue
    const [X, Z] = [b.bx * size, b.bz * size], g = b.mesh.geometry
    const [pos, seat, index] = [g.getAttribute('position'), g.getAttribute('aSeat'), g.index.array]
    // Which triangles belong to which outline: both lie in the order in which they were built.
    let k = 0
    b.stands.forEach((s: any, i: number) => {
      const end = b.stands[i + 1]?.from ?? pos.count
      const first = k
      while (k < index.length && index[k] < end) k += 3
      const [x, z] = [X + (s.box[0] + s.box[2]) / 2, Z + (s.box[1] + s.box[3]) / 2]
      if (!s.house || !world.stops.some((p: any) => Math.hypot(p.x - x, p.z - z) < reach)) return
      const tri = new Float32Array((k - first) * 3)
      for (let j = first; j < k; j++) { const v = index[j], o = (j - first) * 3; tri[o] = X + pos.getX(v); tri[o + 1] = (seat.getZ(v) % 32768) / 8 + pos.getY(v); tri[o + 2] = Z + pos.getZ(v) }
      const box = [X + s.box[0], Z + s.box[1], X + s.box[2], Z + s.box[3]], n = all.push({ tri, house: s.house, box, half: (s.box[2] - s.box[0] + s.box[3] - s.box[1]) / 4 }) - 1
      for (let a = Math.floor(box[0] / CELL); a <= box[2] / CELL; a++) for (let c = Math.floor(box[1] / CELL); c <= box[3] / CELL; c++) { const at = a + ',' + c; cells.has(at) ? cells.get(at)!.push(n) : cells.set(at, [n]) }
    })
  }
  const ray = new THREE.Ray(), [A, B, C, hit] = Array.from({ length: 4 }, () => new THREE.Vector3())
  /** drawn: is this house there now. far: metres. Gives the share of the picture that houses nearer than that fill, and metres from the eye to the nearest wall. */
  return (camera: any, far: number, drawn: (h: any) => boolean) => {
    const e = camera.position, seen = new Set<number>()
    for (let a = Math.floor((e.x - far) / CELL); a <= (e.x + far) / CELL; a++) for (let c = Math.floor((e.z - far) / CELL); c <= (e.z + far) / CELL; c++) for (const n of cells.get(a + ',' + c) ?? []) seen.add(n)
    const near = [...seen].filter((n) => drawn(all[n].house))
    if (!near.length) return { share: 0, gap: far, who: undefined }
    let gap = far, who: any
    const tri = new THREE.Triangle()
    for (const n of near) {
      const { tri: t, box } = all[n]
      if (Math.hypot(Math.max(0, box[0] - e.x, e.x - box[2]), Math.max(0, box[1] - e.z, e.z - box[3])) > gap) continue
      for (let k = 0; k < t.length; k += 9) { tri.a.fromArray(t, k); tri.b.fromArray(t, k + 3); tri.c.fromArray(t, k + 6); const d = tri.closestPointToPoint(e, hit).distanceTo(e); if (d < gap) { gap = d; who = all[n].house } }
    }
    let filled = 0
    const [U, V] = [7, 9]
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
      const d = new THREE.Vector3(((i + 0.5) / U) * 2 - 1, ((j + 0.5) / V) * 2 - 1, 0.5).unproject(camera).sub(e).normalize()
      ray.set(e, d)
      out: for (const n of near) for (let k = 0, t = all[n].tri; k < t.length; k += 9) if (ray.intersectTriangle(A.fromArray(t, k), B.fromArray(t, k + 3), C.fromArray(t, k + 6), false, hit) && hit.distanceTo(e) < far) { filled++; break out }
    }
    return { share: filled / (U * V), gap, who }
  }
}
/** The ground of the scans near the camera, from which houses make way as splats.ts tells it: spots for those shown with their surroundings, round ones else. */
export function grounds(world: any, rig: any) {
  const known = new Map<string, any>()
  const of = (p: any) => {
    const info = world.info[p.splat.url], piece = pieceOf(p, info), wide = shownOf(p, info), [x, z] = [p.x + piece.x, p.z + piece.z], spots: number[][] = []
    if (wide) for (let a = -wide.most; a <= wide.most; a += 2) for (let b = -wide.most; b <= wide.most; b += 2) { const d = Math.hypot(a, b); if (d <= wide.most && (d < piece.edge || d < 0.85 * wide.r(Math.atan2(a, b)))) spots.push([x + a, z + b, Math.max(0, (d - piece.edge) / Math.max(1.25 * wide.most - piece.edge, 0.1))]) }
    return { p, x, z, r: piece.edge, spots: wide && spots, room: p.scene?.setting === 'indoor', air: p.id.startsWith('drone') }
  }
  return () => world.stops.filter((p: any) => Math.abs(p.x - rig.pose.x) + Math.abs(p.z - rig.pose.z) < 3000).map((p: any) => {
    const g = known.get(p.id) ?? (known.set(p.id, of(p)), known.get(p.id))
    const up = risen(rig.full(p), rig.pose.dist, Math.hypot(p.x - rig.pose.x, p.z - rig.pose.z))
    return { ...g, r: g.spots ? 0 : g.r, on: +(up > 0.1), open: rig.now.by?.p === p ? rig.open : 0 }
  })
}
export { loadWorld, THREE }
