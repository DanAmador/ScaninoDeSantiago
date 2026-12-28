// How a scan opens: the whole path and all handles in the picture, and what visitors see playing beside it, without a press. Needs a server
// with copies (tests/serve.py) and a real card, so through ../polish/gpu.sh, each part in a run of its own:
//   node tests/opening.mjs <http://127.0.0.1:5271/camino/> <folder for pictures> first|hands|window|versions|phone|still|fresh|press|same|wait|narrow [id]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, own] = process.argv.slice(2)
if (new URL(url).port === '5230') throw new Error('5230 has the real notes')
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
let bad = 0
const t0 = Date.now()
const ok = (what, good, x = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', `${((Date.now() - t0) / 1000).toFixed(0)}s`, what, good ? '' : JSON.stringify(x)) }
const phone = part === 'phone'
const page = await (await browser.newContext({ reducedMotion: part === 'still' ? 'reduce' : 'no-preference', ...(phone ? { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } }) })).newPage()
page.setDefaultTimeout(9000)
page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.message) })
const js = (f, a) => page.evaluate(f, a)
const wait = (ms) => page.waitForTimeout(ms)
const shot = (n) => page.screenshot({ path: `${out}/${part}-${n}.png` })
const until = async (f, ms, a) => { const s = Date.now(); while (Date.now() - s < ms) { if (await js(f, a).catch(() => false)) return (Date.now() - s) / 1000; await wait(40) } return Infinity }
const stands = () => { const n = studio.now(); const l = studio.site.stage?.splats.live.get(n.id); return !!l?.ready && l.land > 0.98 && !document.querySelector('.loading') }
const peek_ = () => js(() => { const { t, playing, big, shut, tall, x, y, wide, speed } = peek.use.getState(); return { t, playing, big, shut, tall, x, y, wide, speed, times: peek.cost.times } })
const eye = () => js(() => studio.camera.seen().eye.toArray())
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const middle = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const grip = (id) => js((id) => { const t = handles.stage.seen().tags.find((t) => t.id === id); return t && !t.hidden ? [t.box.x + t.box.width / 2, t.box.y + t.box.height / 2] : undefined }, id)
const drag = async ([x, y], dx, dy, during) => { await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(x + (dx * i) / 6, y + (dy * i) / 6); await wait(40) } const r = during && (await during()); await page.mouse.up(); await wait(150); return r }
/** All of the path, its dots and what it looks at stand in the free part of the picture. */
const framed = () => js(() => {
  const c = handles.ctx()
  const { cam, gl } = studio.site
  const g = gl.domElement.getBoundingClientRect()
  const box = (s) => document.querySelector(s)?.getBoundingClientRect()
  const [peek_, panel, bar] = [box('.peek'), box('.panel'), box('.picture > .bar')]
  const pts = [...Array.from({ length: 9 }, (_, i) => peek.stand(c, i / 8, false).eye), ...handles.parts.pointsOf(c).map((_, i) => ({ look: i, p: handles.parts.lookAt(c, i) })).map((q) => peek.stand(c, 0, false).eye.clone().set(...q.p))]
  const low = Math.min(innerWidth <= 800 ? panel.top : g.bottom, bar?.top ?? g.bottom)
  const px = pts.map((p) => { const v = studio.site.stage.splats.group.parent && p.clone().applyMatrix4(studio.site.ground ?? window.handles.stage.group.parent.matrixWorld).project(cam); return [g.left + ((v.x + 1) / 2) * g.width, g.top + ((1 - v.y) / 2) * g.height, v.z] })
  const out = px.filter(([x, y, z]) => z > 1 || x < g.left || x > g.right || y < 50 || y > low || (peek_ && x > peek_.left && x < peek_.right && y > peek_.top && y < peek_.bottom))
  const xs = px.slice(0, 9).map((p) => p[0]); const ys = px.slice(0, 9).map((p) => p[1])
  return { out: out.map((p) => p.map(Math.round)), long: Math.round(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))) }
})
const go = async (id) => { await page.goto(`${url}?id=${id}`); const s = await until(stands, 40000); if (s === Infinity) ok('the splat came', false) }
const A = own ?? 'luma-horsey'

