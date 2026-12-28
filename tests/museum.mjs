// Through all rooms of a building without a stop, on a page in Chrome: not one picture in which the eye is between the walls and the land outside is drawn.
//   node tests/museum.mjs <http://localhost:port/> [phone] [back] [slow] [late]     a dev server, or a build made with VITE_TRY=1. Needs a graphics card, about a minute.
// phone: 390x844 with a finger. back: from the last room to the first. slow: gently. late: nothing of the rooms' scans ever comes, as with a very bad connection.
import { start } from './browse.mjs'
const [url, ...how] = process.argv.slice(2), [phone, back, slow, late] = ['phone', 'back', 'slow', 'late'].map((w) => how.includes(w))
const t = await start('', process.env.OUT ?? 'out', phone, phone ? {} : { viewport: { width: 1440, height: 900 } })
const ready = () => t.page.waitForFunction(() => window.camino?.rig?.pose && !camino.rig.flying && camino.rig.running, null, { timeout: 45000 })
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
await t.page.goto(url); await ready()
const [from, to, first, rooms] = await t.js((back) => {
  const r = camino.rig, b = r.world.buildings.find((q) => q.rooms.length > 1), all = r.world.stops.map((p) => [p.id, r.stopOf(p)]).filter((q) => q[1]).sort((x, y) => x[1].u0 - y[1].u0)
  const i = all.findIndex((q) => q[0] === b.rooms[0].id), ends = [all[i - 1], all[i + b.rooms.length]], mid = ([, v]) => v.u0 + v.long / 2
  if (back) ends.reverse()
  return [mid(ends[0]), mid(ends[1]), ends[0][0], b.rooms.map((p) => p.id)]
}, back)
if (late) await t.page.route((u) => rooms.some((id) => u.pathname.includes(`splats/${id}`)), () => {})
await t.page.goto('about:blank'); await t.page.goto(url + '#' + first); await ready(); await t.wait(5000)
if (!phone) await t.page.mouse.move(720, 420)
await t.js((rooms) => {
  const sp = camino.splats, own = sp.update, ps = rooms.map((id) => camino.rig.world.byId.get(id)), stops = ps.map((p) => camino.rig.stopOf(p))
  let eye, last = performance.now()
  sp.update = function (d, v) { eye = v.eye; return own.call(this, d, v) }
  // A room of a house that opens has its walls whole as soon as the eye is well below its ceiling; above that one looks over them, down and up again.
  const under = (p, y) => sp.rooms.states.has(p.id) && y > p.room.top - 0.35
  window.__f = []
  const f = () => {
    const now = performance.now(), { u } = camino.rig
    const place = (p) => sp.live.get(p.id)?.group.position ?? { x: p.x - camino.origin.x, y: sp.base(p), z: p.z - camino.origin.z }
    const on = stops.findIndex((v) => u >= v.u0 && u <= v.u1)
    __f.push({ ms: now - last, u, on, seen: sp.live.get(ps[on]?.id)?.fx.t.value ?? 0, within: eye ? ps.findIndex((p) => sp.rooms.within(p, place(p), eye) && !under(p, eye.y - place(p).y)) : -1, land: !sp.rooms.inside })
    last = now
    requestAnimationFrame(f)
  }
  requestAnimationFrame(f)
}, rooms)
const D = back ? -1 : 1, way = (phone ? 300 : 480) * (slow ? 0.2 : 1)
for (let i = 0; i < 900; i++) {
  if (phone) await t.swipe(back ? [195, 260] : [195, 560], back ? [195, 260 + way] : [195, 560 - way], 6, 12)
  else await t.page.mouse.wheel(0, D * way)
  await t.wait(phone ? 120 : 170)
  if ((to - (await t.js(() => camino.rig.u))) * D < 200) break
}
const f = await t.js(() => __f), sum = (g) => Math.round(f.filter(g).reduce((a, q) => a + q.ms, 0))
for (const [i, id] of rooms.entries()) {
  const open = f.filter((q) => q.within === i && q.land).length
  ok(`${id}: no land while the eye is inside`, !open && f.some((q) => q.within === i), `${sum((q) => q.within === i)} ms inside, ${open} pictures with land; at the scan ${sum((q) => q.on === i)} ms, thin for ${sum((q) => q.on === i && q.seen < 0.95)} ms`)
}
await t.br.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
