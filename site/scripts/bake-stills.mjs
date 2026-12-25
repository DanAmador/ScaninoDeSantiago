// Takes one small picture of every scan, as seen on arriving in it, for the page with all days.
// Usage: node scripts/bake-stills.mjs [--only id ...] [--all] [--seconds 50] [--url http://localhost:5173/]
// Makes only what is missing or older than its scan, so it can be stopped and started again at any time,
// and run after new scans were added. Needs Chrome. Starts its own dev server unless given --url.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(site, 'public/data/stills')
const args = process.argv.slice(2)
const after = (k) => { const i = args.indexOf(k); return i < 0 ? [] : args.slice(i + 1, args.findIndex((a, j) => j > i && a.startsWith('--')) >>> 0) }
const only = after('--only')
const until = Date.now() + 1000 * (Number(after('--seconds')[0]) || 1e6)
const [W, H] = [400, 300]
const TOTAL = 2.4e6 // for the whole set, shared evenly among all places
const env = path.join(site, '.env.local')
const extra = fs.existsSync(env) ? /^SPLAT_DIRS=(.*)$/m.exec(fs.readFileSync(env, 'utf8'))?.[1] ?? '' : ''
const folders = [path.join(site, '../public/splats'), ...extra.trim().split(';').filter(Boolean)]

const journey = JSON.parse(fs.readFileSync(path.join(site, 'public/data/journey.json'), 'utf8'))
const shown = journey.places.filter((p) => p.display !== 'none')
const scans = shown.filter((p) => p.assets.some((a) => a.type === 'splat'))
const LIMIT = Math.min(32000, TOTAL / shown.length)
const file = (id) => path.join(out, id + '.webp')
const age = (f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0)
const source = (p) => Math.max(...folders.flatMap((d) => [p.id + '.rad', path.basename(p.assets.find((a) => a.type === 'splat').url)].map((n) => age(path.join(d, n)))))
const todo = scans.filter((p) => (only.length ? only.includes(p.id) : args.includes('--all') || age(file(p.id)) <= source(p)))
console.log(`${todo.length} of ${scans.length} to make`)
if (!todo.length) process.exit()
fs.mkdirSync(out, { recursive: true })

let url = after('--url')[0]
let server
if (!url) {
  const { createServer } = await import('vite')
  server = await createServer({ root: site, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
}
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] })
// With reduced motion every move is a cut, so nothing has to be waited for but the scan itself.
const page = await browser.newPage({ viewport: { width: W * 2.4, height: H * 2.4 }, reducedMotion: 'reduce' })
await page.goto(url)
await page.addStyleTag({ content: '#still, .ui, .labels { display: none !important }' })
await page.waitForFunction(() => window.camino?.terrain.group.parent, null, { timeout: 60000 })

for (const { id } of todo) {
  if (Date.now() > until) break
  try {
    await page.evaluate((id) => camino.rig.visit(camino.world.byId.get(id)), id)
    // The town around a drone scan arrives last.
    if (id.startsWith('drone')) await page.waitForTimeout(9000)
    // Standing complete, and no new blocks arriving for a while.
    await page.waitForFunction((id) => {
      const l = camino.splats.live.get(id)
      if (!l?.ready) return
      l.form = 1
      const now = performance.now()
      const n = performance.getEntriesByType('resource').length
      const w = (window.still ??= {})
      if (w.id !== id || w.n !== n) Object.assign(w, { id, n, t: now })
      return camino.rig.near > 0.98 && now - w.t > 1300
    }, id, { timeout: 25000, polling: 100 })
    const png = (await page.screenshot({ type: 'png' })).toString('base64')
    const webp = await page.evaluate(async ({ png, W, H, LIMIT }) => {
      performance.clearResourceTimings()
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob(), { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' })
      const c = new OffscreenCanvas(W, H)
      c.getContext('2d').drawImage(img, 0, 0)
      for (let q = 0.8; ; q -= 0.06) {
        const b = await c.convertToBlob({ type: 'image/webp', quality: q })
        if (b.size > LIMIT && q > 0.4) continue
        return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer())))
      }
    }, { png, W, H, LIMIT })
    fs.writeFileSync(file(id), Buffer.from(webp, 'base64'))
    console.log(id, fs.statSync(file(id)).size)
  } catch (e) {
    console.warn(id, 'skipped:', e.message.split('\n')[0])
  }
}
await browser.close()
await server?.close()
const left = scans.filter((p) => !fs.existsSync(file(p.id))).length
const size = fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0)
console.log(`${left} still missing, all together ${(size / 1e6).toFixed(2)} MB`)
process.exit()
