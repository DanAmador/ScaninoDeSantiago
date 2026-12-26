// Pictures of phone scans with other values of places[].stand.wide, without changing any file:
//   node scripts/try-wide.mjs <folder for pictures> <tag> luma-vakner='{"r":18,"close":24}' luma-carts=- ...
// "-": as journey.json has it. "off": without wide. {"reach":9}: as if chosen in the studio. A number is short for {"r":number}.
// Lists count from the south, turning east. Each line printed ends with where left, behind and right of the picture lie in a list of 8.
// What: SHOTS=in,mid,out,near,far,phone (default mid,near). mid: the middle of the stay, in and out: its beginning and end, near: Look
// closer, turn: the same from the other side, left and right: turned as far as it goes, or 120 degrees, far: from the way there, high: from 600 m,
// phone: mid on an upright screen. A picture is taken once the scan has come, after WAIT ms (default 25000) at the latest. Built site: SITE (default
// ../../bubble-data/site). Light files: RADS, folders with ; between (default bubble-data/new/splats, then web/splats).
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const work = path.join(here, '../../..')
const site = path.resolve(process.env.SITE ?? path.join(work, 'bubble-data/site'))
const data = path.join(here, '../public/data')
const rads = (process.env.RADS ?? [path.join(work, 'bubble-data/new/splats'), path.join(work, 'web/splats')].join(';')).split(';')
const [out, tag, ...jobs] = process.argv.slice(2)
if (!jobs.length) { console.error('usage: node scripts/try-wide.mjs <folder> <tag> <id>=<json|number|off|-> ...'); process.exit(1) }
const shots = (process.env.SHOTS ?? 'mid,near').split(',')
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webp: 'image/webp', jpg: 'image/jpeg', woff2: 'font/woff2', woff: 'font/woff' }
let change = (j) => j
const server = http.createServer((q, s) => {
  const name = decodeURIComponent(q.url.split(/[?#]/)[0]).replace(/^\/+/, '') || 'index.html'
  if (name.includes('..')) return s.writeHead(403).end()
  const file = (name.startsWith('splats/') ? rads.map((d) => path.join(d, path.basename(name))) : name.startsWith('data/') ? [path.join(data, name.slice(5))] : [path.join(site, name)]).find((f) => fs.existsSync(f) && fs.statSync(f).isFile())
  if (!file) return s.writeHead(404).end()
  const type = { 'Content-Type': TYPES[file.split('.').pop()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }
  if (name === 'data/journey.json') return s.writeHead(200, type).end(JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8')))))
  const size = fs.statSync(file).size
  const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '')
  if (!m) return s.writeHead(200, { ...type, 'Content-Length': size }), fs.createReadStream(file).pipe(s)
  const [a, b] = [+m[1], Math.min(m[2] ? +m[2] : size, size - 1)]
  if (a >= size) return s.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
  s.writeHead(206, { ...type, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 })
  fs.createReadStream(file, { start: a, end: b }).pipe(s)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const at = `http://127.0.0.1:${server.address().port}/`
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
const used = {}
for (const job of jobs) {
  const [, id, said] = /^([\w-]+)=(.*)$/s.exec(job) ?? [0, job, '-']
  // The same scan several times: vakner-a-mid, vakner-a2-mid ...
  const nth = (used[id] = (used[id] ?? 0) + 1)
  let faces = 0
  change = (j) => {
    const p = j.places.find((q) => q.id === id)
    if (!p) throw new Error('no place ' + id)
    if (said === 'off') delete p.stand.wide
    else if (said !== '-') {
      const { reach, ...wide } = /^[\d.]+$/.test(said) ? { r: +said } : JSON.parse(said)
      if (Object.keys(wide).length) p.stand.wide = { ...p.stand.wide, ...wide }
      if (reach) p.scene = { ...p.scene, clean: { ...p.scene?.clean, reach } }
    }
    faces = p.stand.azimuth ?? 0
    return j
  }
  for (const tall of [false, true]) {
    const mine = shots.filter((s) => s.startsWith('phone') === tall)
    if (!mine.length) continue
    const page = await (await browser.newContext(tall ? PHONE : { viewport: { width: 1200, height: 700 } })).newPage()
    page.on('pageerror', (e) => console.log('ERR', e.message))
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/Clock|X4000|X3203/.test(m.text()) && console.log(m.type(), m.text().slice(0, 600)))
    const t = Date.now()
    const shot = (s) => page.screenshot({ path: path.join(out, `${id.replace('luma-', '')}-${tag}${nth > 1 ? nth : ''}-${s}.png`) })
    await page.goto(at + '#' + id)
    // A second of quiet after everything has come: the camera is there, the scan stands, and no more of its points arrive.
    let last = 0, calm = 0
    for (const end = Date.now() + +(process.env.WAIT ?? 25000); Date.now() < end && calm < 4;) {
      await page.waitForTimeout(400)
      const n = await page.evaluate((id) => { const c = window.camino, l = c?.splats?.live.get(id); return l && l.fx.t.value > 0.99 && !c.rig.flight ? l.mesh?.paged?.numSplats ?? 1 : 0 }, id).catch(() => 0)
      calm = n && n === last ? calm + 1 : 0
      last = n
    }
    if (calm < 4) console.log(id, 'had not come completely')
    const stay = (e) => page.evaluate((e) => { const r = window.camino?.rig, v = r?.now.stop ?? r?.now.by; if (r && v) { r.uGoal = r.u = v.u0 + (v.u1 - v.u0) * e } }, e)
    for (const s of mine) {
      if (s === 'mid' || s === 'phone') await stay(0.5), await page.waitForTimeout(1200), await shot(s)
      if (s === 'in' || s === 'out') await stay(s === 'in' ? 0.04 : 0.96), await page.waitForTimeout(1500), await shot(s)
      if (s === 'far') { await page.evaluate(() => { const r = window.camino?.rig, v = r?.now.by; if (r && v) r.uGoal = r.u = v.u0 - 2300 }); await page.waitForTimeout(2500); await shot(s); await stay(0.5); await page.waitForTimeout(2500) }
      if (s === 'high') { await page.evaluate(() => { const g = window.camino.rig.goal; window.camino.rig.zoom(600 / g.dist) }); await page.waitForTimeout(3500); await shot(s) }
      if (['near', 'turn', 'left', 'right', 'phonenear'].includes(s)) {
        const b = page.getByText('Look closer').first()
        if (await b.isVisible().catch(() => false)) await b.click(), await page.waitForTimeout(4500)
        if (s === 'turn') { await page.mouse.move(800, 300); await page.mouse.down(); await page.mouse.move(300, 300, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(2500) }
        if (s === 'left' || s === 'right') { await page.evaluate(([id, side]) => { const { rig, splats } = window.camino, [mid, half] = rig.bounds(splats.live.get(id).place).yaw ?? [rig.view(splats.live.get(id).place)?.azimuth ?? rig.goal.az, 2.1]; rig.orbit(rig.goal.az - (mid + side * half * 0.98), 0) }, [id, s === 'left' ? -1 : 1]); await page.waitForTimeout(2500) }
        await shot(s)
      }
    }
    if (process.env.FACTS) console.log(await page.evaluate((id) => { const c = window.camino, l = c.splats.live.get(id), v = (x) => (x?.value?.toArray?.() ?? []).map((q) => +q.toFixed(2)).join(' '); return `wide ${v(l.fx.wide)} | eye ${v(l.fx.eye)} | origin ${v({ value: l.foot.origin })} | up ${v({ value: l.foot.up })} | R ${l.foot.unitRadius.toFixed(2)} scale ${l.foot.scale.toFixed(2)} | points drawn ${c.splats.spark.activeSplats}` }, id))
    console.log(id, said, tall ? 'phone' : '', await page.title(), Math.round((Date.now() - t) / 100) / 10, 's', 'camera, right, behind, left:', [0, 2, 4, 6].map((q) => ((((faces / Math.PI) * 4 + q) % 8 + 8) % 8).toFixed(1)).join(' '))
    await page.context().close()
  }
}
await browser.close()
server.close()
