// The look into a room from above, and the ways down into it and up again (site/src/world/inside.ts, way.ts, house.ts). Numbers only, no browser.
//   node tests/above.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { make, site } from './load.mjs'

let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const journey = JSON.parse(fs.readFileSync(process.env.JOURNEY || site + 'public/data/journey.json', 'utf8'))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'above-'))
const use = (j) => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(j)); process.env.JOURNEY = f }
const js = path.join(dir, 'inside.mjs')
await createRequire(site + 'package.json')('esbuild').build({ stdin: { contents: `export * from './src/world/inside'; export { along, beyond } from './src/world/room'; export { unspun } from './src/world/shift'; export { boxes, shape } from './src/world/house'`, resolveDir: site, loader: 'ts' }, outfile: js, bundle: true, format: 'esm', platform: 'browser', define: { 'import.meta.env': '{}', 'import.meta.env.BASE_URL': '"/"', __STUDIO__: 'false' }, external: ['@sparkjsdev/spark'], logLevel: 'error' })
const I = await import(pathToFileURL(js))

const bare = structuredClone(journey)
for (const p of bare.places) if (p.room?.over) delete p.room.over
// Those of a building with several rooms are looked into together (building.mjs). Of the others every one with walls has the parts here.
const several = new Set(journey.buildings.filter((b) => b.stops.length > 1 && b.footprint?.roof).flatMap((b) => b.stops)), every = structuredClone(journey)
for (const p of every.places) if (p.room && !several.has(p.id)) p.room.over = true

const box = [[0, 0], [4, 0], [4, 3], [0, 3]], ell = [[0, 0], [4, 0], [4, 4], [2, 4], [2, 2], [0, 2]]
ok('one roof over a box, two over an L', I.boxes(box).length === 1 && I.boxes(ell).length === 2)
ok('where the outline has no straight corner either', I.boxes([[0, 0], [4, 0], [4, 1], [3, 1], [3, 2], [4, 2], [4, 3], [0, 3]]).length === 3)

