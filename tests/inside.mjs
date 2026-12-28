// Buildings and their rooms: the data, the place on the walk, the words, the links. Numbers only, no browser; that forwards equals
// backwards is in scroll.mjs.   node tests/inside.mjs
// JOURNEY=<journey.json> DATA=<folder> as in load.mjs. The rules of the pipeline itself: python -B tests/test_buildings.py
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { here, make, site } from './load.mjs'

let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const file = process.env.JOURNEY || (process.env.DATA && fs.existsSync(process.env.DATA + '/journey.json') ? process.env.DATA + '/journey.json' : site + 'public/data/journey.json')
const text = fs.readFileSync(file, 'utf8'), journey = JSON.parse(text)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inside-'))
const use = (j) => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(j)); process.env.JOURNEY = f }

// ---- the data
const { buildings = [], places } = journey, byId = new Map(places.map((p) => [p.id, p]))
const inside = places.filter((p) => p.scene?.setting === 'indoor' && p.display !== 'none' && p.assets.length)
ok('there are buildings', buildings.length > 0, `${buildings.length} for ${inside.length} scans`)
ok('every indoor scan is in exactly one building', inside.every((p) => buildings.filter((b) => b.stops.includes(p.id)).length === 1))
ok('inside and stops agree', places.every((p) => !p.inside === !buildings.some((b) => b.stops.includes(p.id)) && (!p.inside || buildings.find((b) => b.id === p.inside)?.stops.includes(p.id))))
const ids = [...places, ...journey.stages, ...buildings].map((q) => q.id)
ok('no name of a link is there twice', new Set(ids).size === ids.length)
ok('no building without rooms', buildings.every((b) => b.stops.length && b.stops.every((id) => byId.has(id))))
ok('an unconfirmed building has no name and no outline', buildings.every((b) => b.named || !('name' in b || 'footprint' in b)))
const suggestions = path.join(os.homedir(), 'Videos/Camino/_work/inside/suggestions.json')
if (fs.existsSync(suggestions)) {
  const names = Object.values(JSON.parse(fs.readFileSync(suggestions, 'utf8')).places).flat().map((s) => s.name).filter((n) => !buildings.some((b) => b.name === n))
  ok('no suggested name is in it', !names.some((n) => text.includes(n)), `${names.length} looked for`)
}
const stops = journey.paths[0].stops
for (const b of buildings.filter((q) => q.stops.length > 1)) {
  ok(`${b.id}: by the clock`, b.stops.every((id, i) => !i || byId.get(b.stops[i - 1]).date <= byId.get(id).date))
  const at = stops.indexOf(b.stops[0])
  ok(`${b.id}: one after the other on the walk`, b.stops.every((id, i) => stops[at + i] === id))
}
// As arranged: apart from each other, and under the roof. In metres east and south of the point the arrangement counts from.
const terrain = JSON.parse(fs.readFileSync(site + 'public/data/terrain.json', 'utf8'))
const within = ([x, z], ring) => ring.reduce((n, [a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; return (b > z) !== (d > z) && x < ((c - a) * (z - b)) / (d - b) + a ? !n : n }, false)
for (const h of JSON.parse(fs.readFileSync(here + '/../pipeline/buildings.json', 'utf8')).buildings.filter((q) => q.arranged)) {
  const b = buildings.find((q) => q.id === h.id), flat = ([lon, lat]) => [(lon - h.arranged.from[0]) * terrain.mPerLon, (h.arranged.from[1] - lat) * terrain.mPerLat]
  const boxes = b.stops.map((id) => {
    const p = byId.get(id), r = h.arranged.rooms[id], { east, south, turn } = p.scene.shift, [mx, mz] = r.middle, [x, z] = flat(p.position)
    const at = [x + east + mx * Math.cos(turn) + mz * Math.sin(turn), z + south + mz * Math.cos(turn) - mx * Math.sin(turn)], [w, d] = r.turned % 180 ? [...r.size].reverse() : r.size
    return { id, at, off: Math.hypot(at[0] - r.at[0], at[1] - r.at[1]), box: [at[0] - w / 2, at[1] - d / 2, at[0] + w / 2, at[1] + d / 2] }
  })
  ok(`${h.id}: each room lies where it was arranged`, boxes.every((q) => q.off < 0.05), `within ${Math.max(...boxes.map((q) => q.off)).toFixed(3)} m`)
  const apart = (p, q) => Math.max(p[0] - q[2], q[0] - p[2], p[1] - q[3], q[1] - p[3])
  const least = Math.min(...boxes.flatMap((p, i) => boxes.slice(i + 1).map((q) => apart(p.box, q.box))))
  ok(`${h.id}: no room lies in another`, least > 0.3, `${least.toFixed(2)} m between the nearest two`)
  const [out, courts] = [b.footprint.outline.map(flat), b.footprint.courts.map((c) => c.map(flat))]
  const under = ([x0, z0, x1, z1]) => Array.from({ length: 41 }, (_, i) => i / 40).every((t) => [[x0 + (x1 - x0) * t, z0], [x0 + (x1 - x0) * t, z1], [x0, z0 + (z1 - z0) * t], [x1, z0 + (z1 - z0) * t]].every((q) => within(q, out) && !courts.some((c) => within(q, c))))
  ok(`${h.id}: every room lies under its roof`, boxes.every((q) => under(q.box)))
  ok(`${h.id}: its point lies under its roof too`, within(flat(b.position), out) && !courts.some((c) => within(flat(b.position), c)))
}

// ---- on the walk
const many = new Set(buildings.filter((b) => b.stops.length > 1).flatMap((b) => b.stops))
const plain = structuredClone(journey)
delete plain.buildings
for (const p of plain.places) { delete p.inside; if (many.has(p.id)) delete p.scene.shift }
const warned = []
const warn = console.warn
console.warn = (...a) => (warned.push(a.join(' ')), undefined)
for (const [shape, aspect] of [['wide', 1.6], ['upright', 390 / 844]]) {
  const stand = async (j) => { use(j); const m = await make(undefined, aspect); m.set({ mode: 'path' }); m.step(1 / 60); return m }
  const a = await stand(plain), b = await stand(journey)
  // What does not know the new fields reads the same file: only the places of the rooms count, not how they go together.
  const old = new Map(a.rig.way.stops.map((v) => [v.p.id, v]))
  const pose = (v) => JSON.stringify([v.s, v.long, v.pose, v.in.pose, v.out.pose])
  const others = b.rig.way.stops.filter((v) => !many.has(v.p.id))
  const moved = others.filter((v) => pose(v) !== pose(old.get(v.p.id)))
  ok(`${shape}: every other scan keeps its place, length and pose`, others.length > 40 && !moved.length, `${others.length} scans ${moved.map((v) => v.p.id)}`)
  // In a building that is drawn as one house the ways are a third shorter (building.mjs).
  ok(`${shape}: no way along a scan has another length`, b.rig.way.stops.every((v) => Math.abs(v.long - old.get(v.p.id).long) < 1e-6 || (v.p.of?.plan?.roof && v.long < old.get(v.p.id).long && v.long > 0.66 * old.get(v.p.id).long)))
  for (const h of b.world.buildings.filter((q) => q.rooms.length > 1)) {
    const list = b.rig.way.stops, i = list.findIndex((v) => v.p === h.rooms[0])
    ok(`${shape}: ${h.id}, room after room`, h.rooms.every((p, k) => list[i + k].p === p && p.of === h && p.nth === k && Math.abs(p.pass - h.spot.s - k / 2) < 1e-6 && Math.abs(p.s - h.rooms[0].s - (p.visit ? k : k / 2)) < 1e-6))
    const gaps = h.rooms.slice(1).map((_, k) => list[i + k + 1].u0 - list[i + k].u1)
    ok(`${shape}: ${h.id}, short ways between them`, gaps.every((g) => g < 6500), gaps.map(Math.round).join(', '))
    // From room to room it does not climb over the city.
    const high = Math.max(...h.rooms.slice(1).flatMap((_, k) => Array.from({ length: 41 }, (_, j) => { const u = list[i + k].u1 + (gaps[k] * j) / 40, q = b.rig.way.look(u).pose; return q.dist * Math.sin(q.pitch) })))
    ok(`${shape}: ${h.id}, never far up between them`, high < 45, `${high.toFixed(1)} m at the most`)
  }
}

// ---- what was saved wins on the page too, and what is wrong is only said
use(journey); const { world } = await make()
const js = path.join(dir, 'words.mjs')
await createRequire(site + 'package.json')('esbuild').build({ stdin: { contents: `export * from './src/ui/words'; export { locate, loadWorld } from './src/journey'`, resolveDir: site, loader: 'ts' }, outfile: js, bundle: true, format: 'esm', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, logLevel: 'error' })
const { insideOf, titled, houseOf, grouped, roomsOf, locate, loadWorld } = await import(pathToFileURL(js))
{
  const j = structuredClone(journey), id = [...many][1]
  j.buildings[0].stops.push('luma-nowhere')
  j.places.find((p) => p.id === id).scene.shift = { east: 3, south: 4 }
  use(j); warned.length = 0
  const w = await loadWorld(), p = w.byId.get(id)
  ok('a scan that is not there is left out, with a warning', w.buildings[0].rooms.length === buildings[0].stops.length && warned.some((t) => t.includes('luma-nowhere')))
  ok('a room can be moved by hand and stays in the row', Math.hypot(p.x - world.byId.get(id).x, p.z - world.byId.get(id).z) > 1 && p.s === world.byId.get(id).s)
}
// ---- the walls of the rooms (places[].room, pipeline/rooms.py)
{
  const at = path.join(dir, 'room.mjs')
  await createRequire(site + 'package.json')('esbuild').build({ stdin: { contents: `export * from './src/world/room'; export { unspun } from './src/world/shift'; export { Explorer, within } from './src/world/explore'`, resolveDir: site, loader: 'ts' }, outfile: at, bundle: true, format: 'esm', platform: 'node', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, banner: { js: 'globalThis.matchMedia ??= () => ({ matches: false })' }, logLevel: 'error' })
  const R = await import(pathToFileURL(at)), rooms = places.filter((p) => p.room)
  const box = [[0, 0], [4, 0], [4, 3], [0, 3]], ell = [[0, 0], [4, 0], [4, 4], [2, 4], [2, 2], [0, 2]], near = (a, b) => Math.abs(a - b) < 1e-9
  ok('inside and outside of an outline', near(R.beyond(box, 2, 1), -1) && near(R.beyond(box, 5, 1), 1) && near(R.beyond(ell, 1, 3), 1) && near(R.beyond(ell, 3, 3), -1))
  ok('walls move outwards, whichever way round the corners go', [ell, [...ell].reverse()].every((o) => JSON.stringify(R.moved(o, 0.5).sort()) === JSON.stringify([[-0.5, -0.5], [4.5, -0.5], [4.5, 4.5], [1.5, 4.5], [1.5, 2.5], [-0.5, 2.5]].sort())))
  const plain = { outline: box, turn: 0, floor: 0, top: 3, blur: 1, colours: '' }
  ok('what belongs to a room', R.holds(plain, [2, 1, 1], 0.1) && R.holds(plain, [4.5, 1, 1], 0.1) && !R.holds(plain, [4.7, 1, 1], 0.1) && !R.holds(plain, [2, 1, 1], 1.1) && !R.holds(plain, [2, 4, 1], 0.1))
  ok('and how far the eye can go back in it', Math.abs(R.back(plain, [1, 1, 1], [1, 0, 0]) - 2.75) < 0.01 && Math.abs(R.back(plain, [-0.1, 1, 1], [1, 0, 0]) - 3.85) < 0.01 && Math.abs(R.back(plain, [1, 1, 1], [0, 1, 0]) - 1.75) < 0.01)
  ok('there are rooms, for indoor scans only', rooms.length > 0 && rooms.every((p) => p.scene.setting === 'indoor'), `${rooms.length} of ${inside.length}`)
  ok('each has 3 to 8 corners and a sensible height', rooms.every(({ room: r }) => r.outline.length >= 3 && r.outline.length <= 8 && r.top > r.floor + 1 && r.blur > 0.05))
  const pictures = rooms.map((p) => { const f = site + 'public/data/' + p.room.colours, b = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.alloc(0); return { p, size: b.length, wide: b.length && b.toString('latin1', 12, 16) === 'VP8L' ? (b.readUInt32LE(21) & 0x3fff) + 1 : 0 } })
  ok('each has its colours, below 10 kB', pictures.every((q) => q.size > 100 && q.size < 10000 && q.wide === 32 * (q.p.room.outline.length + 2)), `${Math.max(...pictures.map((q) => q.size))} bytes at the most`)
  for (const [name, scene] of [['a sphere', { clean: { ball: true, reach: 3 }, sphere: { c: [0, 1, 0], r: 3 } }], ['a circle', { clean: { reach: 3 } }], ['"outside"', { setting: 'outdoor' }]]) ok(`${name} chosen by hand wins over the room`, rooms.every((p) => R.roomOf(p) && !R.roomOf({ ...p, scene: { ...p.scene, ...scene } })))
  for (const [shape, aspect] of [['wide', 1.6], ['upright', 390 / 844]]) {
    const bare = structuredClone(journey)
    for (const p of bare.places) delete p.room
    const all = []
    for (const j of [bare, journey]) { use(j); const m = await make(undefined, aspect); m.set({ mode: 'path' }); m.step(1 / 60); all.push(m) }
    // A look into one from above comes before the way and after it, and what follows is that much further on (above.mjs).
    const pose = (m) => JSON.stringify(m.rig.way.stops.map((v) => [v.p.id, v.p.of?.plan?.roof ? 0 : v.long, v.pose, v.over || v.p.of?.plan?.roof || journey.places.find((p) => p.id === v.p.id).room?.over ? 0 : [v.in.pose, v.out.pose], v.track.at(0).eye, v.track.at(1).eye]))
    ok(`${shape}: a room changes no way`, pose(all[0]) === pose(all[1]))
    const eyes = all[1].rig.way.stops.filter((v) => v.p.room).map((v) => {
      const spots = Array.from({ length: 41 }, (_, i) => R.along(v.p.room, R.unspun(v.track.at(i / 40).eye, v.p.scene.shift)))
      return { id: v.p.id, wall: Math.max(...spots.map(([x, , z]) => R.beyond(v.p.room.outline, x, z))), high: Math.max(...spots.map((q) => q[1] - v.p.room.top)) }
    })
    ok(`${shape}: the way along a scan stays in its room`, eyes.every((e) => e.wall < 0 && e.high < 0), eyes.map((e) => `${e.id.slice(5, 13)} ${(-e.wall).toFixed(2)}`).join(', '))
  }
  // Whoever is between the walls sees nothing of the land, whatever has been loaded. museum.mjs walks through it in a browser.
  {
    const at = path.join(dir, 'walls.mjs'), stub = { name: 'stub', setup(b) { b.onResolve({ filter: /^@sparkjsdev/ }, () => ({ path: 'spark', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' })) } }
    await createRequire(site + 'package.json')('esbuild').build({ stdin: { contents: `export { Rooms } from './src/world/rooms'; export * as THREE from 'three'`, resolveDir: site, loader: 'ts' }, outfile: at, bundle: true, format: 'esm', platform: 'browser', plugins: [stub], define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, logLevel: 'error' })
    const { Rooms, THREE } = await import(pathToFileURL(at))
    // Pictures never come.
    document.createElementNS = () => ({ addEventListener() {}, removeEventListener() {} })
    const lit = { tint: new THREE.Vector3(1, 1, 1), look: new THREE.Vector4(1, 1, 1, 0), dusk: 0 }, o = new THREE.Vector3()
    const p = { id: 'x', scene: { setting: 'indoor' }, room: { ...plain, colours: 'x.webp' } }, w = new Rooms([p])
    const land = (eye) => { w.begin(); w.show(p, 0, o, new THREE.Vector3(...eye), lit, lit.tint); return !w.inside }
    ok('between the walls no land is drawn, before anything has come', !land([2, 1, 1]) && !land([3.9, 0.1, 0.1]) && land([2, 1, 6]) && land([2, 5, 1]))
  }
  // The next room is asked for first the way one walks.
  for (const b of buildings.filter((q) => q.stops.length > 2)) {
    use(journey); const m = await make(); m.set({ mode: 'path' }); m.step(1 / 60)
    const v = m.rig.stopOf(m.world.byId.get(b.stops[1])), go = (u) => { m.rig.u = m.rig.uGoal = u; m.step(1 / 60) }
    go(v.u0 - 400); go(v.u0 + 10); const on = m.rig.rooms(); go(v.u1 + 400); go(v.u1 - 10); const off = m.rig.rooms()
    ok(`${b.id}: the next room the way one walks comes first`, on[0] === b.stops[2] && on[1] === b.stops[0] && off[0] === b.stops[0] && off[1] === b.stops[2], `${on} / ${off}`)
  }
  // Those of one building do not lie in each other, and lie under its roof: the outlines themselves, not the boxes they were arranged with.
  for (const b of buildings.filter((q) => q.stops.length > 1 && q.footprint)) {
    const flat = ([lon, lat]) => [(lon - b.position[0]) * terrain.mPerLon, (b.position[1] - lat) * terrain.mPerLat]
    const lie = b.stops.map((id) => byId.get(id)).filter((p) => p.room).map((p) => {
      const [x, z] = flat(p.position), { east = 0, south = 0, turn = 0 } = p.scene.shift ?? {}, a = turn - p.room.turn
      return p.room.outline.map(([u, v]) => [x + east + u * Math.cos(a) + v * Math.sin(a), z + south + v * Math.cos(a) - u * Math.sin(a)])
    })
    const dots = (o) => o.flatMap(([x, z], i) => { const [c, d] = o[(i + 1) % o.length]; return Array.from({ length: 20 }, (_, k) => [x + ((c - x) * k) / 20, z + ((d - z) * k) / 20]) })
    const least = Math.min(...lie.flatMap((o, i) => dots(o).flatMap((q) => lie.filter((_, k) => k !== i).map((r) => R.beyond(r, ...q)))))
    ok(`${b.id}: no outline lies in another`, least > 0, `${least.toFixed(2)} m between the nearest two`)
    ok(`${b.id}: every outline lies under its roof`, lie.every((o) => dots(o).every((q) => within(q, b.footprint.outline.map(flat)) && !b.footprint.courts.some((c) => within(q, c.map(flat))))))
  }
  // Exploring: whatever a hand asks for, the eye ends 0.25 m before the walls.
  const limits = { c: { x: 2, y: 1, z: 1 }, r: 1, near: 0.3, far: 30, pitch: [0, 1.3], back: (a) => R.back(plain, [a.x, a.y, a.z], [Math.sin(a.az) * Math.cos(a.pitch), Math.sin(a.pitch), Math.cos(a.az) * Math.cos(a.pitch)]) }
  const hand = new R.Explorer({ x: 2, y: 1, z: 1, far: 0, az: 0, pitch: 0.1 }, limits)
  let out = -1
  for (let i = 0; i < 90; i++) { hand.turn(0.3, 0.02); hand.zoom(1.4); hand.grip(false); for (let k = 0; k < 90; k++) hand.update(1 / 60); const a = hand.now, d = Math.exp(a.far), c = Math.cos(a.pitch); out = Math.max(out, R.beyond(box, a.x + Math.sin(a.az) * c * d, a.z + Math.cos(a.az) * c * d), a.y + Math.sin(a.pitch) * d - 3) }
  ok('who explores a room stays in it', out < -0.2, `${(-out).toFixed(2)} m from the walls at the least`)
}

// ---- links
ok('a link to every scan', world.places.every((p) => locate(world, '#' + p.id)?.place === p))
ok('a link to every building', world.buildings.every((b) => locate(world, '#' + b.id)?.place === b.rooms[0]))
ok('a link to every day', world.route.stages.every((s, i) => locate(world, '#' + s.id)?.day === i))
ok('and nowhere else', locate(world, '#no-such-thing') === undefined)
// ---- words
const museum = world.buildings.find((b) => b.name), alone = world.buildings.find((b) => !b.name)
if (museum) {
  const p = museum.rooms[1], q = insideOf(p), n = museum.rooms.length
  ok('words with a name', q.line === `Inside ${museum.the ? 'the ' : ''}${museum.name}` && q.room === `Room 2 of ${n}` && q.said === `inside ${museum.the ? 'the ' : ''}${museum.name}, room 2 of ${n}`, q.said)
  ok('it says that the rooms are arranged', /not where they really are/.test(q.note))
  ok('the title', titled(p) === `${p.name}, ${museum.name}`)
  ok('its group', grouped(world.stops).filter((g) => g.house === museum).length === 1 && /^5 rooms, Tue,? 27 Aug$/.test(roomsOf(museum)), roomsOf(museum))
}
if (alone) {
  const q = insideOf(alone.rooms[0])
  ok('words without a name', q.line === `Indoors, ${alone.town}` && !q.room && houseOf(alone) === q.line && titled(alone.rooms[0]) === alone.rooms[0].name, world.buildings.map((b) => insideOf(b.rooms[0]).line).join('; '))
}
ok('nothing is said of the others', world.places.filter((p) => p.scene?.setting !== 'indoor').every((p) => !insideOf(p) && titled(p) === p.name))
console.warn = warn
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
