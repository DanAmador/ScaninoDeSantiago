// Stands every scan on the real land, with its houses, plants, grass and path, and measures how far each of them is from the land that is drawn
// there. The drawn land is worked out from what the graphics card gets: corners, heights and the rules by which a piece is left out.
import * as THREE from 'three'
import { type World, loadWorld } from 'site/src/journey'
import { DATA_BASE } from 'site/src/config'
import { file } from 'site/src/net'
import { AMOUNT } from 'site/src/quality'
import { get, set } from 'site/src/store'
import { Ground } from 'site/src/world/ground'
import { inflate } from 'site/src/world/inflate'
import { PathRibbon } from 'site/src/world/path'
import { Plants } from 'site/src/world/plants'
import { U } from 'site/src/world/shared'
import { Splats } from 'site/src/world/splats'
import { Terrain } from 'site/src/world/terrain'
import { Towns } from 'site/src/world/towns'
import { Verge } from 'site/src/world/tsl/verge'
import { shownOf } from 'site/src/world/wide'
import { waters } from 'site/src/world/water/waters'

const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** The shoreline as the shader reads it: `lod` 0 or 6 (squares of 64 cells). */
function coastAt(terrain: any, lod: number, x: number, z: number) {
  const box = terrain.coastBox.value, t = terrain.coast.value
  const n = t.image.width, k = 2 ** lod, m = n / k
  t.small ??= {}
  const g = t.small[lod] ??= (() => {
    const out = new Float64Array(m * m)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[Math.floor(j / k) * m + Math.floor(i / k)] += t.image.data[(j * n + i) * 2] / 255 / k / k
    return out
  })()
  const [u, v] = [((x - box.x) / box.z) * m - 0.5, ((z - box.y) / box.z) * m - 0.5]
  const [i, j] = [Math.floor(u), Math.floor(v)]
  const at = (a: number, b: number) => g[Math.min(m - 1, Math.max(0, b)) * m + Math.min(m - 1, Math.max(0, a))]
  const [f, h] = [u - i, v - j]
  return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - h) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * h
}
function sunk(terrain: any, x: number, z: number, h: number, on: number) {
  const box = terrain.coastBox.value, [q, r] = [(x - box.x) / box.z, (z - box.y) / box.z]
  if (!(on > 0 && h > 0 && h < 60 && Math.min(q, r) > 0.03 && Math.max(q, r) < 0.97)) return h
  const v = (coastAt(terrain, 0, x, z) * 255 - 128) / 127
  const off = Math.sign(v) * v * v * 400, open = on * Math.max(step(0.22, 0.34, coastAt(terrain, 6, x, z)), 1 - step(8, 14, h))
  return h + (Math.min(h, Math.max(0, -off - 6) + 200 * (1 - step(-70, -45, off))) - h) * open
}
/** The vertex shader of terrain.ts: height of corner k of a piece of land. */
function corner(terrain: any, mesh: any, k: number, own: number) {
  const g = mesh.geometry, u = mesh.material.uniforms, a = (n: string) => g.getAttribute(n)?.array
  const [H, C, W, L] = [a('aH'), a('aC'), a('aW'), a('aL')]
  const box = terrain.coastBox.value
  // Before the lowering went into the heights there was no aL: then the shader did it for all land.
  const [c, to] = [C[k], H[k] + (L ? L[k] * (u.uLow?.value ?? 0) : 0)]
  if (L) {
    // The coarse land under finer land that is still coming in is lowered on the graphics card.
    const p = a('position'), [x, z] = [mesh.position.x + p[k * 3], mesh.position.z + p[k * 3 + 2]]
    const low = u.uFine.value < 1.5 && own < 1 ? sunk(terrain, x, z, c, Math.min(1, box.w * 2)) : c
    return Math.max(0, low + (to - low) * own)
  }
  let h = c + (to - c) * own
  const pos = a('position')
  const [x, z] = [mesh.position.x + pos[k * 3], mesh.position.z + pos[k * 3 + 2]]
  const [q, r] = [(x - box.x) / box.z, (z - box.y) / box.z]
  if (box.w > 0 && h > 0 && h < 60 && Math.min(q, r) > 0.03 && Math.max(q, r) < 0.97) {
    const v = (coastAt(terrain, 0, x, z) * 255 - 128) / 127
    const off = Math.sign(v) * v * v * 400, open = box.w * Math.max(step(0.22, 0.34, coastAt(terrain, 6, x, z)), 1 - step(8, 14, h))
    const low = Math.min(h, Math.max(0, -off - 6) + 200 * (1 - step(-70, -45, off)))
    h += (low - h) * open * (1 - (u.uFine.value > 1.5 ? W[k] * own : 0))
  }
  return Math.max(h, 0)
}
/** The same shader: the weight of a corner of a block, 0 to 1 across it, from those of the nine blocks around. */
function share(m: number[], x: number, z: number) {
  let w = 1
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const d = i === 1 && j === 1 ? 0 : Math.max(i === 0 ? x : i === 1 ? 0 : 1 - x, j === 0 ? z : j === 1 ? 0 : 1 - z)
    w = Math.min(w, m[j * 3 + i] + (1 - m[j * 3 + i]) * step(0, 0.25, d))
  }
  return w
}
/** Every piece of land that the graphics card draws at a point relative to the drawing origin, by the rules of terrain.ts: a square, or 'map' for the land
 *  between them. Its height only where somebody asks for it. */
