// The real studio in Chrome on the graphics card, one short run (90 s at most):
//   bash ../polish/gpu.sh node tests/together.mjs <http://localhost:port/camino/> <folder for pictures> [phone] [id=drone-0084]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, ...more] = process.argv.slice(2)
const small = more.includes('phone')
const id = more.find((m) => m.startsWith('id='))?.slice(3) ?? 'drone-0084'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(small ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
// What the picture shows, and who moves it: behind one button now.
const menu = async (n) => { if (!(await page.$('.tools .menu > div'))) await page.click('.tools .menu > button'); await page.click(`.tools .menu button[aria-label="${n}"]`); await page.click('.tools .menu > button') }
// The groups of settings, and the view that visitors get.
const group = async (n) => { const b = page.locator('.fold h3 button', { hasText: n }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); await page.waitForTimeout(150) }
const useView = async (n) => { await group('Where one looks from'); const l = page.locator('.line', { has: page.locator(`.head span:text-is("${n}")`) }); if (!(await l.getAttribute('class')).includes(' on')) await l.locator('.head').click(); await page.waitForTimeout(150); await page.click('text=Use my view now'); await page.waitForTimeout(200); const y = page.locator('button:text-is("Use it anyway")'); if (await y.count()) await y.click(); await page.waitForTimeout(500) }
const reset = async () => { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click('.views button:text-is("Reset view")') }
page.setDefaultTimeout(8000)
const t0 = Date.now()
let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const ok = (what, good, x = '') => { if (!good) bad++; say(good ? 'ok  ' : 'FAIL', what, x) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && say(m.type(), m.text().slice(0, 250)))
page.on('response', (r) => r.status() >= 400 && say(r.status(), r.url()))
const shot = async (n) => { await page.screenshot({ path: `${out}/real-${small ? 'phone' : 'wide'}-${n}.png` }); say('picture', n) }
try {
  await page.goto(`${url}?id=${id}`)
  await page.waitForSelector('.panel', { timeout: 40000 })
  await page.waitForFunction(() => !document.querySelector('.loading') && !document.querySelector('.ui.early'), null, { timeout: 45000 })
  await page.waitForTimeout(2500); await shot('1-visitor'); say(page.url())
  const fog = page.locator('.slide', { hasText: 'Soft fog' }).locator('input'), warm = page.locator('.slide', { hasText: 'Warmth' }).locator('input')
  await group('Mood'); await fog.fill('0.8'); await warm.fill('0.6'); await page.waitForTimeout(700); await shot('2-look')
  await page.click('.savebar button:has-text("Back to")'); ok('undo', !(await page.$('.savebar')))
  await menu('Move freely'); await page.waitForTimeout(400)
  const m = await page.evaluate(() => { const r = document.querySelector('.glass').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * (innerWidth < 800 ? 0.3 : 0.5) } })
  if (!small) { await page.mouse.move(m.x, m.y); await page.mouse.down(); await page.mouse.move(m.x + 160, m.y + 30, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(500) }
  await useView(small ? 'Closer view, phone' : 'Closer view, computer'); await shot('3-arrival'); ok('arrival', await page.isVisible('.savebar'), await page.textContent('.said').catch(() => ''))
  await page.click('.savebar .go'); await page.waitForSelector('text=It goes online').then(() => ok('saved', true), async () => ok('saved', false, await page.textContent('.savebar')))
  await page.locator('.line.on .usual button', { hasText: 'Back to default' }).click(); await page.click('.savebar .go'); await page.waitForTimeout(500)
  await menu('Raw splat'); await page.waitForTimeout(900); await shot('4-raw'); await menu('As on the site')
  if (!small) {
    const drag = async (dx) => { await menu('Move freely'); await page.mouse.move(m.x, m.y); await page.mouse.down(); await page.mouse.move(m.x + dx, m.y, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(500) }
    await page.click('.tools .shape'); await page.waitForTimeout(1500)
    ok('phone shape is upright', await page.evaluate(() => studio.site.cam.aspect < 0.8)); await shot('4b-shape')
    await page.click('.tools .shape'); await page.waitForTimeout(800)
    await page.locator('.line .head', { hasText: 'Camera path' }).click()
    await drag(-120); await page.click('text=Add my view now'); await drag(-220); await page.click('text=Add my view now')
    ok('two views make a path', (await page.$$('.keys li')).length === 2 && true)
    await page.waitForTimeout(500); await shot('4c-path')
    await page.click('.savebar button:has-text("Back to")')
  }
  await page.click('.tabs button:has-text("Photos")'); await page.click('text=Photo of this view'); await page.waitForTimeout(1900); await shot('5-photo')
  small ? await page.touchscreen.tap(m.x, m.y) : await page.mouse.click(m.x, m.y); await page.waitForTimeout(500)
  ok('a press marks a spot', await page.isVisible('.marked')); await shot('6-marked')
  if (await page.$('.marked')) await page.click('.marked button')
  await page.click('.photobar .leave'); await page.waitForTimeout(500)
  await page.click('.panel .back'); await page.waitForSelector('.top-bar'); await page.waitForTimeout(1800); await shot('7-map'); say(page.url())
} catch (e) { bad++; say('STOPPED', e.message.split('\n')[0]); await shot('stopped') }
await browser.close(); say(bad ? bad + ' WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
