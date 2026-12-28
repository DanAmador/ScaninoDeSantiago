// Reviewing by hand: pointing at a spot, reasons, decisions, undo, and words that wait. Needs a server with copies of the notes
// (tests/serve.py) and a real card, so through ../polish/gpu.sh, in several runs because each has to stay short:
//   node tests/reviewing.mjs <http://127.0.0.1:5253/camino/> <folder for pictures> wide|more|phone|slow|versions|small
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part] = process.argv.slice(2)
if (new URL(url).port === '5230') throw new Error('5230 has the real notes')
fs.mkdirSync(out, { recursive: true })
const API = new URL('..', url).href
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
let bad = 0
const t0 = Date.now()
const ok = (what, good, x = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', `${((Date.now() - t0) / 1000).toFixed(0)}s`, what, good ? '' : JSON.stringify(x)) }
const rows = async () => [...(await (await fetch(API + 'splats')).json()), ...(await (await fetch(API + 'phones')).json())]
const row = async (id) => (await rows()).find((r) => r.id === id)
const say = (b) => fetch(API + 'comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ way: 'on-the-site', ...b }) })
const start = async (o) => {
  const page = await (await browser.newContext({ reducedMotion: 'reduce', ...o })).newPage()
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.message) })
  return page
}
const stands = async (page) => {
  await page.waitForSelector('.review', { timeout: 25000 })
  await page.waitForFunction(() => !document.querySelector('.loading') && studio.site.stage.splats.live.get(studio.now().id)?.ready, null, { timeout: 25000 }).catch(() => ok('the splat came', false))
  await page.waitForTimeout(500)
}
const settled = (page) => page.waitForTimeout(450)
const mark = (page) => page.evaluate(() => studio.now().mark)

