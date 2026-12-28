// Numbers only, no drawing: do the settings of the studio hold when a scan is looked at closely? (docs/scene-settings.md)
//   node tests/settings.mjs
import { make, tour } from './load.mjs'
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  const { out, played } = await tour(aspect)
  ok(`${shape}: the walk by itself, then everything pressed in turn`, played > 5000 && out.every((r) => r.every(Number.isFinite)), `${out.length} frames, ${played} of them the walk by itself`)
}
const at = (m, p) => { const g = m.camera.position; return [g.x - p.x, g.y - (m.ground(p.x, p.z) + 1.5), g.z - p.z] } // metres from the place
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const run = (m, s, dt = 1 / 30) => { let r; for (let i = 0; i < s / dt; i++) r = m.step(dt); return r }
const ID = 'drone-0062'

for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  const view = { azimuth: -2, pitch: 0.4, distance: 70, focus: [12, 9, -20], fixed: true, portrait: { distance: 180, azimuth: 1, focus: [0, 14, 5] } }
  const set = (w) => Object.assign(w.byId.get(ID), { view })
  const m = await make(set, aspect), p = m.world.byId.get(ID)
  const v = aspect < 1 ? { ...view, ...view.portrait, distance: 180 * 1.12 } : view, c = Math.cos(v.pitch)
  const want = [v.focus[0] + Math.sin(v.azimuth) * c * v.distance, v.focus[1] + Math.sin(v.pitch) * v.distance, v.focus[2] + Math.cos(v.azimuth) * c * v.distance]
  m.rig.visit(p); run(m, 25); const link = at(m, p)
  ok(`${shape}: a link leads beside it, not to the chosen view`, m.get().mode === 'path' && m.rig.now.stop?.p === p && Math.hypot(link[0], link[2]) > 30 && far(link, want) > 20, `${Math.hypot(link[0], link[2]).toFixed(0)} m from the middle, ${far(link, want).toFixed(0)} m from the chosen view`)
  m.rig.enter(p); run(m, 12)
  ok(`${shape}: chosen view, entered`, far(at(m, p), want) < 0.02, `${far(at(m, p), want).toFixed(4)} m`)
  m.rig.zoom(1.02); run(m, 1); ok(`${shape}: one step back does not leave`, m.get().mode === 'place')
  // A view for phones only: computers arrive as if nothing had been chosen.
  const only = { fixed: true, azimuth: 1, pitch: 0.4, distance: 80, focus: [2, 9, 5] }
  const plain = await make(undefined, aspect), some = await make((w) => { const q = w.byId.get(ID); q.view = { ...q.view, portrait: only } }, aspect)
  for (const s of [plain, some]) { s.rig.pose.az = 1.23; s.rig.enter(s.world.byId.get(ID)); run(s, 12) }
  const [x, y] = [at(plain, plain.world.byId.get(ID)), at(some, some.world.byId.get(ID))]
  ok(`${shape}: a view for phones only`, aspect < 1 ? Math.abs(some.rig.pose.az - 1) < 1e-3 : far(x, y) < 1e-6, `${far(x, y).toFixed(3)} m from the usual arrival`)
}
{
  const limits = { yaw: [1, 0.5], pitch: [0.2, 0.6], distance: [30, 60] }
  const m = await make((w) => (w.byId.get(ID).scene = { limits })), p = m.world.byId.get(ID)
  m.rig.enter(p); run(m, 12); const start = m.rig.pose.dist
  let lo = 9, hi = -9, pl = 9, ph = -9, dl = 1e9
  for (let i = 0; i < 400; i++) { m.rig.orbit(Math.sin(i / 40) * 0.2, Math.cos(i / 25) * 0.1); m.rig.zoom(i % 80 < 40 ? 0.9 : 1.01); if (m.rig.goal.dist > 55) m.rig.goal.dist = 50; m.step(); lo = Math.min(lo, m.rig.goal.az); hi = Math.max(hi, m.rig.goal.az); pl = Math.min(pl, m.rig.goal.pitch); ph = Math.max(ph, m.rig.goal.pitch); dl = Math.min(dl, m.rig.goal.dist) }
  // They give a little while one pulls, and lead back afterwards.
  const [a, b] = [m.rig.goal.az, m.rig.goal.pitch]; run(m, 3); const g = m.rig.pose
  ok('limits give only a little', m.get().mode === 'place' && lo > 0.5 - 0.25 && hi < 1.5 + 0.25 && hi - lo > 0.99 && pl > 0.05 && ph < 0.8 && dl > 24, [lo, hi, pl, ph, dl].map((v) => v.toFixed(2)).join(' '))
  ok('and hold after letting go', g.az >= 0.5 - 0.01 && g.az <= 1.5 + 0.01 && g.pitch >= 0.2 - 0.01 && g.pitch <= 0.6 + 0.01 && g.dist >= 29.5, [a, b, g.az, g.pitch, g.dist].map((v) => v.toFixed(2)).join(' '))
  for (let i = 0; i < 40; i++) { m.rig.zoom(1.1); m.step() }
  run(m, 3); ok('zooming out ends at the farthest, or where the walk stood, and does not leave', m.get().mode === 'place' && m.rig.pose.dist < Math.max(61, start * 1.03), m.rig.pose.dist.toFixed(1))
}
{
  // Once round the place and a bit more, 40 m up. The middle views are not evenly spaced in time.
  const keys = [0, 0.1, 0.3, 0.5, 0.7, 0.85, 1].map((t) => { const a = 0.4 + t * 7; return { t, eye: [Math.sin(a) * 90, 45, Math.cos(a) * 90], look: [3, 8, -4] } })
  for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
    const m = await make((w) => (w.byId.get(ID).scene = { move: 'path', path: { seconds: 10, keys } }), aspect), p = m.world.byId.get(ID)
    m.rig.visit(p); run(m, 25)
    ok(`${shape}: a camera path does not play on the walk`, m.get().mode === 'path' && m.rig.now.stop?.p === p)
    ok(`${shape}: next and previous still lead on`, m.rig.neighbour(1) !== p && m.rig.neighbour(-1) !== p)
    // An old camera path is scrolled along now, from its first view to its last.
    const v = m.rig.stopOf(p), go = (e) => { m.rig.flight = undefined; m.rig.u = m.rig.uGoal = v.u0 + e * v.long; m.set({ mode: 'path' }); m.rig.put(); m.step(1e-4); return at(m, p) }
    const near = (e, k) => { const a = go(e), d = far(a, k.eye); return [d < 0.6 + (aspect < 1 ? 0.13 * far(k.eye, k.look) : 0), d.toFixed(2) + ' m'] }
    ok(`${shape}: scrolled in, it is at the first view`, ...near(0, keys[0])); ok(`${shape}: scrolled out, at the last`, ...near(1, keys[6]))
    go(0.4); m.rig.enter(p); run(m, 3); const c = at(m, p); run(m, 2)
    ok(`${shape}: explored, nothing plays by itself`, m.get().mode === 'place' && far(at(m, p), c) < 0.05)
  }
}
console.log(bad ? bad + ' BAD' : 'all fine'); process.exit(bad ? 1 : 0)
