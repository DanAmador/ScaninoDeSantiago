// Takes the two still pictures that cover the opening while the world loads: public/data/opening-*.webp.
// Run it again whenever the look of the overview changes, with the site already being served:
//   node scripts/bake-opening.mjs http://localhost:5199/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? 'http://localhost:5199/'
const data = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data')
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
for (const [name, width, height, size] of [['tall', 640, 844, 900], ['wide', 1440, 820, 1500]]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1.5 })
  await page.goto(url)
  await page.waitForSelector('#still.gone', { state: 'attached', timeout: 60000 })
  await page.addStyleTag({ content: '#still, .ui, .labels { display: none !important; }' })
  await page.waitForTimeout(1000)
  const png = (await page.screenshot()).toString('base64')
  const webp = await page.evaluate(async ([png, size]) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const c = document.createElement('canvas')
    c.width = size
    c.height = Math.round((size * image.height) / image.width)
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(image, 0, 0, c.width, c.height)
    return c.toDataURL('image/webp', 0.72).split(',')[1]
  }, [png, size])
  fs.writeFileSync(path.join(data, `opening-${name}.webp`), Buffer.from(webp, 'base64'))
  console.log(name, Math.round((webp.length * 0.75) / 1024), 'KB')
  await page.close()
}
await browser.close()
