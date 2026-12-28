// Draws a tiny scan with the old and the new source on the processor (SwiftShader) and compares the pictures.
//   node tests/draw.mjs <folder with the old site/src> <folder for pictures> [port]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), site = here + '/../site', old = process.argv[2].replace(/\\/g, '/') + '/site', out = process.argv[3], port = +(process.argv[4] ?? 5252)
const req = createRequire(site + '/package.json'), esbuild = req('esbuild'), { PNG } = req('pngjs')
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
fs.mkdirSync(out, { recursive: true })
const bundle = (root, name) => esbuild.build({ entryPoints: [here + '/draw-page.ts'], bundle: true, write: false, format: 'esm', nodePaths: [site + '/node_modules'], alias: { site: root }, define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, logLevel: 'error' }).then((r) => r.outputFiles[0].contents)
if (!fs.existsSync(old + '/src/world/setup.ts')) throw new Error('no old source')
const js = { new: await bundle(site), old: await bundle(old) }
// 2000 points: a floor out to 90 (or 14) metres, small red and dark blue things standing on it, and large faint grey haze.
function spz(R) {
  const n = 2000, b = Buffer.alloc(16 + n * 19); b.writeUInt32LE(0x5053474e, 0); b.writeUInt32LE(2, 4); b.writeUInt32LE(n, 8); b[13] = 12
  let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, k = R / 90
  for (let i = 0; i < n; i++) {
    const kind = i % 10 < 6 ? 0 : i % 10 < 9 ? 1 : 2, a = r() * 6.283, d = Math.sqrt(r()) * R * (kind ? 0.6 : 1)
    const at = [Math.sin(a) * d, kind === 0 ? 0 : kind === 1 ? r() * 14 * k : (9 + r() * 12) * k, Math.cos(a) * d]
    at.forEach((v, j) => b.writeIntLE(Math.round(v * 4096), 16 + i * 9 + j * 3, 3))
    b[16 + n * 9 + i] = kind === 2 ? 70 : 235
    const c = kind === 0 ? [0.42, 0.4, 0.3] : kind === 1 ? (i % 2 ? [0.7, 0.2, 0.15] : [0.1, 0.12, 0.3]) : [0.62, 0.63, 0.64]
    c.forEach((v, j) => (b[16 + n * 10 + i * 3 + j] = Math.round(((v - 0.5) / 0.28209479) * 0.15 * 255 + 127.5)))
    const s = (kind === 0 ? 1.5 : kind === 1 ? 0.9 : 1.3) * k
    for (let j = 0; j < 3; j++) b[16 + n * 13 + i * 3 + j] = Math.round((Math.log(kind === 0 && j === 1 ? s * 0.2 : s) + 10) * 16)
    for (let j = 0; j < 3; j++) b[16 + n * 16 + i * 3 + j] = 128
  }
  return zlib.gzipSync(b)
}
const N = 128, patch = Buffer.alloc(N * N * 6)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, d = Math.hypot(i + 0.5 - 64, j + 0.5 - 64) * 4; patch.set([107, 102, 76, Math.max(0, Math.min(1, (100 - d) / 20)) * 255], k * 4); patch.writeInt16LE(Math.round(100 * (0.4 * Math.sin(i / 9))), N * N * 4 + k * 2) }
let R = 90, asked = []
const server = http.createServer((q, a) => {
  const u = q.url.split('?')[0]; asked.push(u)
  const send = (t, b) => { a.setHeader('content-type', t); a.end(b) }
  if (u === '/new.js' || u === '/old.js') return send('text/javascript', js[u.slice(1, 4)])
  if (u === '/new' || u === '/old') return send('text/html', `<body style="margin:0"><script type=module src=${u}.js></script>`)
  if (u.endsWith('tiny.spz') || u === '/splat') return send('application/octet-stream', spz(R))
  if (u.endsWith('tiny.bin') || u === '/ground.bin') return send('application/octet-stream', zlib.deflateRawSync(patch))
  a.statusCode = 404; a.end()
}).listen(port, '127.0.0.1')
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'] })
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const open = async (which, kind) => {
  const page = await browser.newPage(); page.on('console', (m) => m.type() !== 'log' && !/404|GPU stall|fallback/.test(m.text()) && console.log('   ', which, m.text().slice(0, 500))); page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', which, e.message) })
  await page.goto(`http://127.0.0.1:${port}/${which}`); await page.waitForFunction(() => window.loaded, null, { timeout: 20000 })
  const card = await page.evaluate((k) => window.start(k), kind); if (!/SwiftShader/.test(card)) throw new Error('not software drawing: ' + card)
  return { page, look: async (name, change, act, dist) => { const r = await page.evaluate(([c, a, d]) => window.look(c, a, d), [change, act, dist]); r.px = Buffer.from(r.px, 'base64'); if (r.bad.length) { bad++; console.log('SHADER', r.bad.join('\n').slice(0, 900)) }
    const png = new PNG({ width: 480, height: 300 }); for (let y = 0; y < 300; y++) r.px.copy(png.data, y * 1920, (299 - y) * 1920, (300 - y) * 1920); fs.writeFileSync(`${out}/${kind}-${name}.png`, PNG.sync.write(png)); return r } }
}
const diff = (a, b) => { let most = 0, n = 0; for (let i = 0; i < a.px.length; i++) { const d = Math.abs(a.px[i] - b.px[i]); most = Math.max(most, d); if (d > 1) n++ } return { most, share: n / a.px.length } }
const mean = (a, k) => { let s = 0; for (let i = k; i < a.px.length; i += 4) s += a.px[i]; return s / (a.px.length / 4) }
const say = (d) => `greatest difference ${d.most} of 255, ${(d.share * 100).toFixed(1)} % changed`
try {
  for (const kind of ['drone', 'phone']) {
    console.log(kind); R = kind === 'drone' ? 90 : 14
    const a = await open('old', kind), b = await open('new', kind)
    const o = await a.look('old'), n = await b.look('new')
    ok('something is drawn', o.form === 1 && diff(o, { px: Buffer.alloc(o.px.length) }).share > 0.5)
    ok('without settings: the same picture', diff(o, n).most <= 1, say(diff(o, n)))
    const empty = await b.look('empty', { scene: { setting: 'outdoor', look: { haze: 0 }, clean: {} } }); ok('empty settings: the same picture', diff(o, empty).most <= 1, say(diff(o, empty)))
    const t = async (name, scene, test, act, extra) => { const r = await b.look(name, { scene, ...extra }, act); ok(name, diff(n, r).share > 0.005 && test(r), say(diff(n, r))); return r }
    await t('brighter', { look: { exposure: 1 } }, (r) => mean(r, 1) > mean(n, 1))
    await t('warmer', { look: { warmth: 1 } }, (r) => mean(r, 0) > mean(n, 0) && mean(r, 2) < mean(n, 2))
    await t('no colour', { look: { saturation: 0 } }, (r) => mean(r, 0) < mean(n, 0) + 1)
    await t('contrast', { look: { contrast: 1.8 } }, () => true)
    const f = await t('fog', { look: { haze: 1 } }, (r) => r.murk[0] === 1); console.log('      amount, start, depth', f.murk)
    await t('reach', { clean: { reach: kind === 'drone' ? 45 : 10 } }, () => true, 'relay')
    if (kind === 'drone') { await b.look('back', undefined, 'relay'); await t('no grey haze', { clean: { haze: 1 } }, (r) => mean(r, 2) < mean(n, 2) + 9); await t('no large points', { clean: { largest: 0.6 } }, () => true) }
    await t('indoors', { setting: 'indoor' }, (r) => mean(r, 2) < mean(n, 2) - 20, '', { room: 1 })
    const back = await b.look('again', undefined, kind === 'drone' ? 'relay' : ''); ok('settings taken away: the first picture again', diff(o, back).most <= 1, say(diff(o, back)))
    if (kind === 'drone') {
      const before = asked.length; const again = await b.look('renewed', undefined, 'renew'); const fresh = asked.slice(before)
      ok('renew: fetched again, same picture', fresh.includes('/splats/tiny.spz') && diff(o, again).most <= 1, say(diff(o, again)) + ' ' + fresh)
      const at2 = asked.length; const own = await b.look('version', { run: true }, 'renew'), list = asked.slice(at2)
      ok('an unpublished version: its own file and ground, not the published one', list.join() === '/ground.bin,/splat' && own.form === 1 && diff(o, own).share < 0.02, say(diff(o, own)) + ' ' + list)
      ok('the camera does not fall while it is fetched', Math.abs(own.stood - again.base) < 1e-6 && Math.abs(own.base - own.stood) < 1e-6)
      ok('formula the same in both languages', (await b.page.evaluate(() => window.grades())) < 1e-3)
    }
    await a.page.close(); await b.page.close()
  }
} finally { await browser.close(); server.close() }
console.log(bad ? bad + ' BAD' : 'all fine'); process.exit(bad ? 1 : 0)
