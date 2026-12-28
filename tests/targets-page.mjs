// The targets of a path on the page: seen, dragged, given to a dot with one press, placed by a press on the scan, removed, undone. Needs a
// server with copies (tests/serve.py) and a real card, so through ../polish/gpu.sh:
//   node tests/targets-page.mjs <http://127.0.0.1:5281/camino/> <folder for pictures> desk|weave|phone|same|notes|free [id]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, id = 'luma-albergue-pontevedra'] = process.argv.slice(2)
if (new URL(url).port === '5230') throw new Error('5230 has the real notes')
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
let bad = 0
const ok = (what, good, x = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
const phone = part === 'phone' || part === 'free'
const page = await (await browser.newContext(phone ? { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } })).newPage()
page.setDefaultTimeout(9000)
page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.message) })
const js = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms), shot = (n) => page.screenshot({ path: `${out}/${part}-${n}.png` })
await page.goto(`${url}?id=${id}`)
await page.waitForFunction((id) => { const l = window.studio?.site.stage?.splats.live.get(id); return l?.ready && l.land > 0.98 && window.handles?.ctx() }, id, { timeout: 60000 })
await page.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 60000 })
await wait(2500)
const near = (a, b, e = 0.03) => Math.hypot(...a.map((v, i) => v - b[i])) < e
const all = () => js(() => { const c = handles.ctx(); return handles.parts.targets(c).map((t) => ({ l: 'ABCDEFGH'[t.key], at: t.at, dots: t.dots.join('') })) })
const look = () => js(() => handles.ctx().e.scene.path.look), steps = () => js(() => handles.history.useSteps.getState().back)
const grip = (id) => js((id) => { const t = handles.stage.seen().tags.find((t) => t.id === id); return t && !t.hidden ? [t.box.x + t.box.width / 2, t.box.y + t.box.height / 2] : undefined }, id)
const drag = async ([x, y], dx, dy) => { await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= 8; i++) { await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8); await wait(30) } await page.mouse.up(); await wait(250) }
const press = async (s) => { const b = page.locator(s).first(); await b.scrollIntoViewIfNeeded(); phone ? await b.tap() : await b.click(); await wait(250) }
const dot = (k) => press(`.within > .dots-row button >> nth=${k}`)
const target = (l) => press(`.looks-at .target:text-is("${l}")`)
/** Where a spot of the place is on the page. */
const px = (p) => js((p) => { const { cam, gl } = studio.site, g = gl.domElement.getBoundingClientRect(), v = peek.stand(handles.ctx(), 0, false).eye.set(...p).applyMatrix4(handles.stage.group.parent.matrixWorld).project(cam); return [g.left + ((v.x + 1) / 2) * g.width, g.top + ((1 - v.y) / 2) * g.height] }, p)
if (phone && (await page.locator('#tab-look').count())) await page.locator('#tab-look').tap()

