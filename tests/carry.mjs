// What was drawn moves along with a new training, in the studio as for visitors; and two devices that save at once.
//   python tests/serve.py 5301 tests/data-carry &
//   bash ../polish/gpu.sh node tests/carry.mjs 5301 tests/data-carry [water | two]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [port, dir, part = 'water'] = process.argv.slice(2)
if (port === '5230') throw new Error('5230 is the real page')
const base = `http://127.0.0.1:${port}/`, file = path.join(dir, 'scenes.json')
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
const get = (what) => fetch(base + what).then((r) => r.json())
const post = (b) => fetch(base + 'scenes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
const place = async (id) => (await get('camino/data/journey.json')).places.find((p) => p.id === id)
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const open = async (id, ready) => {
  const p = await (await b.newContext({ viewport: { width: 900, height: 560 } })).newPage()
  p.on('pageerror', (e) => ok('no page error', false, e.stack))
  await p.goto(`${base}camino/?id=${id}`)
  await p.waitForFunction(([i, r]) => window.studio?.site.stage && studio.now().id === i && i in studio.now().saved && (!r || studio.site.stage.splats.live.get(i)?.ready), [id, ready], { timeout: 40000 })
  return p
}
const river = (x, level, flow = 0.3) => ({ kind: 'river', outline: [[x, 0], [x + 20, 0], [x + 20, 10]], level, flow: [flow, 0], on: true })
if (part === 'water') {
  const D = 'drone-0084', offset = (await place(D)).transform.offset
  await post({ id: D, scene: null, view: null })
  const r = await post({ id: D, scene: { water: [river(0, -7.6)], dan: { at: [5, 0, 5] }, clean: { shapes: [{ kind: 'ball', at: [1, 2, 3], size: [1, 1, 1] }] }, walk: { azimuth: 1, pitch: 0.3, distance: 120, focus: [1, 2, 3] } } })
  ok('saved', r.status === 200, r)
  // As if all that had been drawn in an earlier splat whose middle lay 12, 6 and 8 m elsewhere.
  const all = JSON.parse(fs.readFileSync(file, 'utf8')); all.places[D].seat.offset = [offset[0] - 12, offset[1] - 6, offset[2] + 8]; fs.writeFileSync(file, JSON.stringify(all))
  const want = await place(D), spots = (s) => JSON.stringify([s.water[0].level, s.water[0].outline[0], s.dan.at, s.clean?.shapes?.[0].at, s.walk.focus])
  ok('visitors get it 12, 6 and -8 m on', want.scene.water[0].level === -1.6 && want.scene.dan.at[0] === 17, want.scene)
  const p = await open(D, true), e = () => p.evaluate((i) => studio.entry(i).scene, D)
  ok('the studio draws it where visitors get it', spots(await e()) === spots(want.scene), [await e(), want.scene])
  ok('and says that it was placed again', await p.evaluate((i) => studio.useWork.getState().moved.includes(i), D))
  await p.evaluate((i) => studio.draft(i, { scene: { limits: { distance: [30, 300] } } }), D)
  ok('a limit is saved', (await p.evaluate((i) => studio.save(i), D)) === '')
  ok('nothing jumps', spots(await e()) === spots(want.scene), await e())
  ok('the note stays', (await place(D)).studio.moved === true && (await p.evaluate((i) => studio.useWork.getState().moved.includes(i), D)))
  await p.evaluate((i) => { const w = structuredClone(studio.entry(i).scene.water); w[0].flow = [0.6, 0]; studio.draft(i, { scene: { water: w } }) }, D)
  ok('the flow is saved', (await p.evaluate((i) => studio.save(i), D)) === '')
  const now = await place(D)
  ok('the water stays where it was for visitors', spots(now.scene) === spots(want.scene) && now.scene.water[0].flow[0] === 0.6, now.scene)
  ok('the note is gone', !now.studio.moved && !(await p.evaluate((i) => studio.useWork.getState().moved.includes(i), D)))
  // Changes that were not saved survive a reload, also when the scan is placed anew meanwhile.
  await p.evaluate((i) => studio.draft(i, { scene: { dan: { at: [20, 0, 0] } } }), D)
  await p.evaluate((i) => { const k = 'camino-studio-drafts-from', f = JSON.parse(sessionStorage.getItem(k)); f[i] = f[i].map((x) => x - 1); sessionStorage.setItem(k, JSON.stringify(f)) }, D)
  await p.reload(); await p.waitForFunction((i) => window.studio?.now().drafts[i], D, { timeout: 20000 })
  ok('and so do changes that were not saved', JSON.stringify((await e()).dan.at) === '[21,1,1]', (await e()).dan)
  await post({ id: D, scene: null, view: null })
} else {
  const D = 'drone-0092', [A, B] = [await open(D), await open(D)]
  const put = (p, c) => p.evaluate(([i, c]) => studio.draft(i, { scene: c }), [D, c]), save = (p) => p.evaluate((i) => studio.save(i), D), there = async () => (await get('scenes')).places[D]?.scene
  await put(A, { water: [river(0, -3), river(50, -5)] }); ok('first save', (await save(A)) === '')
  await B.evaluate(() => dispatchEvent(new Event('focus'))); await B.waitForTimeout(800)
  await put(A, { water: [river(0, -1), river(50, -5)] }); await put(B, { water: [river(0, -3), river(50, -9)] })
  await save(A); await save(B)
  const l = (await there()).water.map((w) => w.level); ok('each device changed another water: both changes are there', JSON.stringify(l) === '[-1,-9]', l)
  let lost = 0
  for (let i = 0; i < 12; i++) {
    for (const [p, k] of [[A, 1], [B, 2]]) await p.evaluate(([i, s]) => studio.draft(i, { scene: { clean: { shapes: [...(studio.entry(i).scene?.clean?.shapes ?? []), s] } } }), [D, { kind: 'ball', at: [i, k, 0], size: [1, 1, 1] }])
    const said = await Promise.all([save(A), save(B)]), have = (await there()).clean.shapes
    if (said.some(Boolean)) ok('both are told it is saved', false, said)
    for (const k of [1, 2]) if (have.filter((q) => q.at[0] === i && q.at[1] === k).length !== 1) lost++
  }
  ok('24 shapes saved in 12 same moments, none lost and none twice', !lost, lost)
  await post({ id: D, scene: null })
}
await b.close()
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
