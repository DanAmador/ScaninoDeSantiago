// A building with several rooms as one house: how it opens, the look into all of it, and the ways from room to room (site/src/world/block.ts, hall.ts, way.ts). Numbers only.
//   node tests/building.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { make, site } from './load.mjs'

let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const journey = JSON.parse(fs.readFileSync(process.env.JOURNEY || site + 'public/data/journey.json', 'utf8'))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'building-')), js = path.join(dir, 'block.mjs')
await createRequire(site + 'package.json')('esbuild').build({ stdin: { contents: `export * from './src/world/block'; export { hull, LOW, houses } from './src/world/inside'; export { along, beyond, roomOf } from './src/world/room'; export { wayOf } from './src/world/setup'; export { unspun } from './src/world/shift'; export { CASE } from './src/world/house'`, resolveDir: site, loader: 'ts' }, outfile: js, bundle: true, format: 'esm', platform: 'browser', define: { 'import.meta.env': '{}', 'import.meta.env.BASE_URL': '"/"', __STUDIO__: 'false' }, external: ['@sparkjsdev/spark'], logLevel: 'error' })
const B = await import(pathToFileURL(js))
const use = (j) => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(j)); process.env.JOURNEY = f }
const bare = structuredClone(journey)
for (const b of bare.buildings) delete b.footprint?.roof
const stand = async (j, aspect) => { use(j); const m = await make(undefined, aspect); m.set({ mode: 'path' }); m.step(1 / 60); return m }

