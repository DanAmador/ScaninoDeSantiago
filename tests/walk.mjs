// Numbers only, no drawing: scrolls the whole route there and back, on a wide and an upright screen, and looks at every single
// picture. The camera never enters a scan, never jumps, comes down to every stop and climbs out again; the land is never told
// to go.   node tests/walk.mjs [-v]
import { make } from './load.mjs'
const verbose = process.argv.includes('-v')
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }

for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  const m = await make(undefined, aspect), { rig, camera, ground, U } = m
  m.set({ mode: 'path' })
  m.step(1 / 60)
  // Some paths lead through their scan on purpose: rooms, and places between walls.
  const through = rig.stops.filter((v) => v.chosen && Array.from({ length: 33 }, (_, i) => v.track.at(i / 32).eye).some((e) => Math.hypot(e[0] - v.shape.focus[0], e[2] - v.shape.focus[2]) < v.shape.edge && e[1] < v.shape.tall * 1.15 + 2))
  if (through.length) console.log(' the path leads through:', through.map((v) => v.p.id).join(', '))
  const reach = rig.stops.filter((v) => !through.includes(v)).map((v) => ({ v, x: v.p.x + v.shape.focus[0], z: v.p.z + v.shape.focus[2], r: v.shape.edge, top: v.shape.tall * 1.15 }))
  // A drone scan is not drawn while one is at a phone scan that stands in it.
  const gives = (q) => { const p = rig.now.by?.p; return p && q.v.p.id.startsWith('drone') && !p.id.startsWith('drone') && Math.hypot(q.x - p.x, q.z - p.z) < q.r }
  const entered = new Map(), near = new Map()
  let frames = 0, jump = 0, where = '', gone = 0, low = 1e9, modes = new Set(), up = 0
  const look = () => {
    frames++
    const c = camera.position
    for (const q of reach) {
      const d = Math.hypot(c.x - q.x, c.z - q.z)
      if (d > 3000) continue
      const up = c.y - ground(q.x, q.z)
      if (d < q.r && up < q.top && !gives(q)) entered.set(q.v.p.id, `${rig.now.by?.p.id} at ${d.toFixed(1)} of ${q.r.toFixed(1)} m, ${up.toFixed(1)} up`)
    }
    if (U.uRoom.value || rig.room || 'uInside' in U || 'uPlaceGone' in U) gone++
    modes.add(m.get().mode)
    low = Math.min(low, c.y - ground(c.x, c.z))
    if (rig.now.stop) near.set(rig.now.stop.p.id, Math.min(near.get(rig.now.stop.p.id) ?? 1e9, rig.pose.dist))
  }
  const scroll = (dir) => {
    // As fast as somebody can turn the wheel, and slowly close to a scan; one picture every 1/30 s.
    for (let guard = 0; guard < 4e5 && (dir > 0 ? rig.u < rig.end - 5 : rig.u > 5); guard++) {
      rig.walk(dir * (rig.now.near > 0.3 ? 40 : 160))
      const a = { ...rig.pose }
      m.step(1 / 30)
      const b = rig.pose, by = Math.min(a.dist, b.dist)
      const j = Math.max(Math.hypot(a.x - b.x, a.z - b.z) / by, Math.abs(Math.log(a.dist / b.dist)), Math.abs(Math.atan2(Math.sin(a.az - b.az), Math.cos(a.az - b.az))), Math.abs(a.pitch - b.pitch))
      if (j > jump) { jump = j; where = `${rig.now.by?.p.id} u ${rig.u.toFixed(0)} ${rig['way'].legs.find((l) => rig.u <= l.u1)?.short ? 'hop' : 'leg'}, seen from ${a.dist.toFixed(0)} and ${b.dist.toFixed(0)} m, moved ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(1)} m` }
      look()
    }
  }
  scroll(1); const end = rig.s; scroll(-1)
  console.log(`${shape}: ${frames} pictures, ${rig.stops.length} scans, ${Math.round(rig.end)} of scrolling`)
  ok('the whole way there and back', end > rig['world'].route.length - 15 && rig.s < Math.max(15, rig.stops[0].s + 1), `${end.toFixed(0)} of ${rig['world'].route.length.toFixed(0)}, back to ${rig.s.toFixed(0)}`)
  ok('never inside a scan', entered.size === 0, [...entered].slice(0, 12).map((q) => q.join(': ')).join('; '))
  ok('the land is never told to go', gone === 0)
  ok('scrolling never looks closely', [...modes].join() === 'path')
  ok('never on the ground', low >= 0.2, low.toFixed(2) + ' m')
  ok('no jumps between two pictures', jump < 0.2, `${jump.toFixed(3)} at ${where}`)
  ok('comes down to every scan', rig.stops.every((v) => near.get(v.p.id) < v.pose.dist * 1.12))
  // The other ways to get somewhere end beside the scan as well.
  entered.clear()
  for (const how of ['Next', 'link', 'watching']) {
    rig.u = rig.uGoal = 0
    if (how === 'watching') { m.get().playing || rig.togglePlay(); for (let i = 0; i < 30 * 200; i++) { m.step(1 / 30); look() } rig.stop() }
    else for (const v of rig.stops) { how === 'Next' ? rig.visit(rig.neighbour(1) ?? v.p) : rig.arrive({ place: v.p }); for (let i = 0; i < 30 * 8; i++) { m.step(1 / 30); if (!rig['flight']) look() } }
  }
  ok('Next, links and watching stay outside', entered.size === 0, [...entered].slice(0, 8).map((q) => q.join(': ')).join('; '))
  // Going closer is a choice, and there is a way back to the same spot.
  const v = rig.stops[5]; rig.visit(v.p); for (let i = 0; i < 300; i++) m.step(1 / 30)
  const u = rig.u, was = rig.pose.dist; rig.enter(v.p); for (let i = 0; i < 300; i++) m.step(1 / 30)
  const close = rig.pose.dist; rig.leave(); for (let i = 0; i < 300; i++) m.step(1 / 30)
  ok('looking closely stays beside it and leads back', close < 1.1 * was && m.get().mode === 'path' && Math.abs(rig.u - u) < 1 && Math.abs(rig.pose.dist - was) < 0.05 * was, `${was.toFixed(1)} -> ${close.toFixed(1)} -> ${rig.pose.dist.toFixed(1)} m`)
  if (verbose) for (const v of rig.stops) console.log(v.p.id.padEnd(30), 'from', v.pose.dist.toFixed(1).padStart(6), 'across', v.shape.across.toFixed(1), 'tall', v.shape.tall.toFixed(1), 'edge', v.shape.edge.toFixed(1), 'off path', v.off.toFixed(0), 'u', v.u0.toFixed(0))
}
process.exit(bad ? 1 : 0)