const stand = async (j, aspect) => { use(j); const m = await make(undefined, aspect); m.set({ mode: 'path' }); m.step(1 / 60); return m }
const nums = (p) => [p.x, p.z, p.dist, p.az, p.pitch, p.lift, p.lens ?? 0]
for (const [shape, aspect] of [['wide', 1.6], ['upright', 390 / 844]]) {
  const [a, b, all] = [await stand(bare, aspect), await stand(journey, aspect), await stand(every, aspect)]
  const old = new Map(a.rig.way.stops.map((v) => [v.p.id, v])), pose = (v) => JSON.stringify([v.s, v.long, v.most, v.pose, v.in.pose, v.out.pose, v.full])
  const others = b.rig.way.stops.filter((v) => !v.over)
  ok(`${shape}: every other stop keeps pose and length, number for number`, others.length > 40 && others.every((v) => pose(v) === pose(old.get(v.p.id)) && v.d0 === v.u0 && v.d1 === v.u1), `${others.length} stops`)
  const overs = b.rig.way.stops.filter((v) => v.over && !several.has(v.p.id))
  ok(`${shape}: there are rooms to look into`, overs.length === journey.places.filter((p) => p.room?.over).length && overs.length > 0, overs.map((v) => v.p.id.slice(5)).join(', '))
  ok(`${shape}: and the way along those is the one it was`, overs.every((v) => { const q = old.get(v.p.id); return q.long === v.long && [0, 0.3, 1].every((t) => JSON.stringify(q.track.at(t)) === JSON.stringify(v.track.at(t))) }))

  for (const v of [...overs, ...all.rig.way.stops.filter((q) => q.over && !several.has(q.p.id) && !overs.some((o) => o.p.id === q.p.id))]) {
    const w = overs.includes(v) ? b : all, way = w.rig.way, room = I.overOf(v.p), { walls, high, sides } = I.hull(room), name = `${shape}: ${v.p.id.slice(5)}`, mine = overs.includes(v)
    /** Eye in the axes of the room, and how its house stands. */
    const at = (u) => {
      const q = way.look(u).pose, c = Math.cos(q.pitch), rise = q.lift - w.rig.base(v.p)
      const eye = I.along(room, I.unspun([q.x + Math.sin(q.az) * c * q.dist - v.p.x, rise + Math.sin(q.pitch) * q.dist, q.z + Math.cos(q.az) * c * q.dist - v.p.z], v.p.scene.shift))
      return { q, eye, state: I.stateOf(room, eye, v.full) }
    }
    const us = Array.from({ length: Math.ceil((v.d1 - v.d0) / 10) + 1 }, (_, i) => Math.min(v.d1, v.d0 + i * 10)), row = us.map(at)
    ok(`${name}: the same picture and the same house at the same spot, whichever way`, JSON.stringify([...us].reverse().map(at).reverse()) === JSON.stringify(row))
    const step = (f) => Math.max(...row.slice(1).map((r, i) => f(row[i], r)))
    const eyes = step((p, r) => Math.hypot(...p.eye.map((e, i) => e - r.eye[i])) / Math.max(1, r.q.dist)), turned = step((p, r) => Math.abs(Math.atan2(Math.sin(p.q.az - r.q.az), Math.cos(p.q.az - r.q.az))) + Math.abs(p.q.pitch - r.q.pitch))
    ok(`${name}: no jump on the way down or up`, eyes < 0.06 && turned < 0.05, `at most ${(eyes * 100).toFixed(1)} % of the distance and ${(turned * 57.3).toFixed(1)} degrees in 10 of scrolling`)
    // Of the rooms that are not opened yet only said: the walls of a hall as high as a church grow fast.
    const grows = step((p, r) => Math.max(Math.abs(p.state.roof - r.state.roof), Math.abs(p.state.ceiling - r.state.ceiling), ...p.state.walls.map((h, i) => Math.abs(h - r.state.walls[i]) / (high - room.floor))))
    ok(`${name}: nor of roof and walls`, !mine || grows < 0.2, `at most ${(grows * 100).toFixed(0)} % in 10 of scrolling`)
    const [first, last] = [at(v.d0 + 700), at(v.d1 - 700)]
    ok(`${name}: from above the roof is gone, the walls towards the eye are low and the others are not`, [first, last].every(({ state: s, eye }) => s.roof === 1 && s.ceiling === 0 && s.cut < room.top && s.walls.some((h) => h < I.LOW + 0.01) && s.walls.some((h) => h > I.LOW + 0.5) && sides.every(({ at: [x, z], out }, i) => (eye[0] - x) * out[0] + (eye[2] - z) * out[1] < 0.1 || s.walls[i] < I.LOW + 0.01)))
    const inside = us.map((u, i) => [u, row[i]]).filter(([u]) => u >= v.u0 && u <= v.u1)
    ok(`${name}: along the way it is whole around the eye`, inside.every(([, r]) => r.state.full && r.state.cut > 100 && I.beyond(walls, r.eye[0], r.eye[2]) < 0))
    // The eye never goes through a wall: near one it is above it.
    const through = row.filter(({ eye: [x, y, z], state: s }) => sides.some(({ at: p, out }, i) => {
      const n = walls[(i + 1) % walls.length], l = Math.hypot(n[0] - p[0], n[1] - p[1]), t = ((x - p[0]) * (n[0] - p[0]) + (z - p[1]) * (n[1] - p[1])) / l, d = (x - p[0]) * out[0] + (z - p[1]) * out[1]
      return t > -0.2 && t < l + 0.2 && d > -0.2 && d < I.THICK + 0.2 && y - room.floor < s.walls[i] + 0.2
    }))
    ok(`${name}: the eye goes over the walls, not through them`, !through.length, through.length ? `${through.length} spots` : '')
    // Only a step nearer, no zoom: the lens stays that of the page until the way along the scan has one of its own.
    const [p, q] = [nums(first.q)[6], nums(at(v.u0).q)[6]]
    ok(`${name}: no other lens than those of the page and of its way`, row.every((r) => { const l = nums(r.q)[6]; return !l || !p || !q || (l >= Math.min(p, q) - 1e-6 && l <= Math.max(p, q) + 1e-6) || mine === false }))
    ok(`${name}: a link says the same on every screen`, us.every((u) => Math.abs(way.spot(way.mark(u)) - u) < 1e-6))
    const far = I.stateOf(room, [...[0, 0, 0]].map((_, i) => (i === 1 ? 2.3 * v.full : 0)), v.full)
    ok(`${name}: from afar it is closed`, far.roof === 0 && far.walls.every((h) => Math.abs(h - (high - room.floor)) < 1e-9))
  }
  ok(`${shape}: marks from before are still read`, b.rig.way.stops.every((v) => Math.abs(b.rig.way.spot({ id: v.p.id, stay: true, e: 0.5 }) - (v.u0 + v.u1) / 2) < 1e-6 && b.rig.way.spot({ id: v.p.id, stay: false, e: 1 }) <= v.d0 + 1e-6))
}
fs.rmSync(dir, { recursive: true, force: true })
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
