// Towns where paths meet: the order of the walk, the way back to such a town, its words, its links and its place on the strip; and a second path, invented
// here, that meets the first one in Santiago. Numbers only, no browser.   node --max-old-space-size=6000 tests/hub.mjs
// JOURNEY=<journey.json> DATA=<folder> as in load.mjs. The rules of the pipeline itself: python -B tests/test_hubs.py
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { land, loadWorld, make, real, site } from './load.mjs'

let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const file = process.env.JOURNEY || (process.env.DATA && fs.existsSync(process.env.DATA + '/journey.json') ? process.env.DATA + '/journey.json' : site + 'public/data/journey.json')
const journey = JSON.parse(fs.readFileSync(file, 'utf8')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'))
const use = (j) => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(j)); process.env.JOURNEY = f }
const load = async (j) => { use(j); return loadWorld() }
const js = path.join(dir, 'words.mjs')
await createRequire(site + 'package.json')('esbuild').build({ stdin: { contents: `export * from './src/ui/words'; export * from './src/ui/strip'; export { locate, dayOf, chaptersOf, besides } from './src/journey'`, resolveDir: site, loader: 'ts' }, outfile: js, bundle: true, format: 'esm', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, logLevel: 'error' })
const { whereOf, datesOf, stripOf, locate, dayOf, chaptersOf, chapterAt, arrivalOf, STEP } = await import(pathToFileURL(js))
const warned = [], warn = console.warn
console.warn = (...a) => warned.push(a.join(' '))

const shown = journey.places.filter((p) => p.display !== 'none' && p.assets.length).map((p) => p.id)
const [EVENING, ROOMS] = [['luma-compostela-stairs', 'luma-cathedral-santiago-side'], ['luma-gallego-boats', 'luma-baskets', 'luma-galician-spring-costumes', 'luma-facistol', 'luma-carts']]
const LAST = [...ROOMS, ...(shown.includes('drone-0103') ? ['drone-0103'] : [])], meets = new Set([...EVENING, ...LAST])
const plain = structuredClone(journey)
delete plain.hubs; delete plain.paths[0].visits