export function layers(terrain: any, x: number, z: number, o: { x: number; z: number }) {
  const cuts = U.uCut.value
  const over = (mesh: any, w: (u: number, v: number) => number, size: number, n: number) => {
    const [u, v] = [((x - mesh.position.x) / size) * n, ((z - mesh.position.z) / size) * n]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    if (i < 0 || j < 0 || i >= n || j >= n) return
    const [a, b, k] = [u - i, v - j, j * (n + 1) + i]
    const h = (q: number) => corner(terrain, mesh, q, w((q % (n + 1)) / n, Math.floor(q / (n + 1)) / n))
    return () => a + b > 1 ? h(k + n + 2) + (1 - a) * (h(k + n + 1) - h(k + n + 2)) + (1 - b) * (h(k + 1) - h(k + n + 2)) : h(k) + a * (h(k + 1) - h(k)) + b * (h(k + n + 1) - h(k))
  }
  const out = new Map<string, () => number>()
  const far = (c: any) => Math.max(Math.abs(x - c.x), Math.abs(z - c.y)) / c.z
  for (const [id, p] of terrain.patches) {
    if (!p.mesh.visible) continue
    const self = p.mesh.material.uniforms.uSelf.value
    if (cuts.some((c: any, k: number) => k > self && c.w > 0.5 && far(c) < 1)) continue
    const h = over(p.mesh, () => p.form, p.half * 2, p.n)
    if (h) out.set(id, h)
  }
  if (cuts.some((c: any) => c.w > 0.5 && far(c) < 1)) return out
  const L = terrain.meta.fine
  const f = terrain.fine.get(Math.floor((x + o.x) / L.size) + ',' + Math.floor((z + o.z) / L.size))
  const h = f?.mesh && over(f.mesh, (u, v) => share(f.mesh.material.uniforms.uMorph.value, u, v), L.size, L.n)
  if (h) out.set('map', h)
  return out
}
/** The land that is on the screen at a point relative to the drawing origin. */
export function drawn(terrain: any, x: number, z: number, o: { x: number; z: number }) {
  let top: number | undefined
  for (const h of layers(terrain, x, z, o).values()) top = Math.max(top ?? -1e9, h())
  return top
}

/** Can one look between two pieces of land? Follows lines across all squares, from north to south and from west to east. Where another piece takes over, the
 *  open air above has to be shut off from the hollow under the land: by one surface that goes on, or by two that cross. If not, the width of the
 *  opening is the hole. step: how far the land that is seen jumps where one takes over. bare: spots where nothing at all is drawn. */
