// Is there a hole in the land anywhere, where the squares of scans meet each other or the map? Numbers only, no browser.
// Every scan with a square of land, every pair and every three whose squares overlap are laid on the real land: all there, one half way, for whoever
// looks closer, after one of them has gone, and two of a kind also in the other order, as whoever walks back meets them: then the other one lies on top.
// Lines are followed across them, and at every change from one piece to the next some land has to be
// drawn, and the open air above has to be shut off from the hollow under the land (seams() in grounded-page.ts). It also says how far the land
// that is seen jumps there, and how much a scan's own ground has moved because of the others,
// and whether two drone scans show the same ground while both stand.
// It does not draw: it works with the same corners, heights and rules as the graphics card, written down a second time in layers() of
// grounded-page.ts. So it checks that the rule in terrain.ts still reads as it did then. It does not see: colours and light, the coarser triangles of
// the map far away, joints between the blocks of the map itself, heights drawn larger than they are, places whose scan is not in the data given, and
// lines that run less than 5 m beside each other.
//   DATA=<folder of preview.py> node --max-old-space-size=5000 tests/seams.mjs [id ...] [--where] [--pairs] [--part=1/2]
import fs from 'node:fs'
import { site } from './load.mjs'
import { page } from './stand.mjs'
const { prepare, stand, seams, squares, under, shared } = page
const has = (k) => process.argv.includes('--' + k)
const names = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const [part, parts] = (process.argv.find((a) => a.startsWith('--part='))?.slice(7) ?? '1/1').split('/').map(Number)
/** Metres. A scan's own ground: at its rim the last hundredths of it are those of what lies there, which can be 10 m higher. */
const MOST = { hole: 0.005, step: 0.1, own: 0.25, /** Two drone scans have the same corners, see addPatch(): there nothing may move. */ drone: 0.02 }
const drone = (p) => p.id.startsWith('drone')
let bad = 0
const shader = fs.readFileSync(site + 'src/world/terrain.ts', 'utf8').replace(/\s+/g, ' ')
for (const rule of ['if (uCut[k].w > 0.5 && max(a.x, a.y) < uCut[k].z) discard;', 'if (k > uSelf && uCut[k].w > 0.5 && max(a.x, a.y) < uCut[k].z) discard;']) if (!shader.includes(rule)) { bad++; console.log(' BAD  the rule by which a piece of land is left out is another one now: change layers() in grounded-page.ts too') }
if ((shader.match(/discard;/g) ?? []).length !== 3) { bad++; console.log(' BAD  terrain.ts leaves out land by another rule as well') }
const kit = await prepare()
const all = squares(kit).filter((g, i) => (names.length ? names.every((n) => g.some((p) => p.id === n)) : i % parts === part - 1))
console.log(all.length, 'scans, pairs and threes')
if (has('pairs')) { for (const g of all) if (g.length > 1) console.log(' ', g.map((p) => p.id).join(' + ')); process.exit() }
let holes = 0, crossings = 0, most = 0
for (const g of all) {
  const lines = []
  let off = false, wrongs = 0
  const check = (how, s) => {
    const r = seams(kit.terrain, s.o)
    const wrong = r.hole > MOST.hole || r.bare || r.step > MOST.step
    off ||= !!wrong; holes += r.holes; crossings += r.spots; most = Math.max(most, r.step)
    const q = (v) => (r.steps[Math.floor(r.steps.length * v)] ?? 0).toFixed(3)
    if (wrong || g.length > 1) lines.push(`   ${how.padEnd(12)} hole ${r.hole >= 1e3 ? 'NO LAND' : r.hole.toFixed(3) + ' m'} at ${r.holes} of ${r.spots} crossings; what is seen jumps: half ${q(0.5)}, 95 % ${q(0.95)}, most ${r.step.toFixed(3)} m${has('where') ? ` hole @${r.at.map(Math.round)} step @${r.stepAt.map(Math.round)}` : ''}`)
  }
  const alone = new Map()
  if (g.length > 1) for (const p of g) { const s = await stand(kit, p, { beside: [] }); alone.set(p.id, under(kit, p.id)); s.dispose() }
  /** How far the ground of each has moved because of the others. */
  const moved = (list, how = '') => {
    const pair = list.length === 2 && list.every(drone), now = list.map((p) => under(kit, p.id))
    // The later one of two drone scans takes the corners of the first and keeps them: so it is held against itself after the first has left,
    // and against how it stands alone, with its own corners, only for the most of it.
    if (pair) kit.terrain.removePatch(list[0].id)
    for (const [i, p] of list.entries()) {
      const off = (was) => now[i].map((h, k) => Math.abs(h - was[k])).sort((a, b) => a - b)
      const free = drone(p) && list.some((q) => !drone(q)), own = off(alone.get(p.id)), d = pair && i ? off(under(kit, p.id)) : own, top = d.at(-1), most = own[Math.floor(own.length * 0.95)]
      // In a drone scan the ground of a phone scan is the better one, and the drone scan steps aside for it.
      if ((top > (pair ? MOST.drone : MOST.own) || most > MOST.own) && !free) wrongs++
      lines.push(`   the ground of ${p.id} itself moved${how}: half ${d[d.length >> 1].toFixed(3)}, most ${top.toFixed(3)} m${pair && i ? `; other corners than alone: 95 % ${most.toFixed(3)} m` : ''}${free ? ' (a phone scan stands in it)' : ''}`)
    }
  }
  for (const [how, forms, close] of g.length > 1 ? [['all there', [1, 1, 1]], ['first half', [0.5, 1, 1]], ['second half', [1, 0.5, 1]], ['closer', [1, 1, 1], true]] : [['there', [1]], ['closer', [1], true]]) {
    const s = await stand(kit, g[0], { beside: g.slice(1), forms, close })
    check(how, s)
    if (g.length > 1 && how === 'all there') {
      const drones = g.filter(drone)
      if (drones.length === 2) {
        const { share, aside } = shared(kit, drones[0].id, drones[1].id)
        // Only one of two drone scans may stand on the same ground: either one steps aside, or for visitors they end before they meet.
        if (share > 0.05 && !aside) off = true
        lines.push(`   they show ${(share * 100).toFixed(1)} % of the smaller one's ground twice; ${aside ? 'one of them steps aside' : 'both stand'}`)
      }
      moved(g)
      // One of them leaves, and the next picture has not begun yet. Then it has.
      kit.terrain.removePatch(g[0].id)
      kit.terrain.update(1 / 60, g[0].x, g[0].z, 8, s.o.x, s.o.z)
      check('first gone', s)
    }
    s.dispose()
  }
  if (g.length === 2 && drone(g[0]) === drone(g[1])) {
    const s = await stand(kit, g[1], { beside: [g[0]] })
    check('other order', s)
    moved([g[1], g[0]], ' in the other order')
    s.dispose()
  }
  if (wrongs) off = true
  if (off) bad++
  if (off || g.length > 1) { console.log(off ? ' BAD ' : '  ok ', g.map((p) => p.id).join(' + ')); for (const l of lines) console.log(l) }
}
console.log(`${crossings} crossings, ${holes} with a hole; the land that is seen jumps by at most ${most.toFixed(3)} m. ${bad ? bad + ' BAD' : 'All shut.'}`)
process.exit(bad ? 1 : 0)
