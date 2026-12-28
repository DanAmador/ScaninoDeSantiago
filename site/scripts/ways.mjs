// Where the camera of the walk goes at every phone scan, exactly as the page flies it (src/world/way.ts, track.ts): along the way that was
// chosen or worked out (scene.path), or round the view it is seen from; on a wide and on an upright screen, a little beyond both ends, and
// on the way in and out. pipeline/compress.py keeps every point that is seen from there. It asks for the names of the rules here as well.
//   node scripts/ways.mjs <out.json> <folder of journey.json and splat-info.json> [another folder, for what the first has not got]
// out: { rules: { phone, room, drone, clean }, ways: { id: [[east, up, south, and the direction it looks in, lens in degrees, 1: upright screen], ...] } }
// Metres of the place, as the scan was measured: before scene.shift. Only the scan itself counts, not its neighbours on the walk.
import fs from 'node:fs'
import path from 'node:path'
import { DRONE, PHONE, ROOM, load, named } from './rule.mjs'

const [out, ...folders] = process.argv.slice(2)
if (!folders.length) throw new Error('usage: ways.mjs <out.json> <folder of journey.json> [another folder]')
const read = (n) => fs.readFileSync(folders.map((d) => path.join(d, n)).find((f) => fs.existsSync(f)) ?? path.join(folders[0], n))
globalThis.read = read
const S = await load(`export { loadWorld } from './journey'; export { Way, lens } from './world/way'; export { shapeOf } from './world/shapes'; export { unspun } from './world/shift'`, path.dirname(out), {
  // The page asks its server for the files, this one the folder.
  plugins: [{ name: 'files', setup(b) { b.onResolve({ filter: /\/net$/ }, () => ({ path: 'net', namespace: 'x' })); b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({ contents: `export const file = async (u) => globalThis.read(u.split('/data/')[1])` })) } }],
})
const world = await S.loadWorld()

/** Radians, or as much passing in the picture, from one look to the next; and so many looks at least and at most. */
const [STEP, LEAST, MOST] = [0.16, 9, 30]
const near = (v, k) => Math.round(v * k) / k + 0
const ways = {}
for (const p of world.places) {
  if (!p.splat || !p.transform || p.transformCertain !== false) continue
  const row = (ways[p.id] = [])
  for (const [aspect, tall, step] of [[1.75, false, STEP], [0.46, true, STEP * 1.6]]) {
    // Without its neighbours: they only change the way there, seen from far off.
    const way = new S.Way(world.route, [], aspect)
    const { track } = way.place({ p, shape: S.shapeOf(p, world.info[p.splat.url], tall) })
    const n = Math.min(MOST, Math.max(LEAST, Math.ceil(track.long / step) + 1))
    const add = (t, away = 1) => {
      const { eye, look, lens } = track.at(t)
      const e = eye.map((v, k) => look[k] + (v - look[k]) * away)
      const [a, b] = [e, look].map((v) => S.unspun(v, p.scene?.shift))
      const d = b.map((v, k) => v - a[k]), l = Math.hypot(...d) || 1
      // The distance to what it looks at goes with the direction.
      row.push([...a.map((v) => near(v, 1000)), ...d.map((v) => near(v, 1000)), near(S.lens(tall, 1, lens), 10), +tall])
      if (!(l > 0) || row.at(-1).some((v) => !Number.isFinite(v))) throw new Error(`the way at ${p.id} is no way`)
    }
    for (let i = 0; i < n; i++) add(i / (n - 1))
    for (const t of [-0.1, 1.1]) add(t)
    for (const t of [0, 1]) add(t, 1.8)
  }
}
fs.writeFileSync(out, JSON.stringify({ rules: { phone: await named('shown-phone.mjs', PHONE), room: await named('shown-room.mjs', ROOM), drone: await named('shown.mjs', DRONE), clean: await named('clean.mjs') }, ways }))
console.log(`${Object.keys(ways).length} ways, ${Object.values(ways).reduce((n, w) => n + w.length, 0)} looks`)
