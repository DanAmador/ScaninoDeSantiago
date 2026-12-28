// The built site at Lanhelas (drone-0062), first as it is, then with settings put into journey.json on the way to the browser:
//   bash ../../polish/gpu.sh node tests/real.mjs <http://localhost:port/> <folder for pictures> <none|look|path|room> [phone]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, phone] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const ring = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, eye: [Math.sin(1 + t * 3) * 70, 38, Math.cos(1 + t * 3) * 70], look: [-9, 6, -17] }))
const change = {
  none: {}, room: { scene: { setting: 'indoor' } }, look: { scene: { look: { exposure: 0.5, warmth: 0.3, contrast: 1.2, haze: 0.8 }, clean: { reach: 70, haze: 1 } }, view: { azimuth: 1, pitch: 0.35, distance: 75, focus: [-9, 6, -17], fixed: true } },
  path: { scene: { move: 'path', path: { seconds: 6, keys: ring } } },
}[part]
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1200, height: 720 } })
let bad = 0
page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.message) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 300)))
await page.route('**/data/journey.json', async (r) => { const j = JSON.parse(fs.readFileSync(new URL('../site/public/data/journey.json', import.meta.url))); Object.assign(j.places.find((p) => p.id === 'drone-0062'), change); await r.fulfill({ json: j }) })
const shot = (n) => page.screenshot({ path: `${out}/${part}${phone ? '-phone' : ''}-${n}.png` })
await page.goto(url + '#drone-0062'); await page.waitForSelector('.ui:not(.early)', { timeout: 45000 })
await page.waitForFunction(() => document.querySelector('section.place h2') && !/Gathering/.test(document.body.innerText), null, { timeout: 25000 }).catch(() => console.log('NOT IN A SCAN'))
await page.waitForTimeout(5000); await shot('there')
if (part === 'path') { await page.keyboard.press(' '); for (const n of [1, 2]) { await page.waitForTimeout(2500); await shot('play' + n) } }
await b.close(); console.log(part, bad ? bad + ' page errors' : 'no page errors'); process.exit(bad ? 1 : 0)