// ---- the first path, on the real land
const world = await load(journey), old = await load(plain), on = await land(world), { route } = world, L = route.length, n = route.stages.length
const ids = world.stops.map((p) => p.id), at = (id) => world.byId.get(id), i12 = route.stages.findIndex((s) => s.id === 'stage-12')
ok('the order of the walk', JSON.stringify(ids.slice(-LAST.length)) === JSON.stringify(LAST) && ids[ids.indexOf(EVENING[0]) - 1] === 'luma-sanatorio-psiquaitrico' && ids[ids.indexOf(EVENING[0]) + 1] === EVENING[1] && ids[ids.indexOf(EVENING[1]) + 1] === 'luma-goal-obelisk')
ok('all others keep their order', JSON.stringify(ids.filter((i) => !meets.has(i))) === JSON.stringify(old.stops.map((p) => p.id).filter((i) => !meets.has(i))))
ok('by the clock from the first scan to the last in Santiago', [...EVENING, ...LAST].every((id, i, a) => !i || at(a[i - 1]).when < at(id).when))
ok('metre by metre behind the end of the day before', EVENING.every((id, k) => Math.abs(at(id).s - route.stageEnd(i12) - k - 1) < 1e-6) && LAST.every((id, k) => Math.abs(at(id).s - L - k - 1) < 1e-6) && at(EVENING[1]).s < route.stageStart(i12 + 1), `the 19th begins ${(route.stageStart(i12 + 1) - route.stageEnd(i12)).toFixed(0)} m further`)
ok('where the path passes them is known as before', [...meets].every((id) => at(id).pass === old.byId.get(id).s) && world.places.every((p) => meets.has(p.id) || p.pass === p.s))
ok('407 km, 19 days, and as many places as there are scans', Math.round(route.km.at(-1)) === 407 && n === 19 && world.places.filter((p) => p.splat).length === shown.length, shown.length)
const flat = (v, all = true) => JSON.stringify([v.long, v.pose, v.in.pose, v.out.pose, v.best, ...(all ? [v.s, v.in, v.out] : [])])
const eye = (p) => { const c = p.dist * Math.cos(p.pitch); return [p.x + Math.sin(p.az) * c, p.z + Math.cos(p.az) * c, p.dist * Math.sin(p.pitch) + p.lift + on.height(p.x, p.z)] }
const stir = (rig, u, h = 10) => { const [p, q] = [rig.picture(u).pose, rig.picture(u + h).pose], [x, y] = [eye(p), eye(q)]; return Math.max(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(...x.map((k, i) => k - y[i]))) / Math.min(p.dist, q.dist) / h }
const quickest = (rig, a, b) => { let m = 0; for (let u = a; u < b - 10; u += 20) m = Math.max(m, stir(rig, u)); return m }
for (const [shape, aspect] of [['wide', 1.6], ['upright', 390 / 844]]) {
  console.log(shape)
  const { rig, get, set, camera, height } = await real(world, on, aspect), was = (await real(old, on, aspect)).rig
  const S = (id) => rig.stops.find((v) => v.p.id === id), before = new Map(was.stops.map((v) => [v.p.id, v]))
  ok('the walk goes in the order of the data, always further on', JSON.stringify(rig.stops.map((v) => v.p.id)) === JSON.stringify(ids) && rig.stops.every((v, i) => !i || v.s > rig.stops[i - 1].s && v.u0 > rig.stops[i - 1].u1 - 1e-6 || v.s === rig.stops[i - 1].s && !meets.has(v.p.id)))
  ok('every scan that does not move keeps view, length and place', rig.stops.every((v) => meets.has(v.p.id) || flat(v) === flat(before.get(v.p.id))))
  ok('and those that move keep view and length', [...meets].every((id) => flat(S(id), false) === flat(before.get(id), false)))
  const [a, b, end] = [S('drone-0098') ?? rig.stops.at(-LAST.length - 1), S(LAST[0]), rig.stops.at(-1)]
  const fast = quickest(rig, a.u1, b.d0), top = rig.picture((a.u1 + b.d0) / 2)
  ok('one arch leads back over the land', b.d0 - a.u1 > (b.d0 < b.u0 ? 10000 : 11000) && b.d0 - a.u1 < 14000 && fast < 0.002 && top.pose.dist > (b.d0 < b.u0 ? 25000 : 40000), `${Math.round(b.d0 - a.u1)} of scrolling, ${fast.toFixed(5)} at the quickest, ${Math.round(top.pose.dist / 1000)} km off at the top`)
  // It ends sooner where one looks into a house from above first.
  let at_ = 0
  ok('the kilometres are full before the camera is far, and never go back', (() => { let [s, full] = [0, 0]; for (let u = a.u1; u <= b.d0; u += 20) { const m = rig.picture(u); if (m.s < s - 1e-6) return false; s = m.s; if (!full && s >= L) full = (u - a.u1) / (b.d0 - a.u1) } at_ = full; return full > (b.d0 < b.u0 ? 0.1 : 0.15) && full < (b.d0 < b.u0 ? 0.5 : 0.45) })(), at_.toFixed(2))
  ok('metres lead to the spot they came from', Array.from({ length: 41 }, (_, k) => a.u1 + ((b.d0 - a.u1) * (k + 0.5)) / 41).every((u) => Math.abs(rig.way.of(rig.way.look(u).s) - u) < 2))
  const rise = quickest(rig, end.d1, rig.end), joint = [-60, -30, -15, 0, 20, 60, 200].map((d) => stir(rig, end.d1 + d))
  ok('from the last scan it rises without a stop and without haste', rise < 0.002 && joint.every((v) => v > (end.d1 > end.u1 ? 0.00002 : 0.00012)), `${Math.round(rig.end - rig.way.end)} of scrolling, ${rise.toFixed(5)} at the quickest, round the joint ${joint.map((v) => v.toFixed(5)).join(' ')}`)
  // Forwards and backwards by hand over it: the same picture at the same spot.
  set({ mode: 'path', ready: true, playing: false, active: undefined })
  const step = (n = 1) => { for (let i = 0; i < n; i++) rig.update(1 / 60, camera, height, () => 1, { x: 0, z: 0 }) }
  const go = (from, to) => { rig.u = rig.uGoal = from; rig.put(); const row = []; for (let i = 0; i < 9000 && (to - rig.u) * (to - from) > 1; i++) { rig.uGoal = to; step(); row.push([rig.u, eye(rig.pose), eye(rig.picture(rig.u).pose), rig.pose.dist]) } return row }
  const off = (row) => Math.max(...row.map(([, p, q, d]) => Math.hypot(...p.map((v, i) => v - q[i])) / d))
  const [there, home] = [go(a.u1, b.u0), go(b.u0, a.u1)]
  ok('the same picture forwards and backwards', there.length > 100 && home.length > 100 && off(there) < 1e-3 && off(home) < 1e-3, `${(there.length / 60).toFixed(1)} s there for a wild hand`)

  // ---- what is said, spot by spot
  const says = (u) => { rig.u = rig.uGoal = u; rig.put(); const m = rig.now, p = m.near > 0.72 ? m.by?.p : undefined; set({ active: p?.id }); return { ...whereOf(world, rig.stage, route.at(rig.s).km, rig.town, p), stage: rig.stage + 1, town: rig.town, beside: rig.around } }
  const mid = (id) => (S(id).u0 + S(id).u1) / 2
  const is = (what, u, w) => { const q = says(u); ok(what, Object.entries(w).every(([k, v]) => (k === 'title' ? v.test(q.title) : q[k] === v)) && q.beside.back === q.back && q.beside.on === q.on, `${q.title}, ${q.leads}; ${q.said}`) }
  is('at the stairs it is day 12', mid(EVENING[0]), { title: /^Day 12 of 19$/, stage: 12, walked: true, back: 10, on: 12, said: 'Day 12, 279 of 407 km' })
  is('at the cathedral it is the 18th', mid(EVENING[1]), { title: /^Sun,? 18 Aug$/, stage: 12, walked: false, leads: 'In Santiago de Compostela', back: 11, on: 12, said: 'In Santiago de Compostela, 279 of 407 km' })
  is('day 13 begins behind the cathedral', rig.dawn(i12 + 1), { title: /^Day 13 of 19$/, stage: 13, back: 11, on: 13 })
  ok('and behind its name', rig.dawn(i12 + 1) > S(EVENING[1]).u1 && rig.way.look(rig.dawn(i12 + 1)).near <= 0.72)
  for (const [what, u] of [['before', S(EVENING[1]).u0 - 400], ['behind', S(EVENING[1]).u1 + 400]]) is(`a little ${what} the cathedral its name is still there, and its date`, u, { title: /^Sun,? 18 Aug$/, stage: 12, walked: false, back: 11, on: 12 })
  // By hand there and back: whoever reads the name of a scan reads its date in the day line, picture by picture.
  const read = (from, to) => { rig.u = rig.uGoal = from; rig.put(); set({ active: undefined }); let [n, wrong] = [0, 0]; for (let i = 0; i < 9000 && (to - rig.u) * (to - from) > 1; i++) { rig.uGoal = to; step(); const p = at(get().active), q = whereOf(world, rig.stage, 279, rig.town, p); if (p?.visit) { n++; if (q.walked !== (p.id === EVENING[0]) || rig.stage !== i12) wrong++ } } return [n, wrong] }
  for (const [what, a, b] of [['forwards', S(EVENING[0]).u0 - 2500, S(EVENING[1]).u1 + 2500], ['backwards', S(EVENING[1]).u1 + 2500, S(EVENING[0]).u0 - 2500]]) { const [n, wrong] = read(a, b); ok(`name and day line agree, ${what}`, n > 60 && !wrong, `${n} pictures`) }
  const clock = (u) => { says(u); return !rig.rests }
  ok('no clock and no pace between the two scans in town, on both sides of it as ever', !clock((S(EVENING[0]).u1 + S(EVENING[1]).u0) / 2) && clock(S(EVENING[0]).u0 - 3000) && clock(rig.dawn(i12 + 1) + 1500) && rig.rests === false)
  // What the camera comes down to is made ready before.
  const comes = (u) => { rig.u = rig.uGoal = u; rig.put(); return rig.coming() }, near = (p, v) => !!p && Math.hypot(p.x - v.p.x, p.z - v.p.z) < 3000 && p.dist < 7000
  ok('land and houses at both ends of the way back are asked for all along it', [-0.05, 0, 0.3, 0.5, 0.7, 1].every((k) => { const c = comes(a.u1 + (b.d0 - a.u1) * k); return c.length === 2 && near(c[0], a) && near(c[1], b) }))
  ok('and those below the rise', [0.05, 0.5, 1].every((k) => { const c = comes(end.d1 + (rig.end - end.d1) * k); return c.length === 1 && near(c[0], end) }))
  ok('elsewhere only what is around', rig.stops.every((v) => v === a || v === b || !comes(mid(v.p.id)).length || v.u1 > a.u0 - 3000 && v.u0 < b.d0))
  is('up to the top of the way back it is day 19', a.u1 + (b.d0 - a.u1) * 0.44, { title: /^Day 19 of 19$/, back: 17, on: 19 })
  const back = { title: /^Tue,? 27 Aug$/, walked: false, leads: 'Back in Santiago', back: 18, on: undefined, said: 'Back in Santiago, after 407 km' }
  is('from there on it is the 27th', a.u1 + (b.u0 - a.u1) * 0.56, back)
  for (const id of LAST) is(id, mid(id), back)
  is('and so it is until the end', end.u1 + 3000, back)
  // N, P and the links.
  set({ mode: 'path', active: undefined })
  const wait = (s) => step(s * 60)
  rig.toDay(18); wait(8); rig.day(1); wait(8)
  ok('N leads from day 19 back to Santiago, with a small title', rig.visiting === S(LAST[0]) && rig.begun?.visit === chaptersOf(world)[0] && rig.begun.brief)
  rig.day(1); wait(8); ok('and no further', rig.visiting === S(LAST[0]))
  rig.day(-1); wait(8); ok('P leads to the start of day 19', rig.stage === 18 && !rig.town && rig.s - route.stageStart(18) < 400)
  rig.toDay(17); wait(8); rig.day(1); wait(0.1); rig.day(1); wait(8); ok('two presses go over day 19', rig.visiting === S(LAST[0]))
  rig.visit(at(EVENING[1])); wait(8); rig.day(-1); wait(8); ok('P leads from the 18th to the start of day 12', rig.stage === 11 && rig.s - route.stageStart(11) < 400, rig.s - route.stageStart(11))
  rig.arrive(locate(world, '#back-in-santiago')); wait(8); ok('the link leads to its first scan', rig.visiting === S(LAST[0]))
  const mark = rig.mark
  ok('after a fall the walk goes on in Santiago, not in Muxía', rig.resume(mark, locate(world, '#back-in-santiago')) && !rig.resume(mark, locate(world, '#stage-19')) && !rig.resume(mark, { place: a.p }))
  rig.jump(1e9); wait(8); ok('the slider reaches the last scan', rig.visiting === end || Math.abs(rig.u - end.u0) < 1)
  rig.behind(at(ROOMS.at(-1))); wait(8); ok('past the other rooms is behind the last of them', rig.u > S(ROOMS.at(-1)).u1 && (LAST.length === ROOMS.length || rig.u < end.u0))
  rig.finish(); wait(8); ok('the end', rig.now.up === 1 && get().mode === 'path')
}

