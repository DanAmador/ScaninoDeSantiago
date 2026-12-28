// The part of the review that needs the real splats: one short run on the graphics card, with tests/serve.py running.
//   bash ../polish/gpu.sh node tests/review-card.mjs <http://localhost:5251/camino/> <folder for pictures>
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
// What the picture shows, and who moves it: behind one button now.
const menu = async (n) => { if (!(await page.$('.tools .menu > div'))) await page.click('.tools .menu > button'); await page.click(`.tools .menu button[aria-label="${n}"]`); await page.click('.tools .menu > button') }
// The groups of settings, and the view that visitors get.
const group = async (n) => { const b = page.locator('.fold h3 button', { hasText: n }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); await page.waitForTimeout(150) }
const useView = async (n) => { await group('Where one looks from'); const l = page.locator('.line', { has: page.locator(`.head span:text-is("${n}")`) }); if (!(await l.getAttribute('class')).includes(' on')) await l.locator('.head').click(); await page.waitForTimeout(150); await page.click('text=Use my view now'); await page.waitForTimeout(200); const y = page.locator('button:text-is("Use it anyway")'); if (await y.count()) await y.click(); await page.waitForTimeout(500) }
const reset = async () => { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click('.views button:text-is("Reset view")') }
page.setDefaultTimeout(9000)
let bad = 0
const t0 = Date.now()
const ok = (what, good, x = '') => { if (!good) bad++; console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', good ? 'ok  ' : 'FAIL', what, typeof x === 'string' ? x : JSON.stringify(x)) }
page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.stack) })
const here = () => page.waitForFunction(() => !document.querySelector('.loading, .strip [aria-busy]') && !!document.querySelector('.panel') && !document.querySelector('.ui.early'), null, { timeout: 45000 }).then(() => page.waitForTimeout(900))
const tab = (n) => page.click(`.tabs button:has-text("${n}")`)
// Where a visitor arrives on a screen of this shape.
const pose = () => page.evaluate(() => { const { rig } = studio.site.stage; const p = studio.site.world.byId.get('drone-0062'); const v = rig.view(p) ?? {}; const f = v.focus ?? [0, 0, 0]; return { az: +(v.azimuth ?? 0).toFixed(3), dist: +rig.arrival(p).toFixed(2), x: +f[0].toFixed(2), z: +f[2].toFixed(2) } })
const drag = async (dx, button = 'left') => { await page.mouse.move(540, 450); await page.mouse.down({ button }); await page.mouse.move(540 + dx, 450, { steps: 6 }); await page.mouse.up({ button }); await page.waitForTimeout(900) }
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
const shape = async () => { await page.click('.tools .shape'); await page.waitForTimeout(900); await reset(); await page.waitForTimeout(3300) }
try {
  await page.goto(`${url}?id=drone-0062`); await page.waitForSelector('.panel', { timeout: 40000 }); await here(); await page.click('#tab-look'); await page.waitForTimeout(1200)
  // A view for phones only
  const before = await pose()
  await shape(); await drag(150); await useView('Closer view, phone'); await page.waitForTimeout(3300)
  const phone = await pose()
  ok('says that it is kept', await page.isVisible('text=/Kept\./'))
  await shape()
  const wide = await pose()
  ok('computers arrive as before', turn(wide.az, before.az) < 0.02 && Math.abs(wide.dist - before.dist) < 0.5, [before, phone, wide])
  await page.click('.savebar button:has-text("Back to")')
  // A view for computers, from Move freely: phones follow, in the same direction and at the same spot
  await menu('Move freely'); await drag(-220); await useView('Closer view, computer'); await page.waitForTimeout(3300)
  ok('says so after Move freely', await page.isVisible('text=/Kept\./'))
  const a = await pose(); await page.screenshot({ path: out + '/review-1-wide.jpg', type: 'jpeg', quality: 84 })
  await shape(); const b = await pose(); await page.screenshot({ path: out + '/review-2-same-on-phones.jpg', type: 'jpeg', quality: 84 })
  ok('phones look the same way at the same spot, from further away', turn(a.az, b.az) < 0.02 && Math.hypot(a.x - b.x, a.z - b.z) < 0.1 && b.dist > a.dist, [a, b])
  await page.click('.savebar button:has-text("Back to")'); await page.click('.tools .shape')
  // A comment about the one online
  await page.click('.strip button:has-text("On the site now")'); await page.waitForTimeout(300); await here()
  await tab('Comments'); await page.fill('textarea', 'Online looks thin'); await page.click('form .go'); await page.waitForSelector('.said-list li:has-text("Online looks thin")')
  await page.click('.strip button:has-text("Long training")'); await page.waitForTimeout(300); await here()
  await page.locator('.said-list li:has-text("Online looks thin") .see').last().click(); await page.waitForTimeout(700); await here()
  await page.waitForFunction(() => studio.versions.inside().main === 'on-the-site', null, { timeout: 15000 })
  ok('a comment about the one online shows that one', /way=on-the-site/.test(page.url()) && (await page.evaluate(() => studio.now().way === undefined && !!studio.site.stage.splats.live.get('drone-0062')?.mesh?.paged)), page.url())
  const mesh = await page.evaluate(() => (window.kept = studio.site.stage.splats.live.get('drone-0062').mesh).uuid)
  await page.locator('.said-list li:has-text("Online looks thin") .see').last().click(); await page.waitForTimeout(700)
  ok('pressed again it does not load anew', mesh === (await page.evaluate(() => studio.site.stage.splats.live.get('drone-0062')?.mesh?.uuid)))
  // Back to the map
  await page.click('.panel .back'); await page.waitForTimeout(4500); await page.screenshot({ path: out + '/review-3-map.jpg', type: 'jpeg', quality: 84 })
  ok('no title over the dots', !(await page.isVisible('.ui h1')) && !(await page.isVisible('text=Start walking')))
} catch (e) { bad++; console.log('STOPPED', e.message.split('\n')[0]); await page.screenshot({ path: out + '/review-stopped.jpg', type: 'jpeg' }) }
await browser.close(); console.log(bad ? bad + ' WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
