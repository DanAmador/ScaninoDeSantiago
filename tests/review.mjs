// What went wrong in the review, done again by hand. With the stand-ins and software drawing (see run-c.sh):
// On a busy computer that is too slow: then CARD=1 and through ../polish/gpu.sh.
//   node tests/review.mjs <http://127.0.0.1:5253/camino/> <folder for pictures>
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.CARD ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const ok = (what, good, x = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', what, typeof x === 'string' ? x : JSON.stringify(x)) }
const slow = () => {
  const real = requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (f) => setTimeout(() => real(f), document.body?.dataset.screen === 'place' ? 300 : 0)
}
const start = async (o) => {
  const page = await browser.newPage({ reducedMotion: 'reduce', ...o })
  page.setDefaultTimeout(15000)
  await page.addInitScript(slow)
  page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.stack) })
  return page
}
const API = new URL('..', url).href
const row = async (id) => (await (await fetch(API + 'splats')).json()).find((r) => r.id === id)
const count = async (id, text) => (await row(id)).comments.filter((c) => c.text === text).length
const tag = Date.now().toString(36)
{
  const page = await start({ viewport: { width: 1300, height: 850 } })
  const tab = (n) => page.click(`.tabs button:has-text("${n}")`)
  const menu = async (n) => { if (!(await page.$('.tools .menu > div'))) await page.click('.tools .menu > button'); await page.click(`.tools .menu button[aria-label="${n}"]`); await page.click('.tools .menu > button') }
  await page.goto(`${url}?id=drone-0062`)
  await page.waitForSelector('.panel', { timeout: 60000 }); await page.click('#tab-look')
  await page.waitForSelector('.advice', { timeout: 60000 })
  ok('hint on arrival', (await page.textContent('.advice')).includes('click to mark a spot'))
  await menu('Limits of a visitor')
  ok('hint for As a visitor', (await page.textContent('.advice')).startsWith('This is how visitors move'))
  await menu('Move freely')
  ok('hint for Move freely', (await page.textContent('.advice')).includes('right-drag to move'))
  // Keeping a view and the settings need a real splat: screens.mjs and handles.mjs
  await tab('Photos')
  await page.click('text=Photo of this view')
  await page.click('text=Arrive with this view')
  await page.waitForTimeout(500)
  ok('a photo as the arrival view, from Photos', (await page.isVisible('text=/will arrive like this/')) && (await page.isVisible('.savebar')))
  await page.screenshot({ path: out + '/photo-arrival.png' })
  await page.click('.savebar button:has-text("Back to")')

  await tab('Comments')
  const field = page.locator('textarea')
  const save = page.locator('form .go')
  await field.fill('double ' + tag)
  await save.dblclick()
  await page.waitForTimeout(1500)
  ok('a double click stores one comment', (await count('drone-0062', 'double ' + tag)) === 1)
  // A slow laptop.
  await page.route('**/comment', async (r) => { await new Promise((q) => setTimeout(q, 1200)); await r.continue() })
  await field.fill('first ' + tag)
  await save.click()
  await field.fill('second ' + tag)
  ok('cannot be pressed meanwhile', await save.isDisabled())
  await page.waitForSelector(`.said-list li:has-text("first ${tag}")`)
  await page.waitForTimeout(400)
  ok('words typed meanwhile stay', (await field.inputValue()) === 'second ' + tag, await field.inputValue())
  // Stored, but the answer never comes back.
  await page.unroute('**/comment')
  let cut = true
  await page.route('**/comment', async (r) => { if (!cut) return r.continue(); await r.fetch(); await r.abort() })
  await save.click()
  await page.waitForTimeout(1500)
  ok('answer lost, list still there: known as saved', (await field.inputValue()) === '' && (await count('drone-0062', 'second ' + tag)) === 1)
  await page.route('**/splats', (r) => (cut ? r.abort() : r.continue()))
  await field.fill('third ' + tag)
  await save.click()
  await page.waitForTimeout(1200)
  ok('laptop gone: says that it is kept here', await page.isVisible('.said:has-text("Kept on this device")'))
  cut = false
  await page.waitForTimeout(7000)
  ok('back again: sent by itself, and still one', (await count('drone-0062', 'third ' + tag)) === 1 && (await field.inputValue()) === '')
  await page.unroute('**/comment')
  await page.route('**/comment', (r) => r.fulfill({ status: 400, body: 'This splat has too many comments. Mark some as solved.' }))
  await field.fill('x')
  await save.click()
  ok('the reason is shown', await page.waitForSelector('.said:has-text("too many comments")', { timeout: 4000 }).then(() => true, () => false), await page.textContent('.said'))
  await page.unroute('**/comment')
  await field.fill('not sent yet')
  await page.reload()
  await page.waitForSelector('.panel', { timeout: 60000 }); await page.click('#tab-look')
  await tab('Comments')
  ok('words survive loading again', (await field.inputValue()) === 'not sent yet')
  await field.fill('')

  // Decisions
  const keep = page.locator('.verdict .keep')
  const press = async (l) => { await l.click(); await page.waitForTimeout(800) }
  await press(page.locator('.verdict .redo'))
  await keep.dblclick()
  await page.waitForTimeout(1000)
  ok('a double click on Keep keeps', (await row('drone-0062')).verdict === 'keep')
  await press(keep)
  ok('so does pressing it again', (await row('drone-0062')).verdict === 'keep')
  await press(page.locator('.verdict .out'))
  ok('left out, still online: says so', (await page.textContent('.why')).includes('Online until the site is published again'), await page.textContent('.why'))
  await page.screenshot({ path: out + '/left-out.png' })
  // Back to the decision before, then to none.
  await press(page.locator('text=Undo'))
  await press(page.locator('text=Undo'))
  ok('taken back', (await row('drone-0062')).verdict === '')
  await press(page.locator('.verdict .redo'))
  await page.click('.strip button:has-text("On the site now")')
  await page.waitForTimeout(300)
  ok('nothing to decide about the one online', (await keep.isDisabled()) && (await page.isVisible('text=Choose another version')))
  await page.screenshot({ path: out + '/online.png' })

  await page.click('.panel .back')
  await page.waitForTimeout(500)
  await page.click('.top-bar button:has-text("All splats")')
  await page.click('.groups button:has-text("Open comments")')
  await page.waitForTimeout(700)
  ok('all open comments', (await page.$$('.cards li')).length > 3 && (await page.isVisible('text=/\\d+ comments are not solved yet/')))
  await page.screenshot({ path: out + '/open-comments.png' })
  await page.close()
}
{
  const page = await start({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })
  await page.goto(`${url}?id=drone-0062`)
  await page.waitForSelector('.panel', { timeout: 60000 }); await page.click('#tab-look')
  await page.waitForTimeout(800)
  await page.screenshot({ path: out + '/phone-1-open.png' })
  const box = (s) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) } }, s)
  await page.evaluate(() => (window.stand ?? window.studio).tell({ mark: { spot: [0, 0, 0] } }))
  await page.waitForTimeout(900)
  await page.screenshot({ path: out + '/phone-2-marked.png' })
  ok('phone: after marking a spot, field and button can be seen', (await box('form .go')).bottom <= 664 && (await box('textarea')).top > 365, [await box('form .go'), await box('textarea')])
  await page.evaluate(() => document.querySelector('.panel').scrollTo(0, 0))
  await page.click('.tabs button:has-text("Facts")')
  await page.waitForTimeout(700)
  ok('phone: a pressed tab comes up', (await box('.tabs')).top < 370, await box('.tabs'))
  const little = await page.evaluate(() => {
    document.querySelector('.panel').scrollTo(0, 0)
    return [...document.querySelectorAll('.panel .top button')].filter((b) => !b.closest('.strip')).map((b) => [b.className, b.getBoundingClientRect()]).filter(([, r]) => r.height > 0).filter(([, r]) => r.height < 43.5 || r.width < 43.5 || r.right > 390 || r.left < 0).map(([c, r]) => [c, r.width, r.height])
  })
  ok('phone: buttons are large enough', !little.length, little)
}
await browser.close()
console.log(bad ? bad + ' WRONG' : 'all fine')
process.exit(bad ? 1 : 0)
