// Where the walk starts: links, a phone that ran out of memory, a wrong link. Software drawing, no graphics card.
//   node tests/address.mjs <http://localhost:port/>
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const url = process.argv[2]
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const cases = [
  ['a wrong link shows the whole route', '#nothing', undefined, (r) => r.hash === '' && r.mode === 'overview'],
  ['a link to a day', '#stage-03', undefined, (r) => r.hash === '#stage-03' && r.mode === 'path'],
  // These two days begin where the day before ends at a scan.
  ['a link to day 8', '#stage-08', undefined, (r) => r.hash === '#stage-08' && r.day === 'Day 8 of 19'],
  ['a link to day 10', '#stage-10', undefined, (r) => r.hash === '#stage-10' && r.day === 'Day 10 of 19'],
  ['a link back to Santiago', '#back-in-santiago', undefined, (r) => r.hash === '#luma-gallego-boats' && r.day === 'Tue 27 Aug'],
  ['a link to the 18th', '#luma-cathedral-santiago-side', undefined, (r) => r.hash === '#luma-cathedral-santiago-side' && r.day === 'Sun 18 Aug'],
  ['a link to day 13, behind it', '#stage-13', undefined, (r) => r.hash === '#stage-13' && r.day === 'Day 13 of 19'],
  ['after a fall between two days', '#back-in-santiago', { at: { id: 'luma-carts', stay: true, e: 0.5 }, away: false, falls: [] }, (r) => r.hash === '#luma-carts'],
  ['after a fall, back to the same scan', '#drone-0001', { at: { id: 'drone-0001', stay: true, e: 0.5 }, away: false, falls: [] }, (r) => r.hash === '#drone-0001' && r.mode === 'path'],
  ['after a fall, without an address', '', { at: { id: 'drone-0001', stay: true, e: 0.5 }, away: false, falls: [] }, (r) => r.hash === '#drone-0001' && r.mode === 'path'],
  ['after a fall, a new link counts more', '#luma-fiddler', { at: { id: 'drone-0001', stay: true, e: 0.5 }, away: false, falls: [] }, (r) => r.hash === '#luma-fiddler' && r.mode === 'path'],
  ['after three falls a still first, then the same scan', '#drone-0001', { at: { id: 'drone-0001', stay: true, e: 0.5 }, away: false, falls: 2 }, (r) => r.asked && r.hash === '#drone-0001' && r.mode === 'path'],
]
const only = process.argv[3]
for (const [what, hash, note, good] of cases) {
  if (only && !what.includes(only)) continue
  const page = await (await browser.newContext({ viewport: { width: 480, height: 320 }, reducedMotion: 'reduce' })).newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (note?.falls === 2) note.falls = [Date.now() - 6e4, Date.now() - 3e4]
  if (note) await page.addInitScript((n) => { if (!sessionStorage.getItem('put')) { sessionStorage.setItem('put', 1); sessionStorage.setItem('camino.at', JSON.stringify(n)) } }, note)
  await page.goto(url + hash)
  const asked = note?.falls?.length === 2 && (await page.waitForSelector('.rest .primary', { timeout: 20000 }).then((b) => b.click()).then(() => true, () => false))
  const up = await page.waitForSelector('.ui:not(.early)', { timeout: 60000 }).then(() => true, () => false)
  await page.waitForTimeout(3500)
  const r = await page.evaluate((asked) => ({ asked, hash: location.hash, mode: ['overview', 'path', 'free', 'place'].find((m) => document.querySelector('.ui')?.classList.contains(m)), still: document.getElementById('still').className, name: document.querySelector('section.place h2')?.textContent, day: document.querySelector('.today .which b')?.textContent, title: document.title }), asked)
  const ok = up && good(r) && r.still === 'gone' && !errors.length
  bad += !ok
  console.log(ok ? 'ok  ' : 'FAIL', what, JSON.stringify(r), up ? '' : 'never ready', ...errors)
  await page.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