// ---- links, days and the strip
ok('old links go on', world.places.every((p) => locate(world, '#' + p.id)?.place === p) && locate(world, '#museo-do-pobo-galego').place.id === ROOMS[0] && route.stages.every((s, i) => locate(world, '#' + s.id)?.day === i))
ok('new ones', locate(world, '#back-in-santiago').place.id === LAST[0] && locate(world, '#santiago') === undefined)
ok('no name of a link is there twice', (() => { const all = [...journey.places, ...journey.stages, ...journey.buildings, ...journey.hubs, ...journey.paths.flatMap((p) => p.visits.filter((v) => v.id))].map((q) => q.id); return new Set(all).size === all.length })())
ok('the days have them where they belong', EVENING.every((id) => dayOf(world, at(id)) === i12) && world.places.every((p) => meets.has(p.id) || dayOf(world, p) === route.stages.findIndex((s) => s.id === p.stage)))
ok('a chapter by its number', chapterAt(world, 18).name === 'Day 19' && chapterAt(world, 19).name === 'Back in Santiago' && /27 August$/.test(datesOf(chaptersOf(world)[0])), datesOf(chaptersOf(world)[0]))
ok('the arrival stays where the path comes into town', JSON.stringify(arrivalOf(world)) === JSON.stringify(arrivalOf(old)) && arrivalOf(world).s < at(EVENING[0]).s)
for (const width of [350, 900, 1600]) {
  const r = stripOf(world, width), all = Array.from({ length: 200 }, (_, i) => (i * L) / 199).concat(LAST.map((id) => at(id).s)), x = LAST.map((id) => r.at(at(id).s) * width)
  ok(`the strip, ${width} wide: every spot lies where a press finds it`, all.every((s) => Math.abs(r.from(r.at(s)) - s) < 1e-3) && all.every((s, i) => !i || r.at(s) > r.at(all[i - 1])) && all.every((s) => Math.abs(r.back(r.step(s)) - s) <= STEP / 2 && r.step(s) % STEP === 0))
  ok('its piece behind the path', (1 - r.piece) * width >= 24 - 1e-6 && (1 - r.piece) * width <= 48 + 1e-6 && Math.abs((r.piece - r.path) * width - 4) < 1e-6 && (LAST.length === ROOMS.length || x.at(-1) - x[0] >= 17 - 1e-6), `${((1 - r.piece) * width).toFixed(0)} px, first and last mark ${(x.at(-1) - x[0]).toFixed(1)} px apart`)
  ok('every scan there is a step of the slider', LAST.every((id) => (r.step(at(id).s) % STEP) === 0 && r.back(r.step(at(id).s)) === at(id).s) && r.most === r.step(at(LAST.at(-1)).s))
  const q = stripOf(old, width); ok('without a way back the path has all of it', q.path === 1 && !q.visit && q.at(L) === 1)
}
ok('nothing was warned of', !warned.length, warned.slice(0, 3).join('; '))

