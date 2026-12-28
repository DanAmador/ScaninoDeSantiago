// Clicks through the review screens in Chrome with software drawing (no graphics card) and takes pictures.
//   node tests/screens.mjs <http://localhost:port/camino/> <folder for pictures> [phone] [only=name]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, ...more] = process.argv.slice(2)
const small = more.includes('phone')
const only = more.find((m) => m.startsWith('only='))?.slice(5)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.CARD ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ ...(small ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }), reducedMotion: 'reduce' })
let bad = 0
// Drawing the land without a graphics card takes all the time there is. Off the map it is drawn once in a while.
await page.addInitScript(() => {
  const real = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (f) => (document.body?.dataset.screen && document.body.dataset.screen !== 'map' && !window.quick ? setTimeout(() => real(f), 1500) : real(f))
})
const t0 = Date.now()
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const ok = (what, good, more = '') => { if (!good) bad++; say(good ? 'ok  ' : 'FAIL', what, more) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => m.type() === 'error' && say('console', m.text().slice(0, 300)))
page.on('response', (r) => r.status() >= 400 && say(r.status(), r.url()))
const shot = (n) => page.screenshot({ path: `${out}/${small ? 'phone' : 'wide'}-${n}.png`, timeout: 60000 })
const tab = (n) => page.click(`.tabs button:has-text("${n}")`)
/** Nothing sticks out sideways, and nothing to press is smaller than 44 px. */
const sizes = async (where) => {
  const r = await page.evaluate(() => {
    const wide = document.documentElement.scrollWidth > innerWidth
    const panel = document.querySelector('.panel, .board')
    const little = [...document.querySelectorAll('.studio button, .studio summary')].filter((b) => b.checkVisibility({ visibilityProperty: true }) && !b.closest('.dots, .pins, .choice, .strip, .steps, .versions, .hands')).map((b) => [b.textContent.slice(0, 20), b.getBoundingClientRect()]).filter(([, q]) => q.height < 43.5 || q.width < 43.5).map(([t, q]) => `${t} ${q.width | 0}x${q.height | 0}`)
    return { wide, over: panel ? panel.scrollWidth - panel.clientWidth : 0, little }
  })
  ok(`sizes: ${where}`, !r.wide && r.over <= 0 && !r.little.length, JSON.stringify(r))
}
const group = async (n) => { const b = page.locator('.fold h3 button', { hasText: n }); if ((await b.getAttribute('aria-expanded')) !== 'true') { await b.click(); await page.waitForTimeout(150) } }
await page.goto(url)
await page.waitForSelector('.top-bar', { timeout: 60000 })
await page.waitForSelector('.ui:not(.early)', { timeout: 90000 }).catch(() => say('the land was not ready'))
await page.waitForTimeout(1500)
await shot('1-map')
await sizes('map')
const dots = await page.$$eval('.dots button:not([hidden])', (l) => l.length)
ok('dots on the map', dots > 50, dots)
if (!small) {
  await page.hover('.dots .keep:not([hidden])', { force: true }); await page.waitForTimeout(300); await shot('2-dot')
  await page.click('.states button:has-text("Phone scans")')
  ok('phone scans hidden', await page.$$eval('.dots .phone', (l) => l.every((b) => getComputedStyle(b).visibility === 'hidden')))
  await page.click('.states button:has-text("Phone scans")')
}
await page.click('.top-bar button:has-text("All splats")')
await page.waitForTimeout(900); await shot('3-board'); await sizes('board')
await page.click('.groups button:has-text("Accepted")'); await page.waitForTimeout(700); await shot('4-kept')
await page.click('.groups button:has-text("Not trained")'); await page.waitForTimeout(700); await shot('5-later')
await page.click('.groups button:has-text("Accepted")')
await page.click('.cards button:has-text("Carme")')
await page.waitForSelector('.panel'); await page.waitForTimeout(1500); await shot('6-look'); await sizes('look')
ok('focus on the name', await page.evaluate(() => document.activeElement?.tagName === 'H2'))
// A slider, reset, undo, save
await group('Mood')
const bright = page.locator('.slide', { hasText: 'Brightness' }).locator('input')
await bright.focus(); for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight')
ok('says that it is not saved', await page.isVisible('.savebar:has-text("Changed, not saved")'))
ok('the walk did not hear the keys', await page.isVisible('.panel'))
await bright.scrollIntoViewIfNeeded(); await shot('7-changed'); await sizes('changed')
await page.click('.slide:has-text("Brightness") > .undo'); ok('reset takes the message away', !(await page.$('.savebar')))
await page.locator('.slide', { hasText: 'Soft fog' }).locator('input').fill('0.4')
await page.click('.savebar button:has-text("Back to")'); ok('undo', !(await page.$('.savebar')))
await page.locator('.slide', { hasText: 'Soft fog' }).locator('input').fill('0.4')
await page.click('.savebar .go'); await page.waitForSelector('text=It goes online', { timeout: 8000 }).then(() => ok('saved', true), () => ok('saved', false))
await shot('8-saved')
const line = async (n) => { const l = page.locator('.line', { hasText: n }); if (!(await l.getAttribute('class')).includes(' on')) await l.locator('.head').click(); await page.waitForTimeout(150) }
await group('Where one looks from'); await line('Camera path')
for (let i = 0; i < 3; i++) await page.click('text=Add my view now')
await sizes('path'); await line('How far one can turn')
await page.locator('.slide', { hasText: 'Turn at most' }).locator('input').fill('60')
await page.waitForTimeout(200); await shot('9-turn'); await sizes('turn'); await line(small ? 'Closer view, phone' : 'Closer view, computer')
await page.click('text=Use my view now'); await page.waitForTimeout(200)
ok('arrival answers', /Kept\./.test(await page.textContent('.panel')))
await page.click('.savebar button:has-text("Back to")')
await tab('Photos'); await page.waitForTimeout(500); await shot('10-photos'); await sizes('photos')
await page.click('text=Photo of this view'); await page.waitForTimeout(500); await tab('Facts'); await page.waitForTimeout(3500); await shot('11-photo-facts'); await sizes('facts')
await page.click('.photobar .leave'); await page.waitForTimeout(300)
await tab('Comments'); await page.waitForTimeout(400); await shot('12-comments'); await sizes('comments')
await page.fill('textarea', 'A test, with spaces'); ok('spaces in a comment', (await page.inputValue('textarea')) === 'A test, with spaces')
await tab('Facts'); await tab('Comments'); ok('the words are kept', (await page.inputValue('textarea')) === 'A test, with spaces')
await page.click('text=Save comment'); await page.waitForFunction(() => document.querySelector('.said-list')?.textContent.includes('A test, with'), null, { timeout: 15000 }).then(() => ok('comment stored', true), () => ok('comment stored', false))
await shot('13-commented')
const mine = page.locator('.said-list li', { hasText: 'A test, with' })
await mine.locator('.x').click(); await mine.locator('.sure').click()
await page.waitForFunction(() => !document.querySelector('.said-list')?.textContent.includes('A test, with'), null, { timeout: 15000 }).then(() => ok('comment deleted', true), () => ok('comment deleted', false))
await page.click('.verdict .redo'); await page.waitForTimeout(2500); ok('verdict redo', await page.isVisible('.verdict .redo[aria-pressed=true]')); await shot('14-redo')
await page.click('.verdict .keep'); await page.waitForTimeout(1500)
await page.evaluate(() => document.querySelector('.panel').scrollTo(0, 0))
if (!small) { await page.click('text=Phone shape'); await page.waitForTimeout(900); await shot('15-shape'); await page.click('text=Phone shape') }
await page.click('.tools .hide'); await page.waitForTimeout(700); await shot('16-bare'); await page.keyboard.press('Escape'); await page.waitForTimeout(200)
ok('escape brings the panel back', !!(await page.$('.panel')))
await page.click('.panel .back'); await page.waitForSelector('.top-bar'); ok('back on the map', true)
await browser.close()
say(bad ? `${bad} WRONG` : 'all fine'); process.exit(bad ? 1 : 0)
