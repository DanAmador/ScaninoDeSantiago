// Is a place shown to visitors as it was saved in the studio? Lays the saved settings into a copy of the public build the way
// build_journey.py does it, opens the place by a link, and compares with the picture that tests/owner.mjs "look" left.
//   bash ../polish/gpu.sh node tests/public.mjs <folder with scenes.json> <folder for pictures> [phone]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const need = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')
const { chromium } = need('playwright-core')
const here = path.dirname(fileURLToPath(import.meta.url))
const [notes, out, ...more] = process.argv.slice(2)
const phone = more.includes('phone')
const id = 'drone-0084'
const dist = path.join(here, '../site/dist')
const work = path.join(here, '../..')
const file = path.join(path.resolve(notes), 'public-journey.json')
execFileSync('python', [path.join(here, '../pipeline/build_journey.py'), '--out', file], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CAMINO_SCENES: path.join(path.resolve(notes), 'scenes.json') }, stdio: 'inherit' })
const journey = fs.readFileSync(file)
const p = JSON.parse(journey).places.find((q) => q.id === id)
console.log('what visitors get:', JSON.stringify({ view: p.view, scene: p.scene, assets: p.assets, studio: p.studio }))
// "npm run captures" would measure the ground; the laptop has done it already with the same code.
const cache = path.join(path.resolve(notes), 'cache/ground')
const found = fs.readdirSync(cache, { recursive: true }).map(String).filter((f) => f.startsWith(id))
console.log('measured:', found.join(' '))
const way = JSON.parse(await (await fetch(`http://127.0.0.1:5251/splats`)).text()).find((r) => r.id === id).way
const ground = await (await fetch(`http://127.0.0.1:5251/ground?id=${id}&way=${way}`)).json()
const patch = Buffer.from(await (await fetch(`http://127.0.0.1:5251/${ground.patch.url}`)).arrayBuffer())
const info = JSON.parse(fs.readFileSync(path.join(dist, 'data/splat-info.json'), 'utf8'))
info[p.assets[0].url] = { ...ground, patch: { n: ground.patch.n, cell: ground.patch.cell }, bytes: 18478086 }
const KIND = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', woff2: 'font/woff2', webp: 'image/webp' }
const server = http.createServer((q, r) => {
  const at = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'index.html'
  const say = (body, type) => { r.writeHead(200, { 'content-type': type }); r.end(body) }
  if (at === 'data/journey.json') return say(journey, KIND.json)
  if (at === 'data/splat-info.json') return say(JSON.stringify(info), KIND.json)
  if (at === `data/patches/${id}.bin`) return say(patch, 'application/octet-stream')
  const f = at.startsWith('splats/') ? ['web', 'prep', ''].map((d) => path.join(work, d, at)).find((x) => fs.existsSync(x)) : path.join(dist, at)
  if (!f || !fs.existsSync(f)) { r.writeHead(404); return r.end() }
  const size = fs.statSync(f).size
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '')
  const [a, z] = m ? [+m[1], Math.min(size - 1, m[2] ? +m[2] : size - 1)] : [0, size - 1]
  r.writeHead(m ? 206 : 200, { 'content-type': KIND[f.split('.').pop()] ?? 'application/octet-stream', 'content-length': z - a + 1, 'accept-ranges': 'bytes', ...(m && { 'content-range': `bytes ${a}-${z}/${size}` }) })
  if (q.method === 'HEAD') return r.end()
  fs.createReadStream(f, { start: a, end: z }).pipe(r)
}).listen(5254)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
let bad = 0
page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.stack) })
page.on('response', (r) => r.status() >= 400 && console.log(r.status(), r.url()))
await page.goto(`http://localhost:5254/#${id}`)
await page.waitForSelector('.ui.inside section.place', { timeout: 40000 })
// Until the way in is over: two pictures a second apart are the same.
let before
for (let i = 0; i < 28; i++) {
  await page.waitForTimeout(1000)
  const now = (await page.screenshot({ type: 'png', clip: phone ? { x: 0, y: 60, width: 390, height: 400 } : { x: 0, y: 60, width: 1440, height: 400 } })).toString('base64')
  if (i > 8 && now === before) break
  before = now
}
const name = phone ? 'phone' : 'desk'
await page.screenshot({ path: `${out}/${name}-15-public-site.jpg`, type: 'jpeg', quality: 84 })
if (await page.evaluate(() => 'studio' in window)) { bad++; console.log('FAIL the studio is in the public build') }
await browser.close()
server.close()
const compare = `import sys, numpy as np
from PIL import Image
a, b = (np.asarray(Image.open(f'{sys.argv[1]}/{sys.argv[2]}-{n}.jpg').convert('RGB')).astype(float) for n in ('14-as-a-visitor', '15-public-site'))
h = int(a.shape[0] * .55); a, b = a[70:h], b[70:h]; d = np.abs(a - b)
print('difference of the upper half: mean %.2f of 255, more than 24 in %.2f %% of it' % (d.mean(), (d.max(2) > 24).mean() * 100))`
console.log(execFileSync('python', ['-c', compare, out, name]).toString().trim())
process.exit(bad ? 1 : 0)