export function seams(terrain: any, o: { x: number; z: number }, { every = 5, fine = 0.2 } = {}) {
  const out = { spots: 0, bare: 0, hole: 0, holes: 0, at: [0, 0], step: 0, stepAt: [0, 0], steps: [] as number[] }
  const all = [...terrain.patches.values()].filter((p: any) => p.mesh.visible)
  if (!all.length) return out
  const edge = (k: 'x' | 'z', s: number) => s * Math.max(...all.map((p: any) => s * (p[k] - o[k]) + p.half + 3 * p.step))
  type Row = { t: number; ids: string[]; h: Map<string, number> }
  for (const flip of [false, true]) {
    const [a, b] = flip ? (['z', 'x'] as const) : (['x', 'z'] as const)
    const at = (t: number, s: number) => (flip ? [s, t] : [t, s]) as [number, number]
    for (let s = edge(b, -1) + 0.37; s < edge(b, 1); s += every) {
      let row: Row[] = []
      const shut = () => {
        if (row.length < 2 || new Set(row.flatMap((r) => r.ids)).size < 2) return void (row = [])
        // The openings between the surfaces, from below upwards, and the widest way from the open air into each.
        const holes = row.map((r) => Array.from({ length: r.ids.length + 1 }, (_, k) => (k === r.ids.length ? Infinity : 0)))
        const lo = (r: Row, k: number) => (k ? r.h.get(r.ids[k - 1])! : -1e9), hi = (r: Row, k: number) => (k < r.ids.length ? r.h.get(r.ids[k])! : 1e9)
        const pass = (i: number, j: number) => {
          const [p, q] = [row[i], row[j]]
          let more = false
          holes[i].forEach((from, k) => {
            if (!from) return
            holes[j].forEach((had, m) => {
              // Both on the same side of every surface that goes on from one spot to the next.
              if (p.ids.some((id, n) => { const e = q.ids.indexOf(id); return e >= 0 && n < k !== e < m })) return
              const wide = Math.min(from, Math.min(hi(p, k), hi(q, m)) - Math.max(lo(p, k), lo(q, m)))
              if (wide > had + 1e-6 && wide > 0.002) { holes[j][m] = wide; more = true }
            })
          })
          return more
        }
        for (let again = true; again; ) {
          again = false
          for (let i = 1; i < row.length; i++) again = pass(i - 1, i) || again
          for (let i = row.length - 1; i > 0; i--) again = pass(i, i - 1) || again
        }
        const worst = Math.max(...holes.map((h) => h[0])), i = holes.findIndex((h) => h[0] === worst)
        out.spots++
        if (worst > 0.002) out.holes++
        if (worst > out.hole) { out.hole = worst; out.at = at(row[i].t, s) }
        for (let i = 1; i < row.length; i++) {
          const [p, q] = [row[i - 1], row[i]]
          if (p.ids.join() === q.ids.join() || q.t - p.t > 1e-3) continue
          // What one sees is the upper one of what is drawn.
          const d = Math.abs(p.h.get(p.ids.at(-1)!)! - q.h.get(q.ids.at(-1)!)!)
          out.steps.push(d)
          if (d > out.step) { out.step = d; out.stepAt = at(q.t, s) }
        }
        row = []
      }
      let was: string | undefined, last: Row | undefined
      const spot = (t: number): [string, () => Row] => {
        const l = layers(terrain, ...at(t, s), o), ids = [...l.keys()]
        return [ids.sort().join(), () => { const h = new Map([...l].map(([id, f]) => [id, f()])); return { t, ids: ids.sort((p, q) => h.get(p)! - h.get(q)!), h } }]
      }
      for (let t = edge(a, -1); t < edge(a, 1); t += fine) {
        let [now, full] = spot(t)
        if (!now) { out.bare++; if (out.hole < 1e3) { out.hole = 1e3; out.at = at(t, s) } }
        if (was !== undefined && now !== was) {
          // Exactly where it changes, to a tenth of a millimetre.
          let [p, q] = [t - fine, t]
          let [before, after] = [spot(p), spot(q)]
          while (q - p > 1e-4) { const m = (p + q) / 2, c = spot(m); if (c[0] === was) { p = m; before = c } else { q = m; after = c } }
          row.push(before[1](), after[1]())
        } else if (now.includes(',')) row.push(full())
        else if (row.length) { shut() }
        was = now
      }
      shut()
    }
  }
  out.steps.sort((p, q) => p - q)
  return out
}

export async function prepare() {
  const world: World = await loadWorld()
  set({ mode: 'path', ready: true, failed: {}, active: undefined })
  await waters.ready
  const terrain: any = new Terrain(world.terrain)
  await terrain.loadCoarse()
  await terrain.loadCoast()
  const ribbon: any = new PathRibbon(world.route, terrain, world.places.filter((p) => p.splat))
  const splats: any = new Splats({} as any, terrain, world.places, world.info)
  const towns: any = new Towns(terrain)
  towns.tint = () => {}
  await towns.load()
  const stops = world.places.filter((p) => p.splat)
  terrain.keep = stops.map((p) => ({ x: p.x, z: p.z, half: 2000 }))
  towns.keep = stops.map((p) => ({ x: p.x, z: p.z, half: 900 }))
  return { world, terrain, ribbon, splats, towns, stops }
}
type Kit = Awaited<ReturnType<typeof prepare>>