if (part === 'wide') {
  const A = 'luma-vakner'
  for (const c of (await row(A)).comments) await say({ id: A, remove: c.n })
  await say({ id: A, verdict: '' })
  const page = await start({ viewport: { width: 1280, height: 720 } })
  await page.goto(`${url}?id=${A}`); await stands(page)
  await page.screenshot({ path: out + '/wide-1.png' })
  for (const b of ['Keep', 'Clean up', 'Train again', 'Leave out', 'Point out a problem']) ok(`in sight at once: ${b}`, await page.isVisible(`.review button:has-text("${b}")`))
  // The handles would take a press here; while pointing they do not.
  const sign = await page.evaluate(() => { const b = [...document.querySelectorAll('.hands .sign, .hands .grip')].filter((e) => !e.hidden && getComputedStyle(e).visibility !== 'hidden').map((e) => e.getBoundingClientRect()).find((r) => r.width && r.top > 80 && r.bottom < 640 && r.right < 900); return b && [b.x + b.width / 2, b.y + b.height / 2] })
  await page.click('.point')
  ok('pointing is said', await page.isVisible('text=Press the spot where something is wrong'))
  await page.keyboard.press('Escape')
  ok('Escape ends it', !(await page.isVisible('.pointing')) && (await page.isVisible('.panel')))
  await page.click('.point')
  await page.mouse.click(...(sign ?? [450, 680])); await settled(page)
  ok(sign ? 'pressed where a handle lies: the box opens, the handle is not chosen' : 'pressed where the bar of the handles lies: the box opens', (await page.isVisible('.fault')) && !(await page.evaluate(() => handles.use.getState().key)), sign)
  await page.click('.fault .x')
  // Beside the splat, where nothing is: a hole.
  await page.click('.point'); await page.mouse.click(120, 130); await settled(page)
  ok('a hole can be pointed out too', !!(await mark(page))?.spot && (await page.isVisible('.fault')))
  await page.click('.fault >> text=Holes')
  await page.fill('.fault textarea', 'here one looks through')
  await page.screenshot({ path: out + '/wide-2-box.png' })
  // Another place and back, then a reload.
  await page.evaluate(() => studio.open('luma-horsey')); await page.waitForTimeout(1500)
  ok('another place has no box', !(await page.isVisible('.fault')))
  await page.evaluate((id) => studio.open(id), A); await page.waitForTimeout(1500)
  const back = async (when) => ok(`words, reason and spot are still there ${when}`, (await page.inputValue('.fault textarea')) === 'here one looks through' && (await page.getAttribute('.fault >> text=Holes', 'aria-pressed')) === 'true' && !!(await mark(page))?.spot)
  await back('after another place')
  await page.reload(); await stands(page); await back('after a reload')
  await page.click('.fault .go'); await page.waitForSelector('.fault', { state: 'detached' })
  let r = await row(A)
  ok('stored with reason, words, spot, view and version', r.comments.length === 1 && r.comments[0].reasons.join() === 'holes' && r.comments[0].spot && r.comments[0].way === 'on-the-site', r.comments)
  await page.click('.review .state button'); await settled(page); await page.waitForTimeout(400)
  ok('undo takes it away again', !(await row(A)).comments.length)
  // Without the button, as before.
  await page.mouse.click(460, 300); await page.waitForTimeout(900)
  ok('a press without the button opens Comments, and no box', (await page.isVisible('#tab-comments[aria-selected=true]')) && (await page.isVisible('.panel textarea')) && !(await page.isVisible('.fault')))
  await page.fill('.panel textarea', 'by hand'); await page.click('.panel .reasons >> text=Blurry'); await page.click('.panel form .go'); await page.waitForTimeout(700)
  r = await row(A); ok('and is stored', r.comments[0]?.text === 'by hand' && r.comments[0].reasons.join() === 'blurry')
  ok('its number is on the picture', await page.isVisible('.pins button'))
  await page.click('.tick'); await page.waitForTimeout(500)
  ok('solved: the number goes', (await row(A)).comments[0].solved && !(await page.isVisible('.pins button')))
  await page.screenshot({ path: out + '/wide-3-comments.png' })
  await page.click('.tick'); await page.waitForTimeout(500); ok('open again', await page.isVisible('.pins button'))
  // Decisions.
  await page.click('.review .keep'); await page.waitForTimeout(500); ok('kept', (await row(A)).verdict === 'keep')
  await page.click('.review .out'); await page.waitForTimeout(500); ok('left out', (await row(A)).verdict === 'out')
  await page.click('text=Undo'); await page.waitForTimeout(500); ok('undo: kept again', (await row(A)).verdict === 'keep')
  await page.click('text=Undo'); await page.waitForTimeout(500); ok('once more: no decision', (await row(A)).verdict === '')
  await page.click('.review .clean'); await page.waitForTimeout(500)
  await page.screenshot({ path: out + '/wide-4-redo.png' })
  await page.click('.review .onward'); await page.waitForTimeout(1200)
  ok('next is another phone scan without a decision', await page.evaluate(async (a) => { const { id, rows } = studio.now(); const q = rows.find((r) => r.id === id); return q.phone && q.group === 'look' && id !== a }, A))
  // The board.
  await page.click('.back'); await page.click('text=All splats'); await page.waitForTimeout(500)
  await page.click('.board .choice >> text=Phone'); await page.click('.groups >> text=Needs changes'); await page.waitForTimeout(900)
  ok('the board finds it under Phone, To redo', (await page.locator('.cards li').count()) >= 1 && (await page.innerText('.cards')).includes('1 open comment') && (await page.innerText('.cards')).includes('Blurry'), await page.innerText('.cards'))
  await page.screenshot({ path: out + '/wide-5-board.png' })
  for (const c of (await row(A)).comments) await say({ id: A, remove: c.n })
  await say({ id: A, verdict: '' })
}
if (part === 'more') {
  // A drone splat with several versions; through a photo; as a visitor; without the panel.
  const D = 'drone-0103'
  const page = await start({ viewport: { width: 1440, height: 900 } })
  const had = (await row(D)).comments.length
  await page.goto(`${url}?id=${D}`); await stands(page)
  // It may have been decided already, and opens with another part then.
  await page.click('#tab-versions')
  await page.screenshot({ path: out + '/drone-1.png' })
  await page.click('.point'); await page.screenshot({ path: out + '/drone-2-pointing.png' })
  await page.mouse.click(500, 820); await settled(page)
  ok('pressed where the strip of versions lies', await page.isVisible('.fault'))
  ok('the panel stays where it was', await page.isVisible('#tab-versions[aria-selected=true]'))
  await page.screenshot({ path: out + '/drone-3-box.png' })
  await page.click('.fault >> text=Trained wrong'); await page.click('.fault .go'); await page.waitForSelector('.fault', { state: 'detached' })
  let r = await row(D); ok('stored about the version on screen', r.comments.length === had + 1 && r.comments.at(-1).way === (await page.evaluate(() => studio.now().way)), r.comments.at(-1))
  await page.click('.review .state button'); await page.waitForTimeout(600); ok('undone', (await row(D)).comments.length === had)
  // The camera of a visitor.
  await page.evaluate(() => studio.camera.toVisitor(true)); await page.waitForTimeout(500)
  await page.click('.point'); await page.mouse.click(500, 420); await settled(page)
  ok('with the limits of a visitor', !!(await mark(page))?.box); await page.click('.fault .x')
  // All of it.
  await page.click('.point'); await page.click('text=The whole scan'); await settled(page)
  ok('about the whole scan: no spot', (await page.isVisible('text=What is wrong with it?')) && !(await mark(page)).spot); await page.click('.fault .x')
  // Without the panel.
  await page.click('.hide'); await settled(page); await page.click('.point'); await page.mouse.click(700, 420); await settled(page)
  ok('without the panel', await page.isVisible('.fault')); await page.screenshot({ path: out + '/drone-4-bare.png' }); await page.click('.fault .x'); await page.click('.unhide')
  // Through a photo.
  await page.click('#tab-photos'); await page.click('text=Photo of this view'); await page.waitForTimeout(2500)
  await page.click('.point'); await page.mouse.click(520, 430); await settled(page)
  ok('on a photo', !!(await mark(page))?.photo, await mark(page)); await page.screenshot({ path: out + '/drone-5-photo.png' }); await page.click('.fault .x')
  await page.click('.leave')
  // Comparing without names has no bar: a decision would be about a version nobody knows.
  await page.click('#tab-versions'); await page.click('text=/Help me decide|Go on comparing|Compare the other/'); await page.waitForTimeout(500)
  ok('no bar while two are judged without names', !(await page.isVisible('.review')))
}
if (part === 'phone') {
  const A = 'luma-horsey'
  for (const c of (await row(A)).comments) await say({ id: A, remove: c.n })
  await say({ id: A, verdict: '' })
  const page = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await page.goto(`${url}?id=${A}`); await stands(page)
  await page.screenshot({ path: out + '/phone-1.png' })
  await page.tap('.point'); await page.waitForTimeout(200); await page.screenshot({ path: out + '/phone-2-pointing.png' })
  await page.touchscreen.tap(195, 290); await settled(page)
  ok('the box opens below, the spot stays in sight', await page.evaluate(() => { const b = document.querySelector('.fault').getBoundingClientRect(); const s = document.querySelector('.pins .new').getBoundingClientRect(); return b.bottom >= innerHeight - 1 && s.bottom < b.top }))
  await page.tap('.fault >> text=Floaters'); await page.tap('.fault >> text=Too much cut off'); await page.screenshot({ path: out + '/phone-3-box.png' })
  await page.tap('.fault .go'); await page.waitForSelector('.fault', { state: 'detached' }); ok('saved by fingers', (await row(A)).comments[0]?.reasons.join() === 'floaters,cut-off')
  await page.screenshot({ path: out + '/phone-4-saved.png' })
  await page.tap('.review .clean'); await page.waitForTimeout(500); ok('redo', (await row(A)).verdict === 'redo')
  await page.tap('#tab-comments'); await page.waitForTimeout(400); await page.screenshot({ path: out + '/phone-5-comments.png' })
  await page.tap('.hide'); await settled(page); await page.screenshot({ path: out + '/phone-6-bare.png' })
  await page.tap('.point'); await page.touchscreen.tap(195, 640); await settled(page)
  ok('low in the picture: the box comes from above', await page.evaluate(() => { const b = document.querySelector('.fault').getBoundingClientRect(); return b.top <= 1 && document.querySelector('.pins .new').getBoundingClientRect().top > b.bottom }))
  ok('the tap that opened the box chose no reason', !(await page.locator('.fault .reasons [aria-pressed=true]').count()))
  await page.screenshot({ path: out + '/phone-7-top.png' }); await page.tap('.fault .x'); await page.tap('.unhide')
  await page.touchscreen.tap(100, 300); await page.waitForTimeout(900)
  ok('after marking without the button, field and button can be seen', await page.evaluate(() => { const top = document.querySelector('.review').getBoundingClientRect().top; return document.querySelector('.panel form .go')?.getBoundingClientRect().bottom <= top + 1 && document.querySelector('.panel textarea').getBoundingClientRect().top > 400 }))
  await page.screenshot({ path: out + '/phone-7b-old-way.png' })
  await page.tap('.back'); await page.tap('text=All splats'); await page.waitForTimeout(900); await page.screenshot({ path: out + '/phone-8-board.png' })
  ok('nothing is wider than the phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.evaluate(() => studio.open('drone-0103')); await page.waitForTimeout(5000); await page.screenshot({ path: out + '/phone-9-drone.png' })
  ok('the four stand in the same place for a drone splat', await page.evaluate(() => { const r = document.querySelector('.review').getBoundingClientRect(); return Math.abs(r.bottom - innerHeight) < 1 && r.height < 170 }))
  for (const c of (await row(A)).comments) await say({ id: A, remove: c.n })
  await say({ id: A, verdict: '' })
}
const wipe = async (id) => { for (const c of (await row(id)).comments) await say({ id, remove: c.n }); await say({ id, verdict: '' }) }
/** Nothing of it is cut off or lies under something else. */
const whole = (page, css) => page.evaluate((css) => { const e = document.querySelector(css); if (!e) return false; const r = e.getBoundingClientRect(); return [2, r.height / 2, r.height - 2].every((y) => e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + y))) }, css)
if (part === 'slow') {
  // The laptop takes its time, or does not answer, and Dan goes on meanwhile.
  const [A, B] = ['luma-vakner', 'luma-horsey']
  await wipe(A); await wipe(B)
  const page = await start({ viewport: { width: 1280, height: 720 } })
  let late = 1200, dead = false
  await page.route('**/comment', async (r) => { await new Promise((q) => setTimeout(q, late)); await (dead ? r.abort() : r.continue()).catch(() => {}) })
  await page.goto(`${url}?id=${A}`, { waitUntil: 'commit' })
  await page.waitForSelector('.review', { timeout: 25000 })
  ok('while the scan is on its way the button waits', await page.isDisabled('.point') && (await page.innerText('.point')).includes('Wait until')); await stands(page)
  ok('and then it is there', await page.isEnabled('.point'))
  await page.click('.review .clean'); await page.waitForTimeout(300); await page.click('.review .out')
  ok('a second decision shows at once', (await page.getAttribute('.review .out', 'aria-pressed')) === 'true'); await page.waitForTimeout(1500)
  ok('and stays while the first one arrives', (await page.getAttribute('.review .out', 'aria-pressed')) === 'true'); await page.waitForTimeout(1500)
  ok('the last one is stored', (await row(A)).verdict === 'out', (await row(A)).verdict)
  await page.click('.review .keep'); await page.evaluate((b) => studio.open(b), B); await page.waitForTimeout(1300); await page.click('.review .clean'); await page.waitForTimeout(3200)
  ok('two scans one after the other: both stored', (await row(A)).verdict === 'keep' && (await row(B)).verdict === 'redo')
  // No answer.
  dead = true; late = 700
  await page.click('.review .out'); await page.evaluate((a) => studio.open(a), A); await page.waitForTimeout(1600)
  ok('what could not be sent stays decided here, and not there', (await page.evaluate((b) => studio.now().rows.find((r) => r.id === b).verdict, B)) === 'out' && (await row(B)).verdict === 'redo'); await page.waitForTimeout(3000); await page.screenshot({ path: out + '/slow-1-lost.png' })
  dead = false; await page.waitForFunction(() => !localStorage['camino-studio-waiting'] || localStorage['camino-studio-waiting'] === '[]', null, { timeout: 25000 }); ok('and is sent by itself', (await row(B)).verdict === 'out')
  // Words typed while a reason is being saved.
  await stands(page); await page.click('.point'); await page.mouse.click(450, 300); await page.click('.fault >> text=Blurry')
  ok('after choosing a reason the field still has the focus', await page.evaluate(() => document.activeElement.tagName === 'TEXTAREA'))
  await page.keyboard.press('Control+Enter'); await page.waitForTimeout(150); await page.keyboard.type('typed meanwhile'); await page.waitForTimeout(1500)
  ok('Ctrl and Enter save', (await row(A)).comments[0]?.reasons?.join() === 'blurry')
  ok('what was typed meanwhile is still there', (await page.inputValue('.fault textarea')) === 'typed meanwhile' && !(await page.locator('.fault [aria-pressed=true]').count()))
  // Another press moves the spot only.
  const was = (await mark(page)).spot; await page.mouse.click(300, 420); await settled(page)
  ok('another press moves the spot, the box and the words stay', (await page.inputValue('.fault textarea')) === 'typed meanwhile' && (await mark(page)).spot.join() !== was.join() && (await page.isVisible('#tab-look[aria-selected=true]')))
  await page.click('.fault .x'); ok('closed: the bar says that it is not saved', await page.isVisible('text=Your problem is not saved yet')); await page.screenshot({ path: out + '/slow-2-closed.png' })
  await page.click('text=Go on'); await settled(page); ok('"Go on" brings box, words and spot back', (await page.inputValue('.fault textarea')) === 'typed meanwhile' && !!(await mark(page)).spot)
  // Leaving while it is being saved.
  await page.click('.fault .go'); await page.waitForTimeout(100); await page.evaluate((b) => studio.open(b), B); await page.waitForTimeout(1600); await page.evaluate((a) => studio.open(a), A); await page.waitForTimeout(900)
  ok('left while saving: stored, and no empty box afterwards', (await row(A)).comments.length === 2 && !(await page.isVisible('.fault')) && (await page.evaluate(() => localStorage.getItem('camino-studio-marks') ?? '{}')) === '{}', [(await row(A)).comments.length, await page.isVisible('.fault'), await page.evaluate(() => localStorage.getItem('camino-studio-marks'))])
  // Under Comments the list comes first, and the form has its button.
  await page.click('#tab-comments'); ok('Comments: the first one is in sight, no form', (await whole(page, '.said-list li .see')) && !(await page.isVisible('.panel textarea'))); await page.screenshot({ path: out + '/slow-3-list.png' })
  await stands(page); await page.mouse.click(620, 560); await page.waitForTimeout(900); ok('after a press the form is there, with Save in sight', await whole(page, '.panel .say-it .go')); await page.screenshot({ path: out + '/slow-4-form.png' })
  await wipe(A); await wipe(B)
}
if (part === 'versions') {
  const D = 'drone-0062'
  const page = await start({ viewport: { width: 1440, height: 900 } })
  const { ways, way, ...was } = await row(D)
  await say({ id: D, way, verdict: 'keep' })
  await page.goto(`${url}?id=${D}`); await stands(page)
  ok('nothing is said about what is online that is not known', /You chose Keep\. Visitors see the one published last/.test(await page.innerText('.panel .why')), await page.innerText('.panel .why'))
  ok('the bar names what was kept', /Kept: .+/.test(await page.innerText('.review .state')), await page.innerText('.review .state'))
  await page.click('.point'); await page.mouse.click(500, 420); await settled(page); await page.click('.fault >> text=Floaters'); await page.click('.fault .go'); await page.waitForSelector('.fault', { state: 'detached' }); const made = (await row(D)).comments.at(-1)
  ok('its number is as usual on its own version', !(await page.getAttribute(`.pins [data-n="${made.n}"]`, 'class')))
  await page.screenshot({ path: out + '/versions-1.png' })
  await page.click('#tab-versions'); await page.click('text=/Help me decide|Go on comparing|Compare the other/'); await page.waitForTimeout(2500)
  await page.click('.stop'); await page.waitForTimeout(2500)
  ok('Stop brings back the version that was open', (await page.evaluate(() => studio.now().way)) === way, await page.evaluate(() => studio.now().way))
  const other = ways.find((w) => w.way !== way).way
  await page.evaluate((w) => studio.show(w), other); await page.waitForFunction((w) => studio.now().way === w && !studio.versions.useVersions?.getState().coming, other, { timeout: 20000 }); await page.waitForTimeout(800)
  ok('on another version its number is faded', (await page.getAttribute(`.pins [data-n="${made.n}"]`, 'class')) === 'other')
  ok('and the bar still names the kept one', /Kept: /.test(await page.innerText('.review .state')) && (await page.getAttribute('.review .keep', 'aria-pressed')) === 'false'); await page.screenshot({ path: out + '/versions-2-other.png' })
  await page.click('.back'); await page.click('text=All splats'); await page.click('.groups >> text=Open comments'); await page.waitForTimeout(500); await page.screenshot({ path: out + '/versions-3-board.png' })
  await page.click('.cards >> text=Lanhelas'); await page.waitForTimeout(1200)
  ok('from "Open comments" one comes to the comments', await page.isVisible('#tab-comments[aria-selected=true]')); await page.screenshot({ path: out + '/versions-4-comments.png' })
  await say({ id: D, way, remove: made.n }); await say({ id: D, way: was.judged?.way ?? way, verdict: was.verdict })
}
/** A spot of the big picture with nothing on it: the small picture, the handles and the line of the path take presses for themselves. */
const bare = (page) => page.evaluate(() => {
  const g = studio.site.gl.domElement, c = handles.ctx(), b = g.getBoundingClientRect()
  const line = Array.from({ length: 41 }, (_, i) => { const v = peek.stand(c, i / 40, false).eye.applyMatrix4(handles.stage.group.parent.matrixWorld).project(studio.site.cam); return [b.left + ((v.x + 1) / 2) * b.width, b.top + ((1 - v.y) / 2) * b.height] })
  const all = []
  for (let y = 60; y < innerHeight; y += 6) for (let x = 14; x < innerWidth - 14; x += 6) if (document.elementFromPoint(x, y) === g || document.elementFromPoint(x, y)?.closest('.glass')) all.push([x, y, Math.min(...line.map((p) => Math.hypot(p[0] - x, p[1] - y)))])
  return all.sort((a, b) => b[2] - a[2])[0].slice(0, 2)
})
if (part === 'small') {
  const A = 'luma-vakner'
  await wipe(A)
  for (const [w, h] of [[844, 390], [667, 330], [375, 560], [390, 664]]) {
    const page = await start({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const at = `${w}x${h}`
    await page.goto(`${url}?id=${A}`); await stands(page)
    await page.tap('.point'); await page.waitForTimeout(200); await page.touchscreen.tap(w > h ? w * .4 : w / 2, w > h ? h * .45 : h / 4); await settled(page)
    ok(`${at}: Save is whole`, await whole(page, '.fault .go')); ok(`${at}: the spot is free`, await page.evaluate(() => { const s = document.querySelector('.pins .new').getBoundingClientRect(); return !document.elementFromPoint(s.x + 16, s.y + 16)?.closest('.fault') }))
    await page.screenshot({ path: `${out}/small-${at}-box.png` })
    if (w > h) { await page.touchscreen.tap(60, h / 2); await settled(page); ok(`${at}: a second tap moves the spot and chooses nothing`, (await page.isVisible('.fault')) && !(await page.locator('.fault [aria-pressed=true]').count())) }
    await page.tap('.fault .x')
    if (w < h) { await page.touchscreen.tap(...(await bare(page))); await page.waitForTimeout(900); ok(`${at}: pressed without the button, Save is whole`, await whole(page, '.panel .say-it .go')); await page.screenshot({ path: `${out}/small-${at}-form.png` }) }
    if (w === 390) { await page.tap('.back'); await page.tap('text=All splats'); await page.waitForTimeout(700); ok('all filters of the board are in sight', await whole(page, '.groups button:last-child') && (await page.evaluate(() => document.querySelector('.groups button:last-child').getBoundingClientRect().right <= innerWidth))); await page.screenshot({ path: out + '/small-board.png' }) }
    await page.context().close()
  }
}
await browser.close()
console.log(bad ? `${bad} wrong` : 'all good')
process.exit(bad ? 1 : 0)
