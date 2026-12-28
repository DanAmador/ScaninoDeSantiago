// bash gpu.sh node mirror.mjs   the scan drawn once more from below, at low size: how it looks and what it costs
import { createRequire } from 'node:module'
const W = 'C:/Users/me/Videos/Camino/_work/water', { chromium } = createRequire(W + '/site/package.json')('playwright-core')
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await (await b.newContext({ viewport: { width: 1280, height: 760 } })).newPage(); p.on('pageerror', (e) => console.log('PAGE ' + e.message))
await p.goto('http://127.0.0.1:5301/open/#luma-brunnen')
await p.waitForFunction(() => window.camino?.get().ready, null, { timeout: 40000 })
await p.evaluate(() => camino.rig.enter(camino.world.byId.get('luma-brunnen')))
await p.waitForFunction(() => camino.splats.formOf('luma-brunnen') > 0.99, null, { timeout: 25000 }); await p.waitForTimeout(4000)
const o = await p.evaluate(async () => {
  const { gl: r, camera, rig, splats, waters } = camino, g = r.getContext(), V = camera.position.constructor, id = 'luma-brunnen', y = rig.base(camino.world.byId.get(id)), grp = splats.live.get(id).group.position
  let scene = camino.terrain.group; while (scene.parent) scene = scene.parent
  const L = y + 1.79, eye = new V(grp.x + 2.02, y + 2.75, grp.z + .6), at = new V(grp.x - 1.2, y + 1.5, grp.z - .4)
  const cam = camera.clone(); cam.clearViewOffset(); cam.fov = 42; cam.near = .05; cam.aspect = 1280 / 760
  cam.position.set(eye.x, 2 * L - eye.y, eye.z); cam.lookAt(at.x, 2 * L - at.y, at.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld()
  // Near plane laid into the water.
  const M = cam.matrixWorldInverse, n = new V(0, 1, 0).transformDirection(M), q = new V(eye.x, L + .02, eye.z).applyMatrix4(M), c4 = [n.x, n.y, n.z, -n.dot(q)], e = cam.projectionMatrix.elements
  const qx = (Math.sign(c4[0]) + e[8]) / e[0], qy = (Math.sign(c4[1]) + e[9]) / e[5], qw = (1 + e[10]) / e[14], s = 2 / (c4[0] * qx + c4[1] * qy - c4[2] + c4[3] * qw)
  e[2] = c4[0] * s; e[6] = c4[1] * s; e[10] = c4[2] * s + 1; e[14] = c4[3] * s; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
  for (const m of waters.beds.get(id).meshes) m.visible = false
  const hid = []; scene.traverse((x) => { if (x.isMesh && x.visible && x !== splats.spark && !x.isSplatMesh && x.constructor.name !== 'SparkRenderer' && x !== camino.sky) { hid.push(x) } })
  const spark = splats.spark ?? (() => { let s; scene.traverse((x) => { if (x.autoUpdate !== undefined && x.uniforms) s = x }); return s })()
  const px = new Uint8Array(4), res = {}
  const one = () => { const t = performance.now(); for (let i = 0; i < 6; i++) r.render(scene, cam); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); return (performance.now() - t) / 6 }
  const was = r.getPixelRatio()
  for (const [w, h] of [[1280, 760], [512, 304]]) { r.setPixelRatio(1); r.setSize(w, h, false); const a = []; for (let i = 0; i < 25; i++) a.push(one()); a.sort((x, y) => x - y); res[w] = [a[6], a[12]] ; if (w === 512) res.url = (r.render(scene, cam), r.domElement.toDataURL('image/jpeg', .9)) }
  return { res, hid: hid.length, spark: !!spark, was }
})
const { default: fs } = await import('node:fs'); fs.writeFileSync(W + '/out/shots/mirror.jpg', Buffer.from(o.res.url.split(',')[1], 'base64')); delete o.res.url; console.log(JSON.stringify(o)); await b.close()