/** The height of the land at every spot where a scan covers all of it with its own ground: at its rim that runs out into what lies there. */
export function under({ terrain, splats, world }: Kit, id: string) {
  const l = splats.live.get(id), m = l.rim ? { ...l.rim, data: l.rim.walk } : { x: l.place.x, z: l.place.z, ...world.info[l.place.splat.url].patch, data: l.plan }
  const out: number[] = []
  for (let j = 0; j < m.n; j++) for (let i = 0; i < m.n; i++) if (m.data[(j * m.n + i) * 4 + 3] > 250) out.push(terrain.height(m.x + (i + 0.5 - m.n / 2) * m.cell, m.z + (j + 0.5 - m.n / 2) * m.cell))
  return out
}
/** How many spots two drone scans both cover with what visitors see of them, as a share of the smaller one, and whether one of them steps aside for that. */
export function shared({ splats, world }: Kit, a: string, b: string) {
  const [l, m] = [a, b].map((id) => splats.live.get(id)), size = (l: any) => world.info[l.place.splat.url].patch
  const [p, q] = [size(l), size(m)]
  let [both, mine, other] = [0, 0, 0]
  for (let k = 3; k < q.n * q.n * 4; k += 4) other += +(m.plan[k] > 128)
  for (let j = 0; j < p.n; j++) for (let i = 0; i < p.n; i++) {
    if (l.plan[(j * p.n + i) * 4 + 3] <= 128) continue
    mine++
    const [e, f] = [(['x', i, p.n]), (['z', j, p.n])].map(([k, c, n]: any) => Math.floor((l.place[k] + (c + 0.5 - n / 2) * p.cell - m.place[k]) / q.cell + q.n / 2))
    if (e >= 0 && f >= 0 && e < q.n && f < q.n && m.plan[(f * q.n + e) * 4 + 3] > 128) both++
  }
  return { share: both / Math.max(1, Math.min(mine, other)), aside: splats.over(l, m) || splats.over(m, l) }
}
/** Every scan with a square of land of its own, all pairs whose squares overlap, and all threes of which each overlaps with each: more are never here at once. */
export function squares({ world, splats, stops }: Kit): any[][] {
  const all = stops.flatMap((p) => {
    const info: any = world.info[p.splat!.url], foot = splats.foot(p)
    if (foot.metric && info?.patch) return [{ p, x: p.x, z: p.z, half: (info.patch.n * info.patch.cell) / 2 }]
    if (foot.metric || !info?.around || !shownOf(p, info)) return []
    const { size, at } = splats.square(p, info.around)
    return [{ p, x: p.x + at[0], z: p.z + at[1], half: size / 2 }]
  })
  const meet = (a: any, b: any) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) < a.half + b.half
  const out: any[][] = all.map((a) => [a.p])
  all.forEach((a, i) => all.slice(i + 1).forEach((b, j) => {
    if (!meet(a, b)) return
    out.push([a.p, b.p])
    for (const c of all.slice(i + j + 2)) if (meet(a, c) && meet(b, c)) out.push([a.p, b.p, c.p])
  }))
  return out
}

