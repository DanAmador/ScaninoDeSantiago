// Comparing versions as Dan does it, with the real scans. One short run on the graphics card for each part:
//   bash ../polish/gpu.sh node tests/compare.mjs <http://localhost:5281/camino/> <folder for pictures> wide|blind|slow|online|phone
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part = 'wide'] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] })
const phone = part === 'phone'
const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } : { viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
page.setDefaultTimeout(15000)
let bad = 0
const t0 = Date.now()
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const ok = (what, good, x = '') => { if (!good) bad++; say(good ? 'ok  ' : 'FAIL', what, typeof x === 'string' ? x : JSON.stringify(x)) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => m.type() === 'error' && say('console', m.text().slice(0, 200)))
const ID = 'drone-0103', [P, U, L] = ['test-3-20k-steps', 'test-1-current-recipe', 'test-8-trained-at-600k-short']
const pic = (n) => page.screenshot({ path: `${out}/${part}-${n}.jpg`, type: 'jpeg', quality: 86 })
const cam = () => page.evaluate(() => { const c = studio.site.cam; return [...c.matrixWorld.elements, ...[0, 5, 8, 9].map((i) => c.projectionMatrix.elements[i])].map((v) => +v.toFixed(9)) })
const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
// What the picture shows, and who moves it: behind one button now.
const menu = async (n) => { if (!(await page.$('.tools .menu > div'))) await page.click('.tools .menu > button'); await page.click(`.tools .menu button[aria-label="${n}"]`); await page.click('.tools .menu > button') }
const inside = () => page.evaluate(() => studio.versions.inside())
const stands = (id = ID) => page.waitForFunction((id) => window.studio?.versions.holds(id) && studio.versions.inside().held.some((h) => h.weight === 1 && h.drawn > 0), id, { timeout: 60000 })
const on = (way) => page.waitForFunction((w) => { const v = studio.versions.inside(); return v.main.replace('*', '') === w && !v.goal && !v.next }, way, { timeout: 40000 })
const tile = (name) => page.locator('.strip button', { hasText: name }).first()
if (/:5230/.test(url)) throw new Error('5230 is the real page')
try {
  // Starts without answers, on the copy of the notes
  const api = new URL('..', url).href
  const post = (b) => page.request.post(api + 'rank', { data: { id: ID, ...b } })
  await page.request.post(api + 'comment', { data: { id: ID, way: P, verdict: '' } }); await post({ way: U, words: '' }); for (const s of (await (await page.request.get(api + 'splats')).json()).find((r) => r.id === ID).trial.log ?? []) await post({ undo: s.key })
  const at = part === 'online' ? 'drone-0062' : ID
  if (part === 'online') await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${url}?id=${at}`); await stands(at)
  // The site's own styles lie under those of the studio: a name used in both once left this row without any height.
  const row = await page.evaluate(() => { const r = document.querySelector('.strip')?.getBoundingClientRect(), i = [...document.querySelectorAll('.strip i')].map((e) => e.getBoundingClientRect().height); return [r?.height ?? 0, Math.max(0, ...i)] })
  if (part !== 'blind' && part !== 'online') ok('the row of versions is as high as its pictures', row[1] > 20 && row[0] > row[1], row)
  if (part !== 'online') ok('opens with the pick', (await inside()).main === P, (await inside()).main)
  await page.waitForTimeout(phone ? 2500 : 1500)
  if (part === 'wide') {
    // A view of one's own, then everything that must not move it
    await menu('Move freely')
    await page.mouse.move(500, 300); await page.mouse.down(); await page.mouse.move(620, 330, { steps: 5 }); await page.mouse.up(); await page.mouse.wheel(0, -500)
    await page.waitForTimeout(1800)
    await page.evaluate(() => { const s = studio.camera.seen(); studio.camera.lookFrom(s.eye.toArray(), s.look.toArray()) }) /* lets go of the swing that is left */; await page.waitForTimeout(300); const c0 = await cam(); let c = 0; await page.waitForTimeout(700); say('at rest it moves by', far(c0, await cam()))
    const still = async (what = '') => { const d = far(c0, await cam()); if (d > c) say('camera moved', d, what); c = Math.max(c, d) }
    await pic('1-open')
    await tile('Usual training').click(); await on(U); await still(1)
    ok('the address follows', page.url().includes(U))
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(900); await still(2)
    const no = await tile('Longer training').locator('.number').innerText(); await page.keyboard.press(no); await on(P); await still(3)
    await page.waitForTimeout(600); await page.keyboard.down(' '); await page.waitForTimeout(500)
    const held = (await inside()).main; await page.keyboard.up(' '); await page.waitForTimeout(500)
    ok('space shows the other while held', held !== P && (await inside()).main === P, held); await still(4)
    // Slider, line
    await page.evaluate(() => studio.versions.hold(0.5)); await page.waitForTimeout(200)
    ok('stops between', (await inside()).held.filter((h) => h.weight === 0.5).length === 2); await still(5)
    await page.click('.mix button:has-text("Line")'); await page.waitForTimeout(300); await pic('2-line'); await still(6)
    const b = await page.locator('.divide > div').boundingBox()
    await page.mouse.move(b.x + 22, 250); await page.mouse.down(); await page.mouse.move(b.x - 200, 250, { steps: 4 }); await page.mouse.up()
    ok('the line can be dragged', (await page.evaluate(() => +document.querySelector('.mix input').value)) < 0.4); await still(7)
    await page.click('.mix button:has-text("Line")')
    // A quick change of mind
    await page.evaluate(() => { window.jumps = 0; let was; const id = setInterval(() => {}, 1e6); const f = () => { const h = studio.versions.inside().held; const w = Object.fromEntries(h.map((x) => [x.key, x.weight])); if (was) for (const k in w) jumps = Math.max(jumps, Math.abs(w[k] - (was[k] ?? 0))); was = w; if (!window.enough) requestAnimationFrame(f) }; requestAnimationFrame(f) })
    await tile('Usual training').click(); await page.waitForTimeout(250); await tile('Longer training').click(); await page.waitForTimeout(200); await tile('Usual training').click(); await on(U)
    const j = await page.evaluate(() => { window.enough = true; return jumps })
    ok('turning round on the way makes no jump', j > 0 && j < 0.16, String(j)); await still(8)
    // Pressed while blinking: stays there. After the slider the arrows still choose versions. The strip goes on.
    await page.click('.mix button:has-text("Blink")'); await page.waitForTimeout(1200); await tile('Usual training').click(); await on(U); await page.waitForTimeout(2200)
    ok('a press ends Blink', (await inside()).main === U && (await page.getAttribute('.mix button:has-text("Blink")', 'aria-pressed')) === 'false')
    await page.locator('.mix input').click(); await page.waitForTimeout(400); const from = (await inside()).main; await page.keyboard.press('ArrowRight'); await page.waitForFunction((f) => studio.versions.inside().main !== f, from, { timeout: 30000 }); ok('arrows change the version after the slider was used', true); await still('arrow')
    await tile('Usual training').click(); await on(U)
    ok('an arrow where the strip goes on', (await page.locator('.far').count()) > 0)
    // Small pictures of those that were never shown from here
    await page.waitForFunction(() => { const q = studio.versions.useVersions.getState(); const r = studio.versions.inside().held.filter((h) => h.state === 'ready' && !h.key.endsWith('*')); return r.length > 3 && r.every((h) => q.pictures[h.key]?.view === q.view) }, null, { timeout: 30000 }).then(() => ok('every version that is here has its picture from this view', true), async () => ok('every version that is here has its picture from this view', false, await page.evaluate(() => [studio.versions.inside().held.map((h) => [h.key, h.state]), Object.keys(studio.versions.useVersions.getState().pictures)])))
    await still('pictures'); await pic('5-pictures')
    // A press on the picture leaves the list of versions open
    await page.mouse.click(420, 420); await page.waitForTimeout(400)
    ok('a press only offers a comment', await page.isVisible('.pins .say') && await page.isVisible('.ranked'))
    await page.click('.pins .say'); await page.waitForTimeout(300); ok('and leads there when wanted', await page.isVisible('textarea') && await page.isVisible('text=Spot marked')); await page.click('.marked button'); await page.click('#tab-versions')
    // Remark and order
    await page.fill('.ranked li.on .words', 'Roofs a little soft'); await page.keyboard.press('Enter'); await page.waitForSelector('.said:has-text("Saved")')
    await page.click('button[aria-label="Longer training: better"]'); await page.waitForTimeout(500)
    await page.click('button[aria-label="Usual training: better"]'); await page.waitForTimeout(500)
    await page.click('button[aria-label="Usual training: better"]'); await page.waitForTimeout(500)
    ok('the favourite is on top', /Usual training/.test(await page.locator('.ranked li').first().innerText()), await page.locator('.ranked li').first().innerText())
    await pic('3-order'); await still(9)
    ok('the camera never moved', c === 0, String(c))
    // Reload, and back again
    await page.reload(); await stands(); await page.waitForTimeout(800)
    ok('a reload finds the same view', far(c0, await cam()) < 1e-3, String(far(c0, await cam())))
    ok('and the same version and order', (await inside()).main === U && /Usual training/.test(await page.locator('.ranked li').first().innerText()))
    await page.click('.panel .back'); await page.waitForTimeout(1500); await page.evaluate((id) => studio.open(id), ID); await stands(); await page.waitForTimeout(600)
    // Opened anew it shows its whole path, see tests/opening.mjs.
    ok('opened anew it is seen from where the whole path is', await page.evaluate(() => studio.now().camera === 'free') && far(c0, await cam()) > 1e-3)
    for (const j of ['From above', 'Close up', 'The edge', 'Trees']) { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click(`.views button:has-text("${j}")`); await page.waitForTimeout(1300); await pic('4-' + j.replaceAll(' ', '-')) }
    await page.click('.views button:has-text("Last view")'); await page.waitForTimeout(300)
  } else if (part === 'blind') {
    const c0 = await cam()
    const judged = async () => (await (await page.request.get(api + 'splats')).json()).find((r) => r.id === ID)
    await page.click('button:has-text("Help me decide")')
    await page.waitForSelector('.answers button:not([disabled])', { timeout: 40000 }); const address = page.url()
    const names = /training|points|million|settings|version,/i
    ok('nothing tells which is which', !names.test(await page.innerText('.studio')) && !(await page.$('.strip')))
    ok('few questions', /4 questions left/.test(await page.innerText('.panel')), await page.innerText('.panel .soft'))
    await pic('1-question')
    await page.keyboard.press('2'); await page.waitForTimeout(800); await page.keyboard.press('1'); await page.waitForTimeout(800)
    ok('the address stays silent', page.url() === address)
    await page.mouse.click(900, 300); await page.waitForTimeout(700)
    ok('a press on the right half shows B', await page.evaluate(() => studio.now().way === studio.now().blind.b))
    // Another device answers in the same moment: taking back takes one's own
    await page.click('.answers button:has-text("A is better")'); await page.waitForSelector('button:has-text("Take this answer back")')
    await post({ key: 'other-device-1', order: [[U]] })
    await page.click('button:has-text("Take this answer back")'); await page.waitForSelector('.answers'); await page.waitForTimeout(400)
    ok('only the own answer is taken back', JSON.stringify((await judged()).trial.log.map((s) => s.key)) === '["other-device-1"]', (await judged()).trial.log)
    await post({ undo: 'other-device-1' }); await page.waitForTimeout(200)
    // To the end: Usual training wins whenever it is there
    let n = 0
    for (; n < 6; n++) {
      await page.waitForSelector('.answers button:not([disabled])', { timeout: 30000 })
      const win = await page.evaluate((U) => (studio.now().blind.b === U ? 'B' : 'A'), U)
      await page.click(`.answers button:has-text("${win} is better")`); await page.waitForSelector('button:has-text("Take this answer back")')
      if (await page.isVisible('.won')) break
      if (names.test(await page.innerText('.studio'))) ok('no names between questions', false, await page.innerText('.studio'))
      await page.click('button:has-text("Next two")')
    }
    ok('the favourite after', n <= 4, String(n + 1) + ' answers')
    const fav = await page.innerText('.won strong'); await page.waitForTimeout(1500); ok('it comes on screen', /Usual training/.test(fav) && (await inside()).main === U, fav); await pic('2-favourite')
    await page.click('button:has-text("Keep it")'); await page.waitForSelector('text=Kept.'); const v = await judged(); ok('and is kept', v.verdict === 'keep' && v.judged.way === U, v.judged)
    await page.click('button:has-text("See your order")'); await page.waitForTimeout(700); ok('"See your order" shows the order', await page.isVisible('h3:has-text("Your order")')); await pic('3-after')
    ok('the camera never moved', far(c0, await cam()) === 0)
    // Keep pressed while another version is on its way
    await page.evaluate(() => document.querySelector('.panel').scrollTo(0, 0)); await tile('Short training').or(tile('Small and short')).first().click()
    if ((await inside()).main === U) ok('no decision while another one is coming', await page.isDisabled('.verdict .keep'))
    await on(L); await page.waitForTimeout(200); ok('Keep names what is on screen, and is not green', /Small and short/.test(await page.innerText('.verdict .keep')) && (await page.getAttribute('.verdict .keep', 'aria-pressed')) === 'false', await page.innerText('.verdict .keep'))
    await page.click('.verdict .keep'); await page.waitForTimeout(500); ok('keeps that one', (await judged()).judged.way === L)
    const undo = async () => { await page.click('[aria-label="Undo the decision"]'); await page.waitForTimeout(600) }
    await undo(); ok('Undo: the one kept before is kept again', (await judged()).verdict === 'keep' && (await judged()).judged.way === U, (await judged()).judged)
    await undo(); ok('and once more: no decision', (await judged()).verdict === '')
    // A photo as one of the versions
    await page.click('#tab-photos'); await page.click('text=Photo of this view'); await page.waitForTimeout(2500); await pic('4-photo')
    const c1 = await cam()
    await page.keyboard.press('2'); await page.waitForTimeout(2500); await pic('5-same-as-splat')
    ok('from the photo to a version, without moving', far(c1, await cam()) === 0 && (await page.evaluate(() => studio.now().fade)) === 0)
    await tile('Real photo').click(); ok('and back', (await page.evaluate(() => studio.now().fade)) === 1)
    await page.click('.photobar .leave'); await page.waitForTimeout(500); await page.click('#tab-versions')
    // The large one, only on request
    const t = Date.now(); await tile('Large and longer').click(); await on('test-2-3M-splats-20k-steps'); say('the large one took', Date.now() - t, 'ms')
    say(JSON.stringify((await inside()).held.map((h) => [h.key, h.up, h.drawn])), 'heap MB', await page.evaluate(() => performance.memory.usedJSHeapSize / 1e6 | 0))
    const pace = () => page.evaluate(() => new Promise((r) => { const l = []; let p = 0; const f = (t) => { if (p) l.push(t - p); p = t; l.length < 90 ? requestAnimationFrame(f) : r([l.sort((a, b) => a - b)[45].toFixed(1), l[85].toFixed(1)]) }; requestAnimationFrame(f) }))
    await page.evaluate(() => studio.versions.hold(0.5)); say('half way between large and other, ms a frame (usual, slow)', await pace())
    for (const s of (await judged()).trial.log) await post({ undo: s.key }); await page.click('.panel .back'); await page.waitForTimeout(1500)
    await page.click('button:has-text("All splats")'); await page.waitForSelector('.compare-next', { timeout: 20000 }); await pic('6-board')
    ok('the board has a button to the next one', await page.isVisible('.compare-next'), await page.innerText('.compare-next'))
  } else if (part === 'slow') {
    // "Help me decide" before the splat is there; the second one does not come at first; a connection that hangs
    let hang = '', blocked = '', asked = 0
    await page.route('**/cut?*', async (r) => {
      const w = new URL(r.request().url()).searchParams.get('way')
      if (w === hang) return void asked++
      if (w === blocked) return r.abort()
      await r.continue()
    })
    let let_ = false; await page.route(/cut\?.*test-3-20k/, async (r) => { while (!let_) await new Promise((q) => setTimeout(q, 200)); await r.continue() })
    await page.reload(); await page.waitForSelector('button:has-text("Help me decide")', { timeout: 30000 })
    ok('not before the splat is here', await page.isDisabled('button:has-text("Help me decide")'))
    let_ = true; blocked = 'test-12-winners-combined'; await stands()
    await page.click('button:has-text("Help me decide")')
    await page.waitForSelector('button:has-text("Try again"), .answers button:not([disabled])', { timeout: 40000 })
    ok('says that one did not load', await page.isVisible('button:has-text("Try again")')); blocked = ''
    { await page.click('button:has-text("Try again")'); await page.waitForSelector('.answers button:not([disabled])', { timeout: 40000 }); ok('"Try again" fetches the second one', true) }
    await page.click('button:has-text("Stop")'); await page.waitForTimeout(500)
    // One hangs: asked for again after a while
    hang = 'test-6-trained-at-600k'; await tile('Small, 600').click(); await page.waitForTimeout(9000); const was = asked; await tile('Small, 600').click(); await page.waitForTimeout(500)
    ok('a second press starts a hanging one afresh', asked === was + 1, [was, asked]); hang = ''
    await page.waitForTimeout(8600); await tile('Small, 600').click(); await on('test-6-trained-at-600k'); ok('and then it comes', true)
    // A remark from another device is not wiped out by looking at it
    await tile('Longer training').click(); await on(P); await post({ way: P, words: 'Written on the phone' })
    await page.click('.ranked li.on .words'); await page.keyboard.press('Tab'); await tile('Small, 600').click(); await on('test-6-trained-at-600k'); await page.waitForTimeout(500)
    ok('the remark of another device stays', (await (await page.request.get(api + 'splats')).json()).find((r) => r.id === ID).trial.words[P] === 'Written on the phone'); await post({ way: P, words: '' })
  } else if (part === 'online') {
    await page.waitForTimeout(1500); const c0 = await cam(); const first = (await inside()).main
    await page.evaluate(() => { window.between = 0; window.empty = 0; const f = () => { const h = studio.versions.inside().held; between += h.some((x) => x.weight > 0 && x.weight < 1); empty += !h.some((x) => x.weight === 1 && x.drawn > 0); if (!window.enough) requestAnimationFrame(f) }; f() })
    await tile('On the site now').click(); await on('on-the-site'); await page.waitForTimeout(1500); await pic('1-published')
    const drawn = (await inside()).held; say(JSON.stringify(drawn.map((h) => [h.key, h.drawn])))
    await page.keyboard.down(' '); await page.waitForTimeout(400); ok('back while held', (await inside()).main === first); await page.keyboard.up(' '); await page.waitForTimeout(400); ok('and the published one again', (await inside()).main === 'on-the-site')
    await tile('First version').click(); await on('full-width'); await page.waitForTimeout(500); await pic('2-first')
    const b = await page.evaluate(() => { window.enough = true; return [between, empty] })
    ok('with "reduce motion" it changes at once, and never through nothing', !b[0] && !b[1], b)
    ok('the camera never moved', far(c0, await cam()) === 0, String(far(c0, await cam())))
    await menu('Raw splat'); await page.waitForFunction(() => /\*$/.test(studio.versions.inside().main) && !studio.versions.inside().goal, null, { timeout: 25000 }); await page.waitForTimeout(500); await pic('3-raw')
    await tile('Long training').click(); await page.waitForFunction(() => studio.versions.inside().main === 'long*', null, { timeout: 25000 }); ok('raw to raw', true, (await inside()).held.map((h) => [h.key, h.weight]))
    await menu('As on the site'); await on('long'); await page.waitForTimeout(400); await pic('4-back'); ok('and back to the site', (await inside()).main === 'long' && far(c0, await cam()) === 0, (await inside()).main)
    // Drag to another rank, and back out of it
    await page.click('#tab-versions'); await page.waitForTimeout(300)
    const grip = page.locator('.ranked .grip'); const n = await grip.count(); await grip.last().scrollIntoViewIfNeeded(); const g = await grip.last().boundingBox(); const h = await grip.first().boundingBox()
    const name = await page.locator('.ranked li .see strong').nth(n - 1).innerText()
    await page.mouse.move(g.x + 15, g.y + 15); await page.mouse.down(); await page.mouse.move(g.x + 15, h.y - 20, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(700)
    ok('dragged into the order', (await page.locator('.ranked li .see strong').first().innerText()) === name && (await page.isVisible('h3:has-text("Your order")')), name)
    await page.click('button:has-text("Undo the last answer")'); await page.waitForTimeout(700); ok('and undone', !(await page.isVisible('h3:has-text("Your order")')))
    await page.click('.tools .hide'); await page.waitForTimeout(500); await pic('5-no-panel'); await page.click('.unhide')
  } else {
    const c0 = await cam()
    ok('it is taken for a phone', await page.evaluate(() => matchMedia('(pointer: coarse)').matches))
    await pic('1-open')
    await page.waitForFunction(() => studio.versions.inside().held.length === 2 && studio.versions.inside().held.every((h) => h.state === 'ready'), null, { timeout: 30000 })
    const seconds = await page.evaluate(() => studio.versions.inside().held[1].key)
    await page.evaluate((w) => studio.show(w), seconds); await on(seconds); await page.waitForTimeout(700); await pic('2-second')
    ok('two are kept', (await inside()).held.length === 2)
    await page.waitForTimeout(4500)
    ok('at rest only one is drawn', (await inside()).held.filter((h) => h.up).length === 1)
    await page.evaluate(() => studio.versions.hold(0.5)); await page.waitForFunction(() => studio.versions.inside().held.filter((h) => h.weight === 0.5).length === 2); ok('the slider wakes the other', true); await pic('3-between')
    await page.evaluate((w) => studio.show(w), L); await on(L); await page.waitForTimeout(900)
    ok('a third one replaces the oldest', (await inside()).held.length === 2, (await inside()).held.map((h) => h.key))
    // The site's own camera settles for a while after arriving, in the last digits
    ok('the camera never moved', far(c0, await cam()) < 1e-9, String(far(c0, await cam())))
    const free = () => page.evaluate(() => { const top = document.querySelector('.tools').getBoundingClientRect().bottom; const low = Math.min(...[...document.querySelectorAll('.mix, .reel, .panel')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().top)); return [Math.round(low - top), innerHeight] })
    say('free picture, of', await free())
    await page.click('.pull'); await page.waitForTimeout(400); await pic('5-pulled-up'); await page.click('.pull')
    await page.click('.dots-more'); await page.waitForTimeout(200); await page.click('.mix button:has-text("Line")'); await page.click('.dots-more'); await page.waitForTimeout(500); await pic('6-line'); await page.click('.dots-more'); await page.click('.mix button:has-text("Line")'); await page.click('.dots-more')
    await page.click('.tools .hide'); await page.waitForTimeout(500); await pic('7-no-panel'); ok('without the panel there is still a strip', await page.isVisible('.strip')); await page.click('.unhide'); await page.waitForTimeout(300)
    await page.setViewportSize({ width: 390, height: 664 }); await page.waitForTimeout(900); say('free picture on a low screen', await free()); ok('more than a third of a low screen', (await free())[0] > 664 / 3); await pic('8-low')
    await page.click('.pull'); await page.click('button:has-text("Help me decide")'); await page.waitForSelector('.answers button:not([disabled])', { timeout: 40000 }); await page.waitForTimeout(600); say('free picture while judging', await free()); await pic('4-blind')
    await page.touchscreen.tap(330, 200); await page.waitForTimeout(1200)
    ok('a tap on the right half shows B', await page.evaluate(() => studio.now().way === studio.now().blind.b))
    ok('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
} catch (e) { bad++; say('STOPPED', e.message.split('\n').slice(0, 3).join(' '), JSON.stringify(await inside().catch(() => ''))); await pic('stopped').catch(() => {}) }
await browser.close(); console.log(bad ? bad + ' WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
