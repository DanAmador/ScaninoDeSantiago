// What the owner does, by hand only (clicks, drags, keys), in Chrome on the graphics card. Each part is one short run:
//   bash ../polish/gpu.sh node tests/owner.mjs <http://localhost:5251/camino/> <folder for pictures> tour|photo|look [phone]
// "look" changes settings from a photo, saves and loads the page again; tests/public.mjs then compares with the public build.
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, ...more] = process.argv.slice(2)
const phone = more.includes('phone')
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
// What the picture shows, and who moves it: behind one button now.
const menu = async (n) => { if (!(await page.$('.tools .menu > div'))) await page.click('.tools .menu > button'); await page.click(`.tools .menu button[aria-label="${n}"]`); await page.click('.tools .menu > button') }
// The groups of settings, and the view that visitors get.
const group = async (n) => { const b = page.locator('.fold h3 button', { hasText: n }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); await page.waitForTimeout(150) }
const useView = async (n) => { await group('Where one looks from'); const l = page.locator('.line', { has: page.locator(`.head span:text-is("${n}")`) }); if (!(await l.getAttribute('class')).includes(' on')) await l.locator('.head').click(); await page.waitForTimeout(150); await page.click('text=Use my view now'); await page.waitForTimeout(200); const y = page.locator('button:text-is("Use it anyway")'); if (await y.count()) await y.click(); await page.waitForTimeout(500) }
const reset = async () => { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click('.views button:text-is("Reset view")') }
page.setDefaultTimeout(9000)
const t0 = Date.now()
let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const ok = (what, good, x = '') => { if (!good) bad++; say(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => m.type() === 'error' && say(m.type(), m.text().slice(0, 250)))
page.on('response', (r) => r.status() >= 400 && say(r.status(), r.url()))
const shot = async (n) => { await page.screenshot({ path: `${out}/${phone ? 'phone' : 'desk'}-${n}.jpg`, type: 'jpeg', quality: 84 }); say('picture', n) }
const here = () => page.waitForFunction(() => !document.querySelector('.loading, .strip [aria-busy]') && !!document.querySelector('.panel') && !document.querySelector('.ui.early'), null, { timeout: 45000 }).then(() => page.waitForTimeout(1200))
const press = (s) => page.click(s)
const tab = (n) => press(`.tabs button:has-text("${n}")`)
const tool = (n) => menu(n)
const slide = (n) => page.locator('.slide', { hasText: n }).locator('input')
const middle = () => page.evaluate(() => { const r = document.querySelector('.glass').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * (innerWidth < 800 ? 0.27 : 0.5) } })
const drag = async (dx, dy = 0) => { const m = await middle(); await page.mouse.move(m.x, m.y); await page.mouse.down(); await page.mouse.move(m.x + dx, m.y + dy, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(700) }
const version = async (n) => { if (phone) await page.click('#tab-versions'); await press(`${phone ? '.ranked .see' : '.strip button'}:has-text("${n}")`); await page.waitForTimeout(300); await here() }
const open = async (id) => { await page.goto(`${url}?id=${id}`); await page.waitForSelector('.panel', { timeout: 40000 }); await here(); await page.click('#tab-look'); await page.waitForTimeout(1200) }
const now = (k) => page.evaluate((k) => studio.now()[k], k)
/** The middle of a small picture on screen, to press it with the mouse. */
const small = () => page.evaluate(() => {
  const { cam, stage } = studio.site
  const V = cam.position.constructor
  const r = document.querySelector('canvas').getBoundingClientRect()
  let hit
  stage.splats.group.parent.traverse((m) => {
    if (hit || !(m.userData.i >= 0)) return
    const c = m.geometry.attributes.position
    const v = new V()
    for (let k = 0; k < c.count; k++) v.add(new V().fromBufferAttribute(c, k))
    v.multiplyScalar(1 / c.count).applyMatrix4(m.matrixWorld).project(cam)
    const [x, y] = [r.x + ((v.x + 1) / 2) * r.width, r.y + ((1 - v.y) / 2) * r.height]
    if (x > r.x + 150 && x < r.right - 100 && y > 130 && y < r.bottom - 150) hit = { x, y }
  })
  return hit
})
try {
  if (part === 'tour') {
    await page.goto(url)
    await page.waitForFunction(() => window.studio?.site.stage && studio.get().ready, null, { timeout: 45000 }); await page.waitForTimeout(1800)
    await shot('1-map')
    ok('dots on the map', (await page.$$('.dots button:not([hidden])')).length > 20)
    await press('.top-bar button:has-text("All splats")'); await page.waitForTimeout(900); await shot('2-all-splats')
    await press('.groups button:has-text("Accepted")'); await page.waitForTimeout(400); await press('.cards button:has-text("Carme Convent")')
    await page.waitForSelector('.panel'); await here(); await page.waitForTimeout(1500); await shot('3-convent')
    ok('recommended version', (await now('way')) === (await page.evaluate(() => studio.now().rows.find((r) => r.id === 'drone-0084').way)))
    await tool('Raw splat'); await page.waitForTimeout(1300); await shot('4-raw'); await tool('As on the site')
    if (!phone) { await version('First version'); await shot('5-other-version'); ok('version in the address', /way=full-width/.test(page.url()), page.url()) }
    await press('.panel .back'); await page.waitForTimeout(1500); await press('.top-bar button:has-text("All splats")')
    for (const g of ['Needs changes', 'Waiting for you', 'Accepted']) { await press(`.groups button:has-text("${g}")`); await page.waitForTimeout(300); if (await page.locator('.cards button', { hasText: 'Lanhelas' }).count()) break } await press('.cards button:has-text("Lanhelas")'); await page.waitForSelector('.panel'); await here()
    await shot('6-lanhelas-new'); await version('On the site now'); await page.waitForTimeout(2500); await shot('7-lanhelas-on-the-site')
    ok('the file of the site', await page.evaluate(() => !!studio.site.stage.splats.live.get('drone-0062')?.mesh?.paged)); say(page.url())
  }
  if (part === 'photo') {
    await open('drone-0084')
    await tab('Photos'); await press('text=Show cameras'); await tool('Move freely'); await page.waitForTimeout(3500); await shot('8-cameras')
    await press('text=Photo of this view'); await page.waitForTimeout(2600)
    await page.locator('.photobar input').fill('0.5'); await page.waitForTimeout(500); await shot('9-photo-faded')
    await page.locator('.photobar input').fill('0'); await page.waitForTimeout(400); await shot('9b-photo-off'); await page.locator('.photobar input').fill('1')
    const m = await middle()
    phone ? await page.touchscreen.tap(m.x - 90, m.y + 40) : await page.mouse.click(m.x, m.y)
    await page.waitForSelector('.marked'); await page.fill('textarea', 'Test: this wall is blurred'); await page.waitForTimeout(400); await shot('10-comment')
    await press('text=Save comment'); await page.waitForSelector('.said-list li:has-text("Test: this wall")').then(() => ok('comment listed', true), () => ok('comment listed', false))
    const i = await now('shot'); await press('.photobar .leave'); await page.waitForTimeout(500)
    ok('left the photo', (await now('camera')) !== 'photo')
    await page.locator('.said-list li:has-text("Test: this wall") .see').last().click(); await page.waitForTimeout(1500); ok('the comment opens its photo', (await now('shot')) === i, [await now('shot'), i])
    ok('its pin is there', (await page.$$('.pins button:not([hidden])')).length > 0)
    await press('.photobar .leave'); await page.waitForTimeout(400)
    if (!phone) {
      await tab('Photos'); await press('text=See all cameras'); await page.waitForTimeout(2500); await shot('11-all-cameras')
      const at = await small()
      if (at) { await page.mouse.move(at.x, at.y); await page.waitForTimeout(300); await page.mouse.click(at.x, at.y); await page.waitForTimeout(600) }
      ok('a frame opens its photo', at && (await now('camera')) === 'photo', at)
    }
  }
  if (part === 'look') {
    await open('drone-0084'); await shot('12-before')
    // Another value than the last run left, or there would be nothing to save.
    const haze = (await page.evaluate(() => studio.entry('drone-0084').scene?.look?.haze)) === 0.6 ? 0.5 : 0.6
    await tab('Photos'); await tool('Move freely'); if (!phone) await drag(-260, 30)
    await press('text=Photo of this view'); await page.waitForTimeout(2200)
    await tab('Look'); await group('Mood'); await slide('Soft fog').fill(String(haze)); await slide('Brightness').fill('0.6')
    await press('.photobar .leave').catch(() => {}); await page.waitForTimeout(500); await useView(phone ? 'Closer view, phone' : 'Closer view, computer'); await page.waitForTimeout(500); await shot('13-changed')
    ok('the site is shown, not the photo', (await now('camera')) !== 'photo')
    const want = await page.evaluate(() => studio.entry('drone-0084'))
    await press('.savebar .go'); await page.waitForSelector('text=It goes online').then(() => ok('saved', true), () => ok('saved', false))
    await page.reload(); await page.waitForSelector('.panel', { timeout: 40000 }); await here(); await page.click('#tab-look'); await page.waitForTimeout(1500)
    const got = await page.evaluate(() => studio.entry('drone-0084'))
    const flat = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x))
    ok('kept after loading again', flat(want) === flat(got) && got.scene.look.haze === haze && got.scene.look.exposure === 0.6, [want, got]); say(JSON.stringify(got))
    ok('nothing left to save', !(await page.$('.savebar')))
    await press('.tools .hide'); await page.waitForTimeout(3500); await shot('14-as-a-visitor')
  }
} catch (e) { bad++; say('STOPPED', e.message.split('\n')[0]); await shot('stopped') }
await browser.close(); say(bad ? bad + ' WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