/** What the page does while the walk comes to a scan, without waiting for pictures. */
export async function stand({ world, terrain, ribbon, splats, towns, stops }: Kit, p: any, { form = 1, close = false, beside, forms = [] }: { form?: number; close?: boolean; /** What stands there with it. Without it: the nearest. */ beside?: any[]; /** How far each of them has come, where that is not all the same. */ forms?: number[] } = {}) {
  const o = { x: p.x, z: p.z }
  let verge: any, plants: any
  /** Milliseconds that everything on a patch takes to move with it, in one picture. */
  const took: number[] = []
  terrain.onChange = (where: any, moving: boolean) => {
    const t = performance.now()
    ribbon.drape(where)
    towns.reseat?.(where)
    plants?.follow?.(where)
    verge?.follow?.(where)
    if (moving) took.push(performance.now() - t)
    else verge?.relay()
  }
  for (const id of [...splats.live.keys()]) { terrain.removePatch(id); splats.live.delete(id) }
  const S = terrain.meta.fine.size
  for (const f of terrain.fine.values()) if (Math.hypot(Math.max(0, Math.abs((f.bx + 0.5) * S - p.x) - S / 2), Math.max(0, Math.abs((f.bz + 0.5) * S - p.z) - S / 2)) < 700 && f.state === 'empty') await terrain.loadFine(f)
  const tick = async (dt: number, n: number) => { for (let i = 0; i < n; i++) { terrain.update(dt, p.x, p.z, 8, o.x, o.z); await new Promise((r) => setImmediate(r)) } }
  await tick(0.1, 60)
  await new Promise((r) => setTimeout(r, 60))
  await tick(0.2, 60)
  // The houses are built as soon as the land is there, before the scan has come.
  const m = towns.meta.block
  for (const b of towns.blocks) if (b.state === 'empty' && Math.hypot(Math.max(0, Math.abs((b.bx + 0.5) * m - p.x) - m / 2), Math.max(0, Math.abs((b.bz + 0.5) * m - p.z) - m / 2)) < 120) {
    await towns.fetch(b)
    while (towns.job && !towns.job.next().done);
    towns.job = undefined
    towns.busy = false
  }
  const ground = new Ground(world, terrain, towns, splats, p.s - 1500, p.s + 1500)
  // Everything is grass: what the map says grows there is another matter.
  ground.kind = () => 3
  // The rings of the walk, with only as many leaves as are needed to count them.
  plants = new Plants(ground, AMOUNT.full.rings.slice(0, 2).map((r) => ({ ...r, leaves: 1, plants: 400 })) as any)
  verge = new Verge(world, 480)
  const eye = new THREE.Vector3(6, terrain.height(p.x + 6, p.z) + 2, 0)
  const grow = (az: number) => {
    plants.from.key = ''
    plants.job = undefined
    for (let i = 0; i < 4000; i++) { plants.update(o, eye, { x: p.x, z: p.z, az }, true); if (!plants.job) break }
  }
  const sow = () => { for (let i = 0; i < 40; i++) verge.update(o, p.s, new THREE.Vector3(0, -1e4, 0), new THREE.Vector3(0, 1e4, 0), true) }
  verge.settle(ground, { x: p.x, z: p.z, edge: 0 }, [p.s - 60, p.s + 48])
  grow(0); sow()
  // Now the scan arrives, with the one beside it.
  const near = beside ? [p, ...beside] : [p, ...stops.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 300).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))].slice(0, 2)
  for (const [k, q] of near.entries()) {
    const full = forms[k] ?? form
    const info = world.info[q.splat!.url], foot = splats.foot(q), patch = foot.metric ? info?.patch : info?.around
    const fx = new Proxy({}, { get: (t: any, k) => (t[k] ??= { value: new Proxy(function () {}, { get: (_, n) => (n === 'image' ? t.img : () => undefined), set: () => true }) }), set: (t, k, v) => { t[k] = v; return true } })
    fx.stand = () => {}
    const l: any = { place: q, foot, piece: splats.pieceOf(q), group: new THREE.Group(), fx, form: 1, land: 1, held: 0, ready: true, grown: close && q === p ? 1 : 0, open: q === p ? 1 : 0 }
    if (patch) {
      l.raw = await inflate(await file(DATA_BASE + 'patches/' + encodeURIComponent(q.id) + '.bin'))
      splats.live.set(q.id, l)
      if (foot.metric) splats.cover(l, patch)
      else splats.widen(l)
    } else splats.live.set(q.id, l)
    for (let t = 0.1; t < full; t += 0.1) terrain.setPatch(q.id, t)
    terrain.setPatch(q.id, full)
    if (l.grown) terrain.open(q.id, true)
  }
  await tick(0.1, 3)
  for (let i = 0; i < 400; i++) plants.update(o, eye, { x: p.x, z: p.z, az: 0 }, true)
  sow()
  return { o, took, plants, verge, grow, ground, near, dispose: () => { terrain.onChange = undefined; plants.dispose(); verge.dispose() } }
}

