// bash gpu.sh node perf.mjs <build> <views.json> [phone]   time the graphics card needs for one picture, with and without water, in turns
import { createRequire } from 'node:module'; import fs from 'node:fs'
const { chromium } = createRequire('C:/Users/me/Videos/Camino/_work/water/site/package.json')('playwright-core')
const [build, file, phone] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const c = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
const p = await c.newPage(); p.on('pageerror', (e) => console.log('PAGE ' + e.message))
for (const v of JSON.parse(fs.readFileSync(file, 'utf8'))) {
  await p.goto('about:blank'); await p.goto(`http://127.0.0.1:5301/${build}/#${v.id}`)
  await p.waitForFunction(() => window.camino?.get().ready, null, { timeout: 40000 })
  await p.evaluate((id) => camino.rig.enter(camino.world.byId.get(id)), v.id)
  await p.waitForFunction((h) => (window.camino?.splats.formOf(h) ?? 1) > 0.99, v.id, { timeout: 25000 }).catch(() => console.log('not formed'))
  await p.waitForTimeout(3000)
  console.log(v.name, JSON.stringify(await p.evaluate(async (v) => {
    const { gl: r, camera, rig, waters } = camino, g = r.getContext(), pl = camino.world.byId.get(v.id)
    let scene = camino.terrain.group; while (scene.parent) scene = scene.parent
    const y = rig.base(pl), grp = camino.splats.live.get(v.id).group.position, cam = camera.clone()
    cam.clearViewOffset(); cam.fov = 42; cam.position.set(grp.x + v.eye[0], y + v.eye[1], grp.z + v.eye[2]); cam.near = .05; cam.lookAt(grp.x + v.at[0], y + v.at[1], grp.z + v.at[2]); cam.updateProjectionMatrix(); cam.updateMatrixWorld()
    const bed = waters?.beds.get(v.id), px = new Uint8Array(4), out = { on: [], off: [], none: [] }
    // One finished picture after another, the kinds taking turns, so that other work on the card hits all alike.
    const one = () => { const t = performance.now(); for (let i = 0; i < 6; i++) r.render(scene, cam); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); return (performance.now() - t) / 6 }
    one(); one()
    for (let k = 0; k < 40; k++) for (const w of k % 2 ? ['on', 'off'] : ['off', 'on']) { for (const m of bed?.meshes ?? []) m.visible = w === 'on'; out[w].push(one()) }
    const mid = (a) => { a.sort((x, y) => x - y); return [a[a.length >> 2], a[a.length >> 1]].map((x) => +x.toFixed(2)) }
    const size = r.getDrawingBufferSize(new camera.position.constructor())
    return { size: [size.x, size.y], on: mid(out.on), off: mid(out.off) }
  }, v)))
}
await b.close()