// ---- a second path, invented: two short days from the south-east to Santiago, two scans of its own, and the cathedral
const [lon, lat] = journey.hubs[0].position
const day = (id, from, to, date) => ({ id, name: id, start: `${date}T07:00:00Z`, end: `${date}T10:00:00Z`, distance: 6000, coordinates: Array.from({ length: 61 }, (_, i) => [lon + from[0] + ((to[0] - from[0]) * i) / 60, lat + from[1] + ((to[1] - from[1]) * i) / 60, 200 + i]), times: Array.from({ length: 61 }, (_, i) => i * 180) })
const like = journey.places.find((p) => p.id === 'luma-goal-obelisk'), other = (id, stage, d, date) => ({ ...structuredClone(like), id, name: id, stage, date, position: [lon + d[0], lat + d[1], 200], scene: undefined })
const second = structuredClone(journey)
second.stages.push(day('other-1', [0.1, -0.08], [0.05, -0.04], '2025-05-01'), day('other-2', [0.05, -0.04], [0, 0], '2025-05-02'))
second.places.push(other('other-a', 'other-1', [0.08, -0.064], '2025-05-01T08:00:00Z'), other('other-b', 'other-2', [0.02, -0.016], '2025-05-02T09:00:00Z'))
const own = { id: 'other', name: 'Another way', type: 'guided', stages: ['other-1', 'other-2'], stops: ['other-a', 'other-b', EVENING[1]], visits: [{ hub: 'santiago', after: 'other-2', stops: [EVENING[1]] }] }
const numbers = async (w) => { const { rig } = await real(w, on, 1.6); return JSON.stringify([rig.end, rig.stops.map((v) => [v.p.id, v.s, v.u0, v.u1, v.pose, v.in, v.out]), Array.from({ length: 400 }, (_, i) => rig.picture((rig.end * i) / 399).pose)]) }
{
  console.log('a second path')
  warned.length = 0
  const j = structuredClone(second); j.paths.push(own)
  const w = await load(j)
  ok('behind the first one it changes nothing there', w.places.length === world.places.length && !w.byId.has('other-a') && await numbers(w) === await numbers(world))
  j.paths = [own, ...journey.paths]
  const x = await load(j), m = await real(x, on, 1.6), last = m.rig.stops.at(-1)
  ok('put first it is walked, with its own places and the one they share', JSON.stringify(x.stops.map((p) => p.id)) === JSON.stringify(own.stops) && x.places.every((p) => own.stops.includes(p.id)) && x.buildings.length === 0 && Math.round(x.route.km.at(-1)) === 12)
  m.rig.u = m.rig.uGoal = (last.u0 + last.u1) / 2; m.rig.put()
  const q = whereOf(x, m.rig.stage, 12, m.rig.town, last.p)
  ok('it ends in Santiago, at the cathedral', last.p.id === EVENING[1] && last.s > x.route.length && m.rig.town.town.id === 'santiago' && q.leads === 'In Santiago de Compostela' && q.back === 1 && q.on === undefined, `${q.title}, ${q.leads}`)
  ok('and rises from there', quickest(m.rig, last.u1, m.rig.end) < 0.002 && m.rig.picture(m.rig.end).up === 1 && Math.max(...Array.from({ length: 60 }, (_, i) => stir(m.rig, last.u0 - 6000 + i * 100))) < 0.0021)
  ok('without a chapter of its own the strip is all path, and its marks are on it', !chaptersOf(x).length && stripOf(x, 900).path === 1 && stripOf(x, 900).at(last.s) === 1)
  // It comes back too.
  j.paths = [{ ...own, visits: [{ hub: 'santiago', after: 'other-1', stops: ['other-b'] }, { hub: 'santiago', after: 'other-2', id: 'once-more', name: 'Once more in Santiago', stops: [EVENING[1]] }] }, ...journey.paths]
  const y = await load(j), r = await real(y, on, 1.6)
  ok('it can come back as well', chaptersOf(y).length === 1 && locate(y, '#once-more').place.id === EVENING[1] && !y.byId.get('other-b').visit.back && dayOf(y, y.byId.get('other-b')) === 0 && r.rig.stops.at(-1).p.id === EVENING[1])
  ok('nothing was warned of', !warned.length, warned.slice(0, 3).join('; '))
  j.paths = [{ ...own, visits: [{ hub: 'nowhere', after: 'other-1' }, { hub: 'santiago', after: 'other-9', stops: ['other-a'] }, { hub: 'santiago', before: 'other-1' }, { hub: 'santiago', after: 'other-2', id: 'x', name: 'X', stops: ['nothing'] }] }]
  const z = await load(j)
  ok('what is wrong in the data is left out, with a warning', !z.visits.length && z.stops.length === 3 && warned.length === 3, warned.join('; '))
}
console.warn = warn
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
