// The movements themselves and the telling apart of wheel and trackpad, without a browser:  node tests/body.mjs
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)), site = path.join(here, '../site')
const need = createRequire(site + '/package.json')
fs.mkdirSync(here + '/data', { recursive: true })
await need('esbuild').build({ stdin: { contents: `export * from './body'; export * from './wheel'; export * as THREE from 'three'`, resolveDir: site + '/src/studio/move' }, outfile: here + '/data/body.mjs', format: 'esm', bundle: true, logLevel: 'error', nodePaths: [site + '/node_modules'] })
const { Body, THREE, teller, notches, middleOf } = await import(pathToFileURL(here + '/data/body.mjs'))
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const cam = new THREE.PerspectiveCamera(42, 1.6, 0.5, 90000); cam.updateProjectionMatrix()
const fresh = (o = {}) => { const b = new Body(); b.lens.copy(cam.projectionMatrixInverse); b.place = { mid: V(0, 5, 0), size: 80, near: 0.8, far: 700, floor: () => 1, wall: () => false, ...o }; b.look(V(60, 50, 70), V(0, 5, 0)); return b }
const px = (a, b) => Math.hypot((a.x - b.x) * 720, (a.y - b.y) * 450)
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647

{ // turning: the spot stays where it is, whatever spot it is
  const b = fresh(); let worst = 0
  for (let i = 0; i < 400; i++) { const p = V(rnd() * 60 - 30, rnd() * 10, rnd() * 60 - 30); const was = b.seen(p); b.turn(p, (rnd() - 0.5) * 0.1, (rnd() - 0.4) * 0.02); if (b.at.y > 1.5) worst = Math.max(worst, px(was, b.seen(p))) }
  ok('the turning point stays on its dot, also when it changes each time', worst < 0.01, worst)
}
{
  const b = fresh(); const s = b.copy(); b.notice(V(10, 0, 10)); b.stop(); b.hold(V(10, 0, 10), 0.1, -0.2); b.letGo()
  ok('choosing a spot moves nothing', b.at.equals(s.at) && b.az === s.az && b.pitch === s.pitch)
}
{ // panning, looking down and looking along
  let worst = 0
  for (const eye of [V(60, 50, 70), V(0, 90, 5), V(40, 12, 60)]) {
    const b = fresh(); b.look(eye, V(0, 5, 0)); const p = V(5, 3, 2); const c = b.seen(p); b.hold(p, c.x, c.y)
    for (let i = 1; i <= 40; i++) { const to = { x: c.x + i * 0.008, y: c.y + i * 0.005 }; b.drag(to.x, to.y); worst = Math.max(worst, px(to, b.seen(p))) }
  }
  ok('what is dragged stays under the pointer', worst < 0.01, worst)
}
{
  const b = fresh(); const p = V(20, 2, -5); const c = b.seen(p); let worst = 0
  for (let i = 0; i < 60; i++) { b.zoom(p, 0.9); worst = Math.max(worst, px(c, b.seen(p))) }
  const d = b.at.distanceTo(p); ok('zooming keeps the spot and stops before it', worst < 0.5 && Math.abs(d - 0.8) < 0.25, [worst, d])
  for (let i = 0; i < 200; i++) b.zoom(p, 1.1)
  ok('and ends far out', Math.abs(b.at.distanceTo(V(0, 5, 0)) - 700) < 1, b.at)
}
{ // never under the ground, never upside down, whatever one does
  const b = fresh(); let low = 1e9, tilt = 0
  for (let i = 0; i < 6000; i++) {
    const p = V(rnd() * 80 - 40, rnd() * 5, rnd() * 80 - 40), k = i % 4
    if (k === 0) b.turn(p, (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.8)
    if (k === 1) b.zoom(p, 0.6 + rnd() * 0.8)
    if (k === 2) { const c = b.seen(p); b.hold(p, c.x, c.y); b.drag(c.x + rnd() - 0.5, c.y + rnd() - 0.5) }
    if (k === 3) b.go(V(rnd() - 0.5, rnd() - 0.7, rnd() - 0.5).multiplyScalar(20))
    low = Math.min(low, b.at.y); tilt = Math.max(tilt, Math.abs(b.pitch))
    if (!Number.isFinite(b.at.x + b.az + b.pitch + b.dist)) { ok('stays a number', false, i); break }
  }
  ok('6000 wild movements: never under the ground', low >= 1 - 1e-6, low); ok('and never upside down', tilt < Math.PI / 2, tilt)
  ok('and never further out than allowed', b.at.distanceTo(V(0, 5, 0)) <= 701, b.at)
}
{ // a wall at x = 0
  const wall = (a, b) => (a.equals(b) ? Math.abs(a.x) < 0.5 : a.x * b.x < 0 || Math.abs(b.x) < 0.5)
  const b = fresh({ wall }); b.look(V(5, 3, 0), V(-20, 3, 0))
  b.go(V(-1, 0, 0)); b.go(V(-1, 0, 0)); for (let i = 0; i < 20; i++) b.go(V(-0.3, 0, 0))
  ok('small steps do not go through a wall', b.at.x > 0.4, b.at)
  // Turning and pulling: never through, however long one goes on. Walking on: in the end.
  const c = fresh({ wall }); c.look(V(20, 3, 0), V(18, 3, -20)); let least = 9
  for (let i = 0; i < 400; i++) { c.turn(V(18, 3, -20), -0.03, 0.002); least = Math.min(least, c.at.x) } ok('turning never goes through a wall', least > 0.4, least)
  const d = fresh({ wall }); d.look(V(20, 30, 0), V(18, 0, -20)); const p = d.seen(V(18, 0, -20)); d.hold(V(18, 0, -20), p.x, p.y); for (let i = 0; i < 300; i++) d.drag(p.x + i * 0.02, p.y); ok('nor does pulling the picture along', d.at.x > 0.4, d.at)
  for (let i = 0; i < 100; i++) b.go(V(-0.3, 0, 0)); ok('who keeps walking against it comes out on the other side', b.at.x < -0.4, b.at)
  // Close to something: only where there is more room.
  const tight = (q) => Math.max(0, 3 - q.y), t = fresh({ tight }); t.look(V(0, 20, 30), V(0, 0, 0)); for (let i = 0; i < 200; i++) t.turn(V(0, 0, 0), 0.002, -0.02); ok('turning stops before it is only a blur', t.at.y >= 1.99 && t.at.y < 3, t.at)
  t.at.y = 1; t.turn(V(0, 0, 0), 0, 0.05); ok('and leads out again', t.at.y > 1.5, t.at)
}
{ // running out
  const b = fresh(); const p = V(0, 5, 0); b.loose('turn', p, 2, 0); const a = b.az; let t = 0, last = 1e9, smooth = true
  while (b.moving && t < 3) { const was = b.az; b.step(1 / 60); t += 1 / 60; const v = b.az - was; smooth &&= v <= last + 1e-9; last = v }
  ok('runs out gently within a second', smooth && t < 1 && b.az - a > 0.2 && b.az - a < 0.4, [t, b.az - a])
  // The same at 30 and at 120 pictures a second.
  const go = (f) => { const q = fresh(); q.loose('turn', p, 2, 0); q.nearer(p, 0.8); for (let k = 0; k < f * 1.5; k++) q.step(1 / f); return q.az }
  ok('and just as far on slow and fast screens', Math.abs(go(30) - go(120)) < 0.01, [go(30), go(120)])
}
{
  const b = fresh(); b.az = 3; b.fly({ at: V(-60, 40, 0), az: -3, pitch: 0.5, dist: 70 }); let most = 0
  for (let i = 0; i < 90; i++) { const was = b.az; b.step(1 / 60); most = Math.max(most, Math.abs(Math.atan2(Math.sin(b.az - was), Math.cos(b.az - was)))) }
  ok('flies the short way round and arrives', most < 0.05 && b.at.distanceTo(V(-60, 40, 0)) < 1e-6, [most, b.at])
  ok('looks at its middle', middleOf(b).distanceTo(V(-60, 40, 0)) > 69)
}
{ // which device
  const e = (o) => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: false, timeStamp: 0, ...o })
  const run = (l, start = 'pad', safari = false) => { const t = teller(start, safari); return l.map((x, i) => t(e({ timeStamp: i * 16 + (x.at ?? 0), ...x })).device) }
  ok('wheel in Chrome on Windows', run([{ deltaY: 100, wheelDeltaY: -120 }, { deltaY: 100, wheelDeltaY: -120 }]).every((d) => d === 'wheel'))
  ok('wheel in Chrome on a Mac', run([{ deltaY: 4.000244140625, wheelDeltaY: -120 }]).every((d) => d === 'wheel'))
  ok('wheel in Firefox', run([{ deltaY: 3, deltaMode: 1 }]).every((d) => d === 'wheel'))
  ok('two fingers in Chrome on a Mac', run([{ deltaY: 1, wheelDeltaY: -3 }, { deltaY: 14, wheelDeltaY: -42 }, { deltaX: 3, deltaY: 40, wheelDeltaY: -120 }, { deltaY: 40, wheelDeltaY: -120 }], 'wheel').every((d) => d === 'pad'))
  ok('two fingers in Safari', run([{ deltaY: 1, wheelDeltaY: -3 }, { deltaY: 9, wheelDeltaY: -27 }], 'wheel', true).every((d) => d === 'pad'))
  ok('a notch is one step', Math.abs(notches(e({ deltaY: 100, wheelDeltaY: -120 })) - 1) < 1e-9)
}
process.exit(bad ? 1 : 0)
