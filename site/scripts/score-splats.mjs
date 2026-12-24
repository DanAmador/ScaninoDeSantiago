// Draws splats from the camera positions of held-back frames. Called by pipeline/lab.py score.
// Usage: node scripts/score-splats.mjs <job.json>   { views: [...], runs: [{ name, spz, out }] }
import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const server = await createServer({ root: path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname.slice(1)), '..'), server: { port: 5188 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
page.on('pageerror', (e) => console.error('page:', e.message))
await page.route(/\/lab\/\d+\.(spz|sog)$/, (r) => r.fulfill({ body: fs.readFileSync(job.runs[+path.basename(r.request().url()).split('.')[0]].spz), contentType: 'application/octet-stream' }))
await page.goto(`http://localhost:${server.config.server.port}/scripts/score.html`)
await page.waitForFunction(() => window.ready, null, { timeout: 60000 })
for (const [i, run] of job.runs.entries()) {
  fs.mkdirSync(run.out, { recursive: true })
  await page.evaluate((u) => window.load(u), `/lab/${i}${path.extname(run.spz)}`)
  for (const v of job.views) {
    const url = await page.evaluate((v) => window.draw(v), v)
    fs.writeFileSync(path.join(run.out, v.id + '.png'), Buffer.from(url.split(',')[1], 'base64'))
  }
  console.log('drew', run.name)
}
await browser.close()
await server.close()
process.exit()