if (part === 'first') {
  await go(A)
  const s = await until(() => peek.use.getState().playing && peek.cost.times > 0, 5000)
  ok(`${A}: the small picture plays by itself soon after the first splat of the page stands (${s.toFixed(2)} s)`, s < 2.5, s)
  for (const id of [A, 'luma-cruceiro-da-armada', 'luma-albergue-pontevedra', 'luma-goal-obelisk', 'luma-baskets']) {
    if (id !== A) { await js((id) => studio.open(id), id); await wait(100); await until(stands, 25000); const s = await until(() => peek.use.getState().playing, 5000); ok(`${id}: plays within a second (${s.toFixed(2)} s)`, s < 1, s) }
    await wait(1600)
    const f = await framed()
    ok(`${id}: path and what it looks at are in the free part, the path ${f.long} px long`, !f.out.length && f.long > 90, f)
    const tags = await js(() => handles.stage.seen().tags.filter((t) => !t.hidden).map((t) => t.id))
    ok(`${id}: handles of path, sphere and fog are there`, ['grip-path-dot0', 'grip-path-look', 'grip-sphere-middle', 'grip-fog-much'].every((t) => tags.includes(t)), tags)
    const p = await peek_()
    ok(`${id}: it plays`, p.playing, p)
    await shot(id)
  }
}
if (part === 'hands') {
  await go(A); await wait(1800)
  const e0 = await eye()
  // Straight from the opening view: the first press takes hold.
  const d = await grip('grip-path-dot2')
  const mid = await drag(d, 40, 30, async () => { await wait(300); return { ...(await peek_()), key: await js(() => handles.use.getState().key) } })
  ok('a dot is dragged at once, and its card opens', mid.key === 'path' && (await js(() => !!studio.now().drafts[studio.now().id]?.scene?.path)), mid)
  ok('while it is held the small picture stands at that dot', !mid.playing && mid.t > 0.3 && mid.t < 0.7, mid)
  const a = await peek_(); await wait(700); const b = await peek_()
  ok('let go of, it plays on from near there', b.playing && a.t > 0.25 && a.t < 0.75 && b.t > a.t, [a, b])
  ok('the big camera has not moved', far(e0, await eye()) < 0.01)
  await shot('dot')
  // The others, without choosing them first.
  for (const [id, key, by] of [['grip-sphere-edge', 'sphere', [30, 0]], ['grip-fog-much', 'fog', [40, 0]], ['grip-me-pin', 'me', [30, 20]]]) {
    const at = await grip(id)
    if (!at) { ok(`${key}: its handle is there`, false); continue }
    await drag(at, ...by)
    ok(`${key} is dragged at once, and its card opens`, await js((key) => handles.use.getState().key === key && !!studio.now().drafts[studio.now().id]?.scene?.[key], key))
  }
  await shot('others')
  await page.keyboard.press('Escape')
  // On the line of the path.
  // With three between In and Out there is no room for another.
  await js(() => { const c = handles.ctx(); if (handles.parts.pointsOf(c).length > 4) handles.history.change(c.id, handles.parts.dropPoint(c, 1)) })
  await js(() => peek.use.setState({ t: 0, playing: false })); await wait(200)
  const at = await js(() => { const c = handles.ctx(); const p = peek.stand(c, 0.3, false).eye.applyMatrix4(handles.stage.group.parent.matrixWorld).project(studio.site.cam); const g = studio.site.gl.domElement.getBoundingClientRect(); return [g.left + ((p.x + 1) / 2) * g.width, g.top + ((1 - p.y) / 2) * g.height] })
  await page.mouse.click(...at); await wait(500)
  const t = (await peek_()).t
  ok('a press on the line moves the slider there', Math.abs(t - 0.3) < 0.06, t)
  await shot('line')
  const n = await js(() => handles.parts.pointsOf(handles.ctx()).length)
  await page.click('.hands .press:has-text("Dot here")').catch(() => {}); await wait(200)
  ok('there one can put a dot', (await js(() => handles.parts.pointsOf(handles.ctx()).length)) === n + 1)
  await page.keyboard.press('Escape')
}
if (part === 'window') {
  await go(A); await wait(1500)
  const e0 = await eye()
  const b0 = await page.locator('.peek').boundingBox()
  ok(`a third of the free width (${Math.round(b0.width)} of 1080)`, b0.width > 320 && b0.width < 420)
  await drag(await middle('.peek header strong'), 500, 300)
  const b1 = await page.locator('.peek').boundingBox()
  ok('it can be moved', Math.abs(b1.x - b0.x - 500) < 4 && Math.abs(b1.y - b0.y - 300) < 4, [b0, b1])
  await drag([b1.x + b1.width - 8, b1.y + b1.height - 8], 60, 0)
  const b2 = await page.locator('.peek').boundingBox()
  ok('and resized at its corner, which leaves the other corner where it is', Math.abs(b2.width - b1.width - 60) < 4 && Math.abs(b2.x - b1.x) < 3 && Math.abs(b2.y - b1.y) < 3, [b1, b2])
  await js(() => peek.use.setState({ t: 0.4, playing: true })); await wait(300)
  await shot('moved')
  await page.keyboard.press('x'); await wait(900)
  const s = await js(() => { const c = handles.ctx(); const { t, big } = peek.use.getState(); return { big, off: studio.camera.seen().eye.distanceTo(peek.stand(c, t, false).eye), hands: document.querySelector('.hands').hidden } })
  ok('swapped: the big picture is what visitors see, without handles', s.big && s.off < 1 && s.hands, s)
  await shot('swapped')
  await page.keyboard.press('x'); await wait(300)
  ok('and back exactly', far(e0, await eye()) < 0.01 && !(await peek_()).big)
  await page.click('.peek .view'); await wait(200); ok('a press on it swaps too', (await peek_()).big); await page.keyboard.press('Escape'); await wait(200); ok('Escape swaps back', !(await peek_()).big)
  await page.keyboard.press('i'); ok('I closes it', !(await page.isVisible('.peek')) && (await page.isVisible('.peek-open')))
  await page.click('.peek-open'); ok('the button opens it', await page.isVisible('.peek'))
  await page.keyboard.press('h'); await wait(200)
  ok('H: only the splat', !(await page.isVisible('.peek')) && (await js(() => document.querySelector('.hands').hidden && !handles.stage.group.visible)))
  await shot('clean')
  await js(() => studio.open('luma-memorial')); await wait(400); await until(stands, 25000); await wait(500)
  ok('also in the next scan', !(await page.isVisible('.peek')))
  await page.reload(); await until(stands, 40000); await wait(500)
  ok('and after a reload', !(await page.isVisible('.peek')))
  await page.keyboard.press('h'); await wait(600)
  const b3 = await page.locator('.peek').boundingBox()
  ok('H once more: all is back, the window where it was and as large', Math.abs(b3.x - b2.x) < 3 && Math.abs(b3.width - b2.width) < 3 && (await js(() => handles.stage.group.visible)), [b2, b3])
  // Where they would be in the way they step back.
  await js(() => studio.setRaw(true)); await wait(400); ok('away in the raw view', !(await page.isVisible('.peek')))
  await js(() => studio.setRaw(false)); await wait(400); ok('and back after it', await page.isVisible('.peek'))
  ok('it still plays', (await until(() => peek.use.getState().playing, 3000)) < 3)
}
if (part === 'versions') {
  await go(own ?? 'drone-0103'); await wait(1000)
  const all = () => js(() => [!!document.querySelector('.peek'), !document.querySelector('.hands').hidden].join())
  await page.click('#tab-versions'); await wait(1200)
  ok('under its versions all is shown too', (await all()) === 'true,true', await all())
  const f = await js(() => { const strip = document.querySelector('.compare .reel').getBoundingClientRect().top; return handles.stage.seen().tags.filter((t) => t.id.startsWith('grip-') && !t.hidden && t.box.y > strip).map((t) => t.id) })
  ok('no handle lies under their strip', !f.length, f); await shot('open')
  await page.locator('.compare .reel button[aria-pressed=false]').first().click(); await wait(2500)
  ok('another version is asked for: they step back', (await all()) === 'false,false', await all()); await shot('judging')
  await page.click('#tab-look'); await wait(800); ok('and return with the handles', (await all()) === 'true,true', await all())
  await page.click('#tab-photos'); await page.click('.go:has-text("Photo of this view")'); await wait(2000)
  ok('away behind a photo', (await all()) === 'false,false', await all()); await page.keyboard.press('Escape'); await wait(1000); ok('and back after it', (await all()) === 'true,true', await all())
}
if (part === 'phone') {
  await go(A); await until(() => peek.use.getState().playing, 5000); await wait(1500)
  const f = await framed(); ok(`path and what it looks at are in the free part (${f.long} px)`, !f.out.length && f.long > 60, f)
  const b = await page.locator('.peek').boundingBox(); ok('the small picture is a strip at the top', b.y < 70 && b.height < 190 && b.x < 10, b)
  ok('the decisions are in reach', await page.isVisible('.review .keep')); await shot('open')
  ok('nothing is wider than the phone', await js(() => document.documentElement.scrollWidth <= innerWidth))
  await page.tap('.peek .turn-over'); await wait(700); ok('swapped', (await peek_()).big); await shot('swapped'); await page.tap('.peek .turn-over')
  await page.tap('.peek .shape-of'); await wait(700); ok('phone shape', (await peek_()).tall); await shot('tall'); await page.tap('.peek .shape-of')
  await page.tap('.peek .x'); await wait(300); ok('closed, and a button to open it', await page.isVisible('.peek-open')); await shot('closed'); await page.tap('.peek-open')
}
if (part === 'still') {
  await go(A); await wait(2500)
  const p = await peek_()
  ok('with little motion it does not start by itself, but shows the first view', !p.playing && p.t === 0 && p.times > 0, p)
  await page.click('.peek .start'); await wait(600); ok('but plays when asked', (await peek_()).t > 0.02)
}
if (part === 'fresh') {
  // The strip of versions is on the page before the page knows that it is hidden: no handle may be missing because of it.
  await page.setViewportSize({ width: 1280, height: 740 })
  const has = () => js(() => handles.stage.seen().tags.filter((t) => t.id.startsWith('grip-') && !t.hidden).map((t) => t.id.slice(5)))
  await go('drone-0062'); await wait(1500)
  let t = await has(); ok('drone-0062 loaded fresh: all five of the path', [0, 1, 2, 3, 4].every((i) => t.includes(`path-dot${i}`)), t); await shot('drone-0062')
  await js(() => studio.open('luma-vakner')); await wait(300); await until(stands, 25000); await wait(1200)
  t = await has(); ok('the next scan: You and Fog are there', ['me-pin', 'fog-much'].every((k) => t.includes(k)), t)
  // Nothing is ever missing: what lies outside stands at the rim, and a press goes there.
  await js(() => studio.open('luma-carts')); await wait(300); await until(stands, 25000); await wait(2600)
  t = await has(); ok('Carts: all of path, sphere, You and Fog', ['sphere-middle', 'sphere-edge', 'me-pin', 'fog-much', 'path-look', 'path-dot0', 'path-dot4'].every((k) => t.includes(k)), t); await shot('carts')
  await js(() => studio.open('luma-albergue-pontevedra')); await wait(300); await until(stands, 25000); await wait(2600)
  const out = await js(() => handles.stage.seen().tags.filter((t) => t.out && !t.hidden).map((t) => t.id))
  ok('some of them stand at the rim', out.length > 0, out)
  const e0 = await eye()
  await page.mouse.click(...(await grip(out[0]))); await wait(1800)
  ok('a press there goes to it and changes nothing', far(e0, await eye()) > 0.3 && !(await js((id) => handles.stage.seen().tags.find((t) => t.id === id).out, out[0])) && !(await js(() => studio.now().drafts['luma-albergue-pontevedra'])), out[0]); await shot('there')
}
if (part === 'press') {
  await go(A); await wait(1800)
  const draft = () => js(() => studio.now().drafts[studio.now().id]?.scene ?? null)
  for (const id of await js(() => handles.stage.seen().tags.filter((t) => t.id.startsWith('grip-') && !t.hidden && !t.out).map((t) => t.id))) {
    const at = await grip(id); if (!at) continue
    await drag(at, 1, 0); await drag(await grip(id), 1, 2)
    ok(`${id}: a press that shakes a little changes nothing`, !(await draft()), await draft())
    await page.keyboard.press('Escape'); await wait(80)
  }
  const at = await grip('grip-path-dot2'); await drag(at, 30, 0); const to = await grip('grip-path-dot2')
  ok('but a drag does, and it goes with the hand', !!(await draft()) && Math.abs(to[0] - at[0] - 26) < 8, [at, to])
}
if (part === 'same') {
  // The eye of the small picture against that of the visitors, measured in their build: metres above the place at 0.02, 0.5 and 0.98.
  const eyes = { 'luma-carts': [1.68, 1.68, 1.68], 'luma-che-gue-bar-a': [1.07, 1.07, 1.07], 'luma-postcard-alley': [0.88, 1.24, 1.56] }
  await go('luma-carts')
  for (const [id, want] of Object.entries(eyes)) {
    await js((id) => studio.open(id), id); await wait(200); await until(stands, 25000)
    for (const ms of [300, 4000]) {
      await wait(ms)
      const y = await js(() => { const c = handles.ctx(); return [0.02, 0.5, 0.98].map((t) => peek.stand(c, t, false).eye.y) })
      ok(`${id}: the eye is as high as on the walk, after ${ms} ms`, y.every((v, i) => Math.abs(v - want[i]) < 0.12), y)
    }
  }
  const form = await js(() => peek.stand(handles.ctx(), 1.1, false).form)
  ok('an alley is gone again once one has left it', form < 0.05, form)
}
if (part === 'wait') {
  await go('luma-memorial'); await until(() => peek.cost.times > 3, 8000); await wait(800)
  const empty = () => js(() => { const c = document.querySelector('.peek canvas'); return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v) })
  const word = () => js(() => document.querySelector('.peek .view em')?.textContent)
  ok('a picture is there, and no word', !(await empty()) && !(await word()))
  await js(() => studio.open('drone-0084')); await wait(120)
  ok('the next scan: empty, "Loading"', (await empty()) && (await word()) === 'Loading', await word()); await shot('loading')
  await until(stands, 30000); ok('then its own', (await until(() => !document.querySelector('.peek .view em'), 6000)) < 6)
  await js(() => studio.open('drone-0050')); await wait(3000)
  ok('one without a splat says so', (await empty()) && (await word()) === 'No splat yet', await word()); await shot('none')
}
if (part === 'narrow') {
  await go(own ?? 'luma-horsey'); await page.keyboard.press('b')
  for (const [width, height] of [[1440, 900], [1280, 740], [1100, 700], [900, 700], [820, 700], [390, 780], [375, 560]]) {
    await page.setViewportSize({ width, height }); await wait(900)
    const over = await js(() => { const p = document.querySelector('.peek').getBoundingClientRect(); return [...document.querySelectorAll('.tools button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top }).map((b) => b.textContent) })
    ok(`${width}x${height}: no button lies over the small picture`, !over.length, over)
    ok(`${width}x${height}: "Cut to this sphere" can be reached`, await js(() => [...document.querySelectorAll('[aria-label="Cut to this sphere"], .tools .go')].some((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) })))
    await shot(`${width}`)
  }
}
await browser.close()
console.log(bad ? `${bad} wrong` : 'all fine')
process.exit(bad ? 1 : 0)