/** most: 98 of 100 are closer than that. */
export interface Gap { kind: string; worst: number; mean: number; most: number; n: number; at: [number, number]; all: number[] }
/** How far things stand from the drawn land, in metres, for all within `r` of the scan. */
export function measure(kit: Kit, s: Awaited<ReturnType<typeof stand>>, r = 60): Gap[] {
  const { terrain, ribbon, towns, splats } = kit
  const { o } = s
  const out = new Map<string, Gap>()
  const note = (kind: string, x: number, z: number, d: number) => {
    let g = out.get(kind)
    if (!g) out.set(kind, (g = { kind, worst: 0, mean: 0, most: 0, n: 0, at: [0, 0], all: [] }))
    g.n++
    g.all.push(Math.abs(d))
    g.mean += Math.abs(d)
    if (Math.abs(d) > Math.abs(g.worst)) { g.worst = d; g.at = [x, z] }
  }
  const land = (x: number, z: number) => drawn(terrain, x, z, o)
  const within = (x: number, z: number) => Math.hypot(x, z) < r
  // What everything asks for: the walker, the camera, a scan without ground of its own.
  for (let i = 0; i < 4000; i++) {
    const [a, d] = [i * 2.39996, r * Math.sqrt((i + 0.5) / 4000)]
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d]
    const l = land(x, z)
    if (l !== undefined) note('height', x, z, terrain.height(x + o.x, z + o.z) - l)
  }
  // The edge of a patch against the land around it.
  for (const p of terrain.patches.values()) if (p.mesh.visible) for (let i = 0; i < 2000; i++) {
    const c = p.half - 2 * p.step, t = ((i % 500) / 500) * 2 * c - c, side = Math.floor(i / 500)
    const q = (e: number) => (side === 0 ? [t, c + e] : side === 1 ? [t, -c - e] : side === 2 ? [c + e, t] : [-c - e, t]) as [number, number]
    const [a, b] = [q(-0.01), q(0.01)].map(([x, z]) => [x + p.x - o.x, z + p.z - o.z])
    if (Math.hypot(...a) > 150) continue
    const [h, l] = [land(a[0], a[1]), land(b[0], b[1])]
    if (h !== undefined && l !== undefined) note('edge', a[0], a[1], h - l)
  }
  // The path as it is drawn, right across its trodden width.
  const WIDE = 2.6
  for (const mesh of ribbon.group.children.filter((m: any) => m.userData.level === 0 && m.renderOrder === 2)) {
    const g = mesh.geometry, F = g.getAttribute('aFit').array, P = g.getAttribute('position').array, A = g.getAttribute('aPrev').array, B = g.getAttribute('aNext').array, E = g.getAttribute('aSide').array, H = g.getAttribute('aH').array, I = g.index.array
    const { cx, cz } = mesh.userData
    const v = (q: number) => {
      const [dx, dz] = [B[q * 2] - A[q * 2], B[q * 2 + 1] - A[q * 2 + 1]], l = Math.hypot(dx, dz) || 1
      return [P[q * 3] + cx - o.x + (-dz / l) * E[q] * F[q] * WIDE, P[q * 3 + 2] + cz - o.z + (dx / l) * E[q] * F[q] * WIDE, H[q], E[q]]
    }
    for (let i = 0; i < I.length; i += 3) {
      if (Math.hypot(P[I[i] * 3] + cx - o.x, P[I[i] * 3 + 2] + cz - o.z) > r + 25) continue
      const [a, b, c] = [v(I[i]), v(I[i + 1]), v(I[i + 2])]
      const n = Math.min(30, Math.ceil(Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1])) / 0.35))
      for (let e = 0; e <= n; e++) for (let f = 0; f <= n - e; f++) {
        const [x, z, h, side] = [0, 1, 2, 3].map((k) => a[k] + ((b[k] - a[k]) * e) / n + ((c[k] - a[k]) * f) / n)
        const l = within(x, z) && Math.abs(side) < 0.75 ? land(x, z) : undefined
        if (l !== undefined) note('path', x, z, h - l)
      }
    }
  }
  for (const az of [0, 3.1416]) {
    s.grow(az)
    for (const ring of s.plants.rings) for (let i = 0; i < ring.n; i++) {
      const [x, y, z] = [ring.data[i * 8] - o.x, ring.data[i * 8 + 1] + 0.1, ring.data[i * 8 + 2] - o.z]
      const l = within(x, z) ? land(x, z) : undefined
      if (l !== undefined) note('trees', x, z, y - l)
    }
  }
  const at = s.verge.at.array
  for (let i = 0; i < at.length; i += 4) if (at[i + 3] > 0) {
    const [x, z] = [at[i] + s.verge.middle.x - o.x, at[i + 2] + s.verge.middle.z - o.z]
    const l = within(x, z) ? land(x, z) : undefined
    if (l !== undefined) note('grass', x, z, at[i + 1] + 0.04 - l)
  }
  // Houses that have not made way: the lowest edge of their walls must lie in the land, and their threshold between the lowest and the highest land around them.
  for (const b of towns.blocks) if (b.mesh) {
    const g = b.mesh.geometry, P = g.getAttribute('position').array, Q = g.getAttribute('aSeat').array, F = g.getAttribute('aFace').array
    const [X, Z] = [b.bx * towns.meta.block - o.x, b.bz * towns.meta.block - o.z]
    let id = '', foot: number[][] = [], seat = 0
    const done = () => {
      if (foot.length < 3 || !foot.some(([x, z]) => within(x, z))) return void (foot = [])
      const land_ = foot.map(([x, z]) => land(x, z)).filter((v) => v !== undefined) as number[]
      const [low, high] = [Math.min(...land_), Math.max(...land_)]
      const [mx, mz] = [foot[0][0], foot[0][1]]
      if (land_.length) {
        note('walls', mx, mz, Math.max(0, ...foot.map(([x, z, y]) => seat + y - (land(x, z) ?? 1e9))))
        note('houses', mx, mz, seat < low ? seat - low : seat > high ? seat - high : 0)
      }
      foot = []
    }
    for (let k = 0; k < Q.length / 4; k++) {
      const [x, z, y] = [P[k * 3] + X, P[k * 3 + 2] + Z, P[k * 3 + 1]]
      const now = Q[k * 4] + ',' + Q[k * 4 + 1]
      if (now !== id) { done(); id = now; seat = (Q[k * 4 + 2] % 32768) / 8 }
      if (y < 0 && !(F[k * 4 + 3] & 7)) foot.push([x, z, y])
    }
    done()
    const sh = b.shade?.geometry
    if (sh) {
      const p = sh.getAttribute('position').array
      for (let k = 0; k < p.length; k += 3) if (within(p[k] + X, p[k + 2] + Z)) { const l = land(p[k] + X, p[k + 2] + Z); if (l !== undefined) note('shade', p[k] + X, p[k + 2] + Z, p[k + 1] - l) }
    }
  }
  // Does anything grow where a scan shows its own ground?
  // Tufts on the surroundings of a phone scan are marked (two more in their colour) and go when it opens, see verge.ts: those do not count.
  const hue = s.verge.hue.array
  for (const l of splats.live.values()) if (l.rim) {
    const all = [...at].length
    for (let i = 0; i < all; i += 4) if (at[i + 3] > 0 && hue[i / 2] < 1.5) { const c = splats.covers(l, at[i] + s.verge.middle.x, at[i + 2] + s.verge.middle.z); if (c > 0.02) note('grass in the scan', at[i] + s.verge.middle.x - o.x, at[i + 2] + s.verge.middle.z - o.z, c) }
    // Measured by the outline itself, not by the rule that plants them. A bush may lean over it.
    const { x: ex, z: ez } = l.piece
    if (l.wide) for (const ring of s.plants.rings) for (let i = 0; i < ring.n; i++) { const [a, b] = [ring.data[i * 8] - l.place.x - ex, ring.data[i * 8 + 2] - l.place.z - ez]; const deep = (l.grown > 0.5 ? l.wide.close : l.wide.r)(Math.atan2(a, b)) - Math.hypot(a, b); note('trees in the outline', ring.data[i * 8] - o.x, ring.data[i * 8 + 2] - o.z, Math.max(0, deep)) }
    for (const ring of s.plants.rings) for (let i = 0; i < ring.n; i++) { const c = splats.covers(l, ring.data[i * 8], ring.data[i * 8 + 2]); if (c > 0.02) note('trees in the scan', ring.data[i * 8] - o.x, ring.data[i * 8 + 2] - o.z, c) }
  }
  for (const g of out.values()) {
    g.mean /= g.n
    g.most = g.all.sort((a, b) => a - b)[Math.floor(g.n * 0.98)]
    g.all = []
  }
  return [...out.values()]
}
/** Does the water lie flat where the map paints it? The most it rises over 8 m, within `r` of a scan, wherever its paint shows. */
export function climbs({ terrain }: Kit, p: any, o: { x: number; z: number }, r = 500, step = 5): Gap {
  const c = terrain.square, out: Gap = { kind: 'water', n: 0, worst: 0, mean: 0, most: 0, at: [0, 0], all: [] }
  // The paint comes in later than the land goes down: `surveyed` in terrain.ts.
  if (!c?.data?.length || !(terrain.coastBox.value.w > 0.6)) return out
  const m = 0.035 * c.size
  const wet = (x: number, z: number) => {
    const [X, Z] = [x + p.x, z + p.z]
    if (Math.min(X - c.x, Z - c.z, c.x + c.size - X, c.z + c.size - Z) < m || terrain.seaward(c, X, Z) < 4) return
    // Under a scan its own bank is shown.
    if ([...terrain.patches.values()].some((q: any) => { const [i, j] = [Math.round((X - q.x + q.half) / q.step), Math.round((Z - q.z + q.half) / q.step)]; return i >= 0 && j >= 0 && i <= q.n && j <= q.n && q.mesh.geometry.getAttribute('aW').array[j * (q.n + 1) + i] > 0.02 })) return
    const h = drawn(terrain, x, z, o)
    // `there` in the shader: the open sea ends where it would climb a bank, half of it at 1.4 m.
    if (h === undefined || h <= 1.4) return h
    const bay = coastAt(terrain, 6, x, z)
    if (bay >= 0.34) return
    // `bank` in the shader: in a bay with land around it what is steep there is a bank, half of it at 0.19.
    const [a, b] = bay > 0.22 ? [drawn(terrain, x + 0.5, z, o), drawn(terrain, x, z + 0.5, o)] : []
    return a !== undefined && b !== undefined && Math.hypot(a - h, b - h) * 2 > 0.19 ? undefined : h
  }
  for (let z = -r; z < r; z += step) for (let x = -r; x < r; x += step) {
    const h = wet(x, z)
    if (h === undefined) continue
    out.n++
    for (const [a, b] of [[8, 0], [0, 8]]) {
      const l = wet(x + a, z + b)
      if (l !== undefined && Math.abs(l - h) > out.worst) { out.worst = Math.abs(l - h); out.at = [x, z] }
    }
  }
  return out
}
/** The shoreline comes only when all stands already, as on a slow line, and then the finer land once more: the worst of every kind on the way. */
export function late(kit: Kit, s: Awaited<ReturnType<typeof stand>>, p: any) {
  const T = kit.terrain, { o } = s, L = T.meta.fine
  const worst = new Map<string, Gap & { when: string }>()
  const look = (when: string, water = true) => { for (const g of [...measure(kit, s), ...(water ? [climbs(kit, p, o)] : [])]) if (Math.abs(g.worst) >= Math.abs(worst.get(g.kind)?.worst ?? 0)) worst.set(g.kind, { ...g, when }) }
  const tick = () => T.update(1 / 30, p.x, p.z, 8, o.x, o.z)
  const all = [[p.x - 3000, p.z - 3000, p.x + 3000, p.z + 3000]]
  const squares = T.squares
  T.coast.value = T.none.value; T.square = undefined; T.squares = undefined; T.coastBox.value.w = 0
  for (const f of T.fine.values()) if (f.l) { f.l = f.l0 = f.shore = undefined; f.low = 0; f.mesh.geometry.setAttribute('aL', T.level((L.n + 1) ** 2)) }
  tick(); tick()
  for (const q of T.patches.values()) T.fit(q)
  T.changed(all)
  T.squares = squares
  for (let k = 0; k < 90; k++) { tick(); if (k % 7 === 1 || k > 87) look(`shore + ${(k / 30).toFixed(1)} s`) }
  const b = T.fine.get(Math.floor(p.x / L.size) + ',' + Math.floor(p.z / L.size))
  if (b) { b.morph = 0.01; tick(); for (let k = 0; k < 40; k++) { tick(); if (k % 7 === 1) look(`land + ${(k / 30).toFixed(1)} s`, false) } }
  return [...worst.values()]
}
export { get, THREE }
