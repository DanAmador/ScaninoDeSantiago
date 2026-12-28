// Looks at the built site in Chrome on the graphics card, one part per run (90 s each):
//   bash ../../polish/gpu.sh node tests/look.mjs <http://localhost:port/> <folder for pictures> <walk|link> [phone]
// "soft" as last word: software drawing instead, for checks without the card.
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, ...more] = process.argv.slice(2)
const small = more.includes('phone')
const soft = more.includes('soft')
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: soft ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(small ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 1440, height: 820 } })
const t0 = Date.now()
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
let bad = 0
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && say(m.type(), m.text().slice(0, 300)))
page.on('response', (r) => r.status() >= 400 && say(r.status(), r.url()))
const shot = async (n) => { await page.screenshot({ path: `${out}/${part}${small ? '-phone' : ''}-${n}.png` }); say('picture', n, page.url(), '|', await page.title()) }
const ready = () => page.waitForSelector('.ui:not(.early)', { timeout: 60000 })
const formed = () => page.waitForFunction(() => document.querySelector('section.place h2') && !/Gathering/.test(document.body.innerText), null, { timeout: 25000 }).catch(() => say('NOT IN A SCAN'))
if (part === 'walk') {
  await page.goto(url); await page.waitForSelector('.ui'); await shot('0-first'); await ready(); say('ready'); await page.waitForTimeout(700); await shot('1-start')
  await page.click('.primary'); await page.waitForTimeout(5000); await shot('2-off')
  for (let i = 0; i < 12; i++) { if (small) await page.keyboard.press('ArrowRight'); else await page.mouse.wheel(0, 40); await page.waitForTimeout(150); if (await page.$('section.place h2')) break }
  if (small) await page.keyboard.press('ArrowRight'); else await page.mouse.wheel(0, 100)
  await formed(); await page.waitForTimeout(3500); await shot('3-porto')
  await page.click('.bar button:has-text("Days")'); await page.waitForTimeout(1500); await shot('4-days')
  await page.click('.days .close'); await page.waitForTimeout(800); say('after closing', page.url())
} else {
  await page.goto(url + '#luma-fiddler'); await page.waitForTimeout(500); await shot('0-first'); await ready(); say('ready'); await page.waitForTimeout(600); await shot('1-before')
  await page.waitForTimeout(1500); await shot('2-going'); await formed(); await page.waitForTimeout(3500); await shot('3-there')
}
await browser.close(); say(bad ? bad + ' page errors' : 'no page errors'); process.exit(bad ? 1 : 0)