if (part === 'desk' || part === 'phone') {
  const was = await look(), n = await js(() => handles.parts.pointsOf(handles.ctx()).length)
  let t = await all(); ok('one target to begin with, for all dots', t.length === 1 && t[0].l === 'A' && t[0].dots.length === n, t)
  await js(() => handles.part('path')); await wait(400); await shot('0')
  await dot(2); await press('.looks-at .add')
  t = await all(); ok('+ New target: B, for this dot alone', t.length === 2 && t[1].l === 'B' && t[1].dots === '2', t)
  ok('it says what to press', await page.locator('.for-target').count()); await shot('1-new')
  // A press on the scan puts it there: at the foot of the statue, wherever that is in the picture.
  const spot = await js(() => { const m = handles.ctx().mid; return [m.x, m.y, m.z] })
  const at = phone ? [195, 300] : [680, 505]
  const seen = await js(([x, y]) => { const g = studio.site.gl.domElement.getBoundingClientRect(); return [((x - g.left) / g.width) * 2 - 1, 1 - ((y - g.top) / g.height) * 2] }, at)
  if (phone) await page.touchscreen.tap(...at); else await page.mouse.click(...at)
  await wait(900)
  t = await all(); const q = t[1] && await px(t[1].at)
  ok('a press on the scan puts it there', q && Math.hypot(q[0] - at[0], q[1] - at[1]) < 12 && !(await page.locator('.for-target').count()), [q, at, seen, spot]); await shot('2-placed')
  // Another dot looks at it, with one press.
  await dot(1); await target('B')
  t = await all(); ok('another dot looks at it with one press', t[1].dots === '12' && t[0].dots === '034', t)
  ok('written as one spot for each dot', (await look()).length === n, await look())
  if (!phone) {
    const [a0, b0] = t.map((q) => q.at)
    const g = await grip('grip-path-lookB'); ok('all targets are there at once', g && (await grip('grip-path-look')), g)
    await drag(g, 40, 10); t = await all()
    ok('dragged, it moves for exactly its dots', t.length === 2 && near(t[0].at, a0) && !near(t[1].at, b0) && t[1].dots === '12', t)
    // Right over the other one and on: they stay two.
    const [ga, gb] = [await grip('grip-path-look'), await grip('grip-path-lookB')]; await drag(gb, ga[0] - gb[0], ga[1] - gb[1]); t = await all(); ok('dragged onto the other they stay two', t.length === 2 && t[1].dots === '12', t)
    await js(() => handles.history.undo()); await wait(200)
    // In the scene, beside the dot.
    await dot(3); await wait(300); const chip = await grip('press-path-toB'); ok('the letters stand beside the dot in the scene', chip); await page.mouse.click(...chip); await wait(300)
    t = await all(); ok('and give it that target', t[1].dots === '123', t); await shot('3-scene')
    await js(() => handles.history.undo()); await wait(200); t = await all(); ok('undo gives it back', t[1].dots === '12' && t[0].dots === '034', t)
    // Not into the eye.
    const refused = await js(() => { const c = handles.ctx(), p = handles.parts.pointsOf(c)[1]; return [handles.parts.assign(c, 1, [p[0] + 0.1, p[1], p[2]]), handles.parts.moveTarget(c, [1, 2], studio.site.cam.position.clone().set(p[0], p[1] + 0.15, p[2]))] })
    ok('nearer than 0.2 m to a dot is refused', refused.every((r) => r == null), refused)
  }
  // Dots come and go; lens, blur and fog stay in step.
  const film0 = await js(() => handles.ctx().e.scene.path); let most = 0
  for (let i = 0; i < 9; i++) { const b = page.locator('.within > .dots-row .add'); if (!(await b.count())) break; await press('.within > .dots-row .add'); most++ }
  let p = await js(() => handles.ctx().e.scene.path)
  ok('up to eight dots between, and no target more', p.via.length === 8 && (await all()).length === 2, [p.via.length, most, await all()])
  ok('lens, blur and fog have one number for each', ['lens', 'blur', 'fog', 'look'].every((k) => !Array.isArray(film0[k]) || p[k].length === 10), p); await shot('4-many')
  for (let i = 0; i < most; i++) await js(() => handles.history.undo())
  ok('undone, one after the other', JSON.stringify(await js(() => handles.ctx().e.scene.path)) === JSON.stringify(film0))
  await dot(2); await press('.looks-at button:text-is("Remove B")'); t = await all()
  ok('without B its dots look at A, written as one spot', t.length === 1 && !Array.isArray((await look())[0]) && JSON.stringify(await look()) === JSON.stringify(was), [t, await look()])
  await js(() => handles.history.undo()); t = await all(); ok('undo brings it back with its letter', t[1]?.l === 'B' && t[1].dots === '12', t)
  while (await steps()) await js(() => handles.history.undo())
  ok('all undone: as it was saved', JSON.stringify(await look()) === JSON.stringify(was), await look())
}
if (part === 'weave') {
  // The proposal: played, and as it is seen from the walk.
  const file = process.argv[6]; const path = JSON.parse(fs.readFileSync(file, 'utf8')).path
  await js((path) => { const c = handles.ctx(); handles.history.change(c.id, { scene: { path } }); handles.part('path') }, path); await wait(1500); await shot('path')
  const shares = await js(() => peek.stand && handles.simple.sharesOf(handles.parts.track(handles.ctx()), handles.parts.sphere(handles.ctx()).c))
  for (const [i, t] of [...shares, ...shares.slice(1).map((v, i) => (v + shares[i]) / 2)].sort((a, b) => a - b).entries()) { await js((t) => { peek.use.setState({ t, playing: false }) }, t); await wait(1100); await page.locator('.peek canvas').screenshot({ path: `${out}/weave-${String(i).padStart(2, '0')}.png` }) }
  // The same in the big picture, which is drawn as the walk is.
  await js((t) => peek.use.setState({ t, playing: false, big: true }), shares[2]); await wait(2500); await shot('big')
}
if (part === 'same') {
  // The small picture and the walk, at the same moments: the same eye, looking at the same spot.
  await js(() => { const c = handles.ctx(), t = handles.parts.track(c), p = handles.parts.pointsOf(c), at = p[1].map((v, k) => (v * 2 + t.look[k]) / 3 + (k === 0 ? 1.5 : 0)); handles.history.change(c.id, { scene: { path: { ...c.e.scene.path, look: p.map((_, i) => (i > 0 && i < 3 ? at : t.look)) } } }) }); await wait(1200)
  const room = () => js(() => studio.site.stage.splats.live.get(studio.now().id).fx.subject.value.w)
  await js(() => peek.use.setState({ t: 0.45, playing: false, big: true })); await wait(2500)
  ok('with two targets the one looked at does not step aside for the middle of the scan', (await room()) > 0, await room())
  const w = await js(() => { const l = studio.site.stage.splats.live.get(studio.now().id), v = l.fx.subject.value, p = l.mesh.localToWorld(studio.site.cam.position.clone().set(v.x, v.y, v.z)), q = studio.site.cam.position.clone().copy(peek.stand(handles.ctx(), 0.45, false).look).applyMatrix4(handles.stage.group.parent.matrixWorld); return Math.hypot(p.x - q.x, p.z - q.z) })
  ok('and that is where one looks', w < 0.05, w)
  const off = await js(() => { const c = handles.ctx(), { rig } = studio.site.stage, v = rig.stopFor(handles.ctx().p), base = c.p; return Array.from({ length: 41 }, (_, i) => { const a = peek.stand(c, i / 40, false), b = v.track.at(i / 40); return [Math.hypot(a.eye.x - b.eye[0], a.eye.z - b.eye[2]), Math.hypot(a.look.x - b.look[0], a.look.y - b.look[1], a.look.z - b.look[2])] }).reduce((m, q) => [Math.max(m[0], q[0]), Math.max(m[1], q[1])], [0, 0]).concat(base.id) })
  await js(() => peek.swap(false)); await wait(600)
  const lens = await js(() => { const c = handles.ctx(), v = studio.site.stage.rig.stopFor(c.p); return Array.from({ length: 21 }, (_, i) => [peek.stand(c, i / 20, false).lens, v.track.at(i / 20).lens]) })
  // Exploring from between the two: it turns to one of them, and does not go round a spot in the air.
  const round = await js(() => {
    const { rig } = studio.site.stage, c = handles.ctx(), v = rig.stopFor(c.p), ts = handles.parts.targets(c), keep = [rig.now, rig.pose, rig.hand]
    const far = Array.from({ length: 17 }, (_, i) => { const n = rig.picture(v.u0 + ((v.u1 - v.u0) * (i + 2)) / 20); rig.now = n; rig.pose = { ...n.pose }; rig.take(c.p); rig.face(c.p); const g = rig.hand.goal; return Math.min(...ts.map((t) => Math.hypot(g.x - c.p.x - t.at[0], g.z - c.p.z - t.at[2]))) })
    ;[rig.now, rig.pose, rig.hand] = keep; return far })
  ok('exploring goes round one of the targets, wherever it starts', round.every((d) => d < 0.6), round)
  ok('the small picture has the lens of the path', lens.every(([a, b]) => a === b || Math.abs(a - b) < 0.5), lens)
  await js(() => handles.history.undo()); await wait(600)
  ok('with one target all is as before', (await room()) === 0, await room())
  ok('the small picture goes where the walk goes', off[0] < 0.02 && off[1] < 0.02, off)
}
if (part === 'notes') {
  const seen = (s) => js((s) => { const e = [...document.querySelectorAll(s)].pop(), b = e?.getBoundingClientRect(); if (!b) return; const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e.contains(at) ? e.textContent : `under ${at?.className}` }, s)
  const was = await look()
  await js(() => handles.part('path')); await wait(400)
  // The first dot looks at a new thing: in the order of the dots that one would be A, but it stays B.
  await dot(0); await press('.looks-at .add'); await page.keyboard.press('Escape'); await wait(500)
  ok('a new target for In is B', (await all()).find((t) => t.dots === '0')?.l === 'B', await all())
  ok('its dot stays marked in the row', await page.locator('.within > .dots-row button[aria-pressed=true]').count())
  await page.locator('button:text-is("Save")').first().click(); await wait(1500)
  await page.reload(); await page.waitForFunction((id) => { const l = window.studio?.site.stage?.splats.live.get(id); return l?.ready && l.land > 0.98 && window.handles?.ctx() }, id, { timeout: 60000 }); await wait(2500)
  ok('and is B after saving and loading anew', (await all()).find((t) => t.dots === '0')?.l === 'B', await all())
  await js(() => handles.part('path')); await wait(400); await dot(0); await target('A'); await wait(200)
  const gone = await seen('.note'); ok('it says that a target has gone', /B is gone/.test(gone), gone); await shot('gone')
  await page.locator('.note button:text-is("Undo")').click(); await wait(300)
  ok('Undo beside it brings it back', (await all()).some((t) => t.l === 'B' && t.dots === '0') && !(await page.locator('.note').count()), await all())
  // A dot that stands in the other target.
  await js(() => { const c = handles.ctx(), p = handles.parts.targets(c).find((t) => t.dots.includes(1)).at, a = [...c.e.scene.path.via], [x, y, z] = p; a[0] = [x + 0.05, y, z + 0.05]; const look = handles.parts.pointsOf(c).map((_, i) => (i < 2 ? c.e.scene.path.look[0] : p)); handles.history.change(c.id, { scene: { path: { ...c.e.scene.path, via: a, look } } }) }); await wait(400)
  await dot(1); await target('A'); const no = await seen('.note'); ok('a refusal is said where one sees it', /20 cm|0.2|away/.test(no), no); await shot('refused')
  await js(() => handles.history.undo()); await wait(300)
  // A press on the land beside the scan.
  await dot(1); await press('.looks-at .add'); await js(() => { const { cam } = studio.site; cam.position.y += 0 })
  let said; for (const q of [[430, 760], [1000, 130], [700, 40], [1040, 700], [400, 500]]) { await page.mouse.click(...q); await wait(300); said = await seen('.for-target'); if (/Nothing of the scan/.test(said) || !said) break }
  console.log('     beside the scan:', said); await shot('beside')
  await page.keyboard.press('Escape')
  // The copy of the notes goes back to what it was.
  await js((look) => { const c = handles.ctx(); handles.history.change(c.id, { scene: { path: { ...c.e.scene.path, look } } }) }, was); await wait(300)
  await page.locator('button:text-is("Save")').first().click(); await wait(1200); ok('put back', JSON.stringify(await look()) === JSON.stringify(was))
}
if (part === 'free') {
  // On a phone nothing one needs for the targets lies under the small picture, the buttons, or another dot.
  await js(() => { const c = handles.ctx(), t = handles.parts.track(c), p = handles.parts.pointsOf(c), at = p[1].map((v, k) => (v * 2 + t.look[k]) / 3 + (k === 0 ? 1.5 : 0)); handles.history.change(c.id, { scene: { path: { ...c.e.scene.path, look: p.map((_, i) => (i > 0 && i < 3 ? at : t.look)) } } }); handles.part('path') }); await wait(900)
  const n = await js(() => handles.parts.pointsOf(handles.ctx()).length)
  for (let k = 0; k < n; k++) {
    await js((k) => handles.use.setState({ dot: k, aim: false }), k); await wait(900)
    const r = await js(() => handles.stage.seen().tags.filter((t) => !t.hidden && /path/.test(t.id) && t.box.width).map((t) => { const x = t.box.x + t.box.width / 2, y = t.box.y + t.box.height / 2, e = document.elementFromPoint(x, y); return { id: t.id, x, y, under: e?.closest('.hands') ? (document.getElementById(t.id)?.contains(e) === false ? e.closest('button')?.id || 'other' : '') : String(e?.className || e?.tagName) } }))
    const near = r.flatMap((a, i) => r.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < 30).map((b) => `${a.id} on ${b.id}`)); ok(`dot ${k}: and none on top of another`, !near.length, near)
    ok(`dot ${k}: nothing lies under anything`, r.length > 1 && r.every((q) => !q.under), r.filter((q) => q.under)); await shot('dot' + k)
  }
  const t = await all(), add = await js(() => handles.stage.seen().tags.filter((t) => !t.hidden).map((t) => t.id)); console.log('     ', add.join(' '))
}
await browser.close()
console.log(bad ? bad + ' BAD' : 'all good'); process.exit(bad ? 1 : 0)