for (const [shape, aspect] of [['wide', 1.6], ['upright', 390 / 844]]) {
  const [old, m] = [await stand(bare, aspect), await stand(journey, aspect)], { way } = m.rig
  const all = way.stops.filter((v) => B.blockOf(v.p)), k = B.blockOf(all[0].p), i0 = way.stops.indexOf(all[0]), [first, last] = [all[0], all[all.length - 1]]
  ok(`${shape}: five rooms in one house`, all.length === 5 && all.every((v, i) => way.stops[i0 + i] === v))
  const was = new Map(old.rig.way.stops.map((v) => [v.p.id, v])), nums = (v) => JSON.stringify([v.s, v.long, v.most, v.pose, v.in, v.out, v.full])
  ok(`${shape}: every other stop keeps pose and length, number for number`, way.stops.every((v) => all.includes(v) || nums(v) === nums(was.get(v.p.id))), `${way.stops.length - 5} stops`)
  ok(`${shape}: the ways along its rooms are the ones they were, only passed sooner`, all.every((v) => { const q = was.get(v.p.id); return v.long <= q.long && v.long >= Math.min(q.long, 0.66 * q.long) && [0, 0.3, 1].every((t) => JSON.stringify(q.track.at(t)) === JSON.stringify(v.track.at(t))) }))
  ok(`${shape}: all of it takes at most 45000 of scrolling`, last.d1 - first.d0 <= 45000, (last.d1 - first.d0).toFixed(0))
  const corners = k.rooms.map((p) => B.hull(B.roomOf(p)).walls.map(([x, z]) => { const [a, , b] = B.onMap(p, B.roomOf(p), x, 0, z); return [p.x + a - k.x, p.z + b - k.z] }))
  ok(`${shape}: every room lies within its walls`, corners.flat().every(([x, z]) => B.beyond(k.ring, x, z) < -B.STRONG + 0.05 && k.courts.every((c) => B.beyond(c, x, z) > 0.15)), corners.flat().map(([x, z]) => B.beyond(k.ring, x, z)).reduce((a, b) => Math.max(a, b)).toFixed(2))

  const level = m.rig.base(first.p) + B.roomOf(first.p).floor
  ok(`${shape}: one floor for all`, k.rooms.every((p) => Math.abs(m.rig.base(p) + B.roomOf(p).floor - level) < 1e-9))
  const off = first.full
  // Where nothing comes after it the camera rises to the whole route, and heights count from what lies under it.
  const k0 = B.levelOf(k, m.ground), view = (u) => { if (u <= way.end) return way.look(u).pose; const q = { ...m.rig.picture(u).pose }; q.lift += B.outOf(k, q.x, q.z) < 6 ? B.footed(k, q.x, q.z, m.ground(q.x, q.z), k0) : m.ground(q.x, q.z); return q }
  const high = (p) => Math.max(...B.wayOf(p.scene).eyes.map((e) => B.unspun(e, p.scene.shift)[1]))
  const at = (u) => {
    const q = view(u), c = Math.cos(q.pitch) * q.dist, eye = [q.x + Math.sin(q.az) * c - k.x, q.lift + Math.sin(q.pitch) * q.dist - level, q.z + Math.cos(q.az) * c - k.z], open = B.openOf(k, eye, off), m0 = way.look(Math.min(u, way.end)), pair = m0.rooms ?? [{ p: m0.by.p, k: 1 }]
    const rooms = k.rooms.map((p) => B.roomState(B.roomOf(p), B.along(B.roomOf(p), B.unspun([eye[0] + k.x - p.x, eye[1] + B.roomOf(p).floor, eye[2] + k.z - p.z], p.scene.shift)), open, pair.find((n) => n.p === p)?.k ?? 0, high(p)))
    return { q, eye, open, rooms, near: k.rooms.map((p) => B.near(k, p, q.x, q.z, q.dist, off, pair)) }
  }
  const from = way.look(first.d0 - 3000).pose.dist > 2.3 * off ? first.d0 - 3000 : first.d0 - 6000, to = last.d1 + 5000
  const us = Array.from({ length: Math.ceil((to - from) / 10) }, (_, i) => from + i * 10), row = us.map(at)
  ok(`${shape}: the same picture and the same house at the same spot, whichever way`, JSON.stringify([...us].reverse().map(at).reverse()) === JSON.stringify(row))
  const step = (f) => row.slice(1).reduce((a, r, i) => { const v = f(row[i], r); return v > a[0] ? [v, us[i]] : a }, [0, 0]), wrap = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))
  const [eyes, turns, walls, own] = [step((p, r) => Math.hypot(...p.eye.map((e, i) => e - r.eye[i])) / Math.max(1, r.q.dist)), step((p, r) => wrap(p.q.az - r.q.az) + Math.abs(p.q.pitch - r.q.pitch)), step((p, r) => Math.max(Math.abs(p.open.roof - r.open.roof), ...p.open.walls.map((h, i) => Math.abs(h - r.open.walls[i]) / k.eaves))), step((p, r) => Math.max(...p.rooms.flatMap((s, i) => s.walls.map((h, j) => Math.abs(h - r.rooms[i].walls[j]) / (B.roomOf(k.rooms[i]).top - B.roomOf(k.rooms[i]).floor)))))]
  ok(`${shape}: no jump on the way`, eyes[0] < 0.06 && turns[0] < 0.05, `at most ${(eyes[0] * 100).toFixed(1)} % of the distance and ${(turns[0] * 57.3).toFixed(1)} degrees in 10 of scrolling`)
  ok(`${shape}: nor of roof and walls`, walls[0] < 0.1 && own[0] < 0.2, `at most ${(walls[0] * 100).toFixed(0)} % outside and ${(own[0] * 100).toFixed(0)} % in the rooms in 10 of scrolling`)

  const tall = Math.tan(((aspect < 0.8 ? 50 : 42) * Math.PI) / 360)
  /** Where a point is in the picture: shares of its half width and half height. */
  const seen = ({ q }, [x, y, z]) => {
    const [a, b, c] = [x + k.x - q.x, y + level - q.lift, z + k.z - q.z], [s, o, sp, cp] = [Math.sin(q.az), Math.cos(q.az), Math.sin(q.pitch), Math.cos(q.pitch)], n = a * s + c * o, d = q.dist - n * cp - b * sp
    return d > 0 ? [(a * o - c * s) / d / tall / aspect, (b * cp - n * sp) / d / tall] : [9, 9]
  }
  for (const [name, u] of [['first', first.d0 + 700], ['last', last.d1 - 700]]) {
    const r = at(u)
    ok(`${shape}: the ${name} look from above: the roof is gone, all five rooms are in the picture`, r.open.roof === 1 && r.open.sunk === 1 && corners.flat().every(([x, z]) => seen(r, [x, 0, z]).every((v) => Math.abs(v) < 1)), `${r.q.dist.toFixed(0)} m, ${(r.q.pitch * 57.3).toFixed(0)} degrees`)
    ok(`${shape}: and it is steady`, wrap(at(u - 600).q.az - at(u + 600).q.az) < 0.1 && Math.abs(at(u - 600).q.dist / at(u + 600).q.dist - 1) < 0.01)
  }
  // Straight down the lines of the picture to the floor: how many of 49 spots of it lie in a room.
  const floor = ({ q, eye }, a, b) => {
    const [s, o, sp, cp] = [Math.sin(q.az), Math.cos(q.az), Math.sin(q.pitch), Math.cos(q.pitch)], [r, u] = [a * tall * aspect, b * tall], d = [-s * cp + o * r - s * sp * u, -sp + cp * u, -o * cp - s * r - o * sp * u]
    return d[1] < -0.01 && [eye[0] - (d[0] * eye[1]) / d[1], eye[2] - (d[2] * eye[1]) / d[1]]
  }
  const shares = [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9], share = (r) => shares.flatMap((a) => shares.map((b) => floor(r, a, b))).filter((p) => p && corners.some((c) => B.beyond(c, ...p) < 0)).length / 49
  const empty = row.filter((r, i) => us[i] >= first.d0 && us[i] <= last.d1 && !r.rooms.some((s) => s.full) && share(r) < 0.02)
  ok(`${shape}: there is always something of a room in the picture`, !empty.length, empty.length ? `${empty.length} spots of ${row.length}: ${empty.map((r) => us[row.indexOf(r)]).filter((u, i, a) => !i || u - a[i - 1] > 10).map((u) => way.look(u).by?.p.id + ' ' + JSON.stringify(way.mark(u))).join(' ')}` : '')
  ok(`${shape}: from afar it is closed, before and after`, [row[0], row[row.length - 1]].every(({ open }) => open.roof === 0 && open.walls.every((h) => h === k.eaves)))
  ok(`${shape}: along each way its room is whole around the eye, and no other is`, all.every((v, i) => us.every((u, n) => u < v.u0 || u > v.u1 || row[n].rooms.every((s, j) => s.full === (j === i)))))
  ok(`${shape}: and its points are all there, those of the others are not`, all.every((v, i) => us.every((u, n) => u < v.u0 || u > v.u1 || (row[n].near[i] === 1 && row[n].near.filter((t) => t > 0).length <= 2))))
  const most = Math.max(...row.filter((r) => r.open.roof < 1 || r.q.dist < 0.3 * off).map((r) => r.near.filter((t) => t > 0.02).length))
  ok(`${shape}: never more than three scans at once`, most <= 3, `${most}`)
  // The points of a scan follow some pictures later, so what is over the eye goes well before it gets there.
  const under = row.filter((r) => r.rooms.some((s, i) => { const o = B.roomOf(k.rooms[i]), tall = o.top - o.floor; return s.out < 0 && r.eye[1] > Math.max(0.88 * tall, high(k.rooms[i]) - o.floor + 0.36) && s.cut - o.floor > o.cut - o.floor + 0.6 }))
  ok(`${shape}: the ceiling of a scan is gone before the eye comes near it`, !under.length, under.length ? `${under.length} spots, first ${us[row.indexOf(under[0])]}` : '')
  ok(`${shape}: and is all there along the way`, all.every((v, i) => us.every((u, n) => u < v.u0 || u > v.u1 || row[n].rooms[i].cut > B.roomOf(v.p).top)))
  // On the way between two rooms both are asked for, whichever way one goes, and only those are shown: a phone has space for two.
  const { rig } = m, mids = all.slice(1).map((v, i) => [0.1, 0.5, 0.52, 0.9].map((e) => [all[i], v, all[i].u1 + e * (v.u0 - all[i].u1)])).flat()
  ok(`${shape}: between two rooms it is those two, forwards and backwards`, mids.every(([a, b, u]) => [1, -1].every((dir) => { rig.now = rig.picture(u); rig.s = rig.now.s; rig.u = u; rig.uGoal = u + dir * 200; rig.heading = dir; const need = new Set([rig.ahead(), rig.now.by.p.id, rig.rooms()[0]]); return need.size === 2 && need.has(a.p.id) && need.has(b.p.id) && rig.between().map((q) => q.p.id).join() === [a.p.id, b.p.id].join() })))
  // Near a wall the eye is above it: those of the rooms, and those of the house.
  const near = (ring, [x, , z]) => ring.map((p, i) => { const n = ring[(i + 1) % ring.length], l = Math.hypot(n[0] - p[0], n[1] - p[1]), t = Math.min(1, Math.max(0, ((x - p[0]) * (n[0] - p[0]) + (z - p[1]) * (n[1] - p[1])) / l / l)); return Math.hypot(x - p[0] - t * (n[0] - p[0]), z - p[1] - t * (n[1] - p[1])) })
  const hit = row.filter((r) => near(k.ring, r.eye).some((d, i) => d < 0.8 && r.eye[1] < r.open.walls[i] + 0.3) || k.courts.some((c) => near(c, r.eye).some((d) => d < 0.8 && r.eye[1] < r.open.court + 0.3)) || corners.some((c, n) => near(c, r.eye).some((d, i) => d < 0.25 && r.eye[1] < r.rooms[n].walls[i] + 0.2)))
  ok(`${shape}: the eye goes over the walls, not through them`, !hit.length, hit.length ? `${hit.length} spots, first at ${us[row.indexOf(hit[0])]} (${us[row.indexOf(hit[0])] < first.u0 ? 'down' : us[row.indexOf(hit[0])] > last.u1 ? 'up' : 'between'})` : '')
  ok(`${shape}: a link says the same on every screen`, us.every((u) => u > way.end || Math.abs(way.spot(way.mark(u)) - u) < 1e-6))
  const go = (f) => { f(); for (let i = 0; i < 600; i++) m.step(1 / 30); return m.rig.uGoal }
  ok(`${shape}: past the other rooms leads to the look back from above`, Math.abs(go(() => m.rig.behind(last.p)) - (last.d1 - 700)) < 1)
  ok(`${shape}: the link to the building leads to the look into all of it, that to a room into the room`, Math.abs(go(() => m.rig.arrive({ place: first.p, house: true })) - (first.d0 + 700)) < 1 && [first, all[2]].every((v) => { const u = go(() => m.rig.arrive({ place: v.p })); return u >= v.u0 && u <= v.u1 }))
}
// "Show only up to" chosen by hand for one of its rooms: the points of that one end there, and house and ways stay as they are.
for (const n of [0, 1, 4]) for (const clean of [{ reach: 3 }, { ball: true, reach: 3 }]) {
  const cut = structuredClone(journey), id = cut.buildings.find((b) => b.footprint?.roof).stops[n], place = cut.places.find((p) => p.id === id)
  Object.assign(place.scene, { clean, sphere: place.scene.sphere ?? { c: [0, 1, 0], r: 3 } })
  const [a, b] = [await stand(journey, 1.6), await stand(cut, 1.6)], stops = (m) => m.rig.way.stops.filter((v) => B.blockOf(v.p))
  ok(`room ${n + 1} cut to ${clean.ball ? 'a ball' : 'a circle'} by hand: the house stands with five rooms, and the ways over its walls stay`, stops(b).length === 5 && B.blockOf(stops(b)[0].p).rooms.length === 5 && stops(b).every((v, i) => { const w = stops(a)[i]; return Math.abs(v.d0 - w.d0) < 1 && Math.abs(v.d1 - w.d1) < 1 }), `${stops(b).map((v, i) => (v.d1 - stops(a)[i].d1).toFixed(1))}`)
}
fs.rmSync(dir, { recursive: true, force: true })
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
