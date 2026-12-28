import { createRequire } from 'node:module'
import http from 'node:http'
const site = 'C:/Users/me/Videos/Camino/_work/polish/all/site/'
const req = createRequire(site + 'package.json')
const esbuild = req('esbuild'), { chromium } = req('playwright-core')
const r = await esbuild.build({ entryPoints: ['fog-page.ts'], bundle: true, write: false, format: 'esm', nodePaths: [site + 'node_modules'], alias: { site: site.slice(0, -1) }, logLevel: 'error' })
const s = http.createServer((q, a) => { const js = q.url === '/p.js'; a.setHeader('content-type', js ? 'text/javascript' : 'text/html'); a.end(js ? r.outputFiles[0].contents : '<body><script type=module src=/p.js></script>') }).listen(0, '127.0.0.1')
await new Promise((r) => s.on('listening', r))
// SwiftShader: the processor draws, the graphics card is not touched
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'] })
const p = await b.newPage(); p.on('console', (m) => console.log('console', m.text().slice(0, 400))); p.on('pageerror', (e) => console.log('error', String(e).slice(0, 400)))
await p.goto(`http://127.0.0.1:${s.address().port}/`)
await p.waitForFunction(() => window.result, null, { timeout: 60000 })
console.log(JSON.stringify(await p.evaluate(() => window.result), null, 1))
await b.close(); s.close()
