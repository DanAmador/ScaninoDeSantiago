// Put into the page before anything else: counts what lives on the graphics card and in the page, see tests/lost.mjs.
(() => {
  const C = (window.COUNT = { contexts: 0, lost: 0, made: {}, live: {}, bytes: 0, workers: 0, frames: 0, dead: 0, errors: [] })
  const P = WebGL2RenderingContext.prototype
  const size = new WeakMap(), kinds = ['Texture', 'Buffer', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader', 'VertexArray', 'Query', 'Sampler']
  const put = (o, n) => { if (!o) return; C.bytes += n - (size.get(o) ?? 0); size.set(o, n) }
  for (const k of kinds) {
    const make = P['create' + k], drop = P['delete' + k]
    P['create' + k] = function (...a) { const o = make.apply(this, a); if (o) { C.made[k] = (C.made[k] ?? 0) + 1; C.live[k] = (C.live[k] ?? 0) + 1; size.set(o, 0) } return o }
    P['delete' + k] = function (o) { if (o && size.has(o)) { C.live[k]--; C.bytes -= size.get(o); size.delete(o) } return drop.call(this, o) }
  }
  // Bytes, roughly: by the internal format, a third more with mip levels.
  const per = (f) => ({ 0x8814: 16, 0x8d70: 16, 0x8d82: 16, 0x881a: 8, 0x8d76: 8, 0x8d88: 8, 0x8230: 8, 0x823c: 8, 0x8229: 1, 0x8232: 1, 0x822b: 2, 0x822d: 2, 0x8d48: 2, 0x81a5: 2 })[f] ?? 4
  const bound = { 0xde1: 0x8069, 0x806f: 0x806a, 0x8c1a: 0x8c1d, 0x8513: 0x8514 }
  const hold = (gl, t, n) => { const b = bound[t]; if (b) put(gl.getParameter(b), n) }
  const wrap = (name, f) => { const old = P[name]; P[name] = function (...a) { f(this, a); return old.apply(this, a) } }
  wrap('texStorage2D', (gl, [t, l, f, w, h]) => hold(gl, t, w * h * per(f) * (l > 1 ? 4 / 3 : 1) * (t === 0x8513 ? 6 : 1)))
  wrap('texStorage3D', (gl, [t, l, f, w, h, d]) => hold(gl, t, w * h * d * per(f) * (l > 1 ? 4 / 3 : 1)))
  wrap('texImage2D', (gl, a) => { if (a.length > 6 && a[1] === 0) hold(gl, a[0], a[3] * a[4] * per(a[2])) })
  wrap('renderbufferStorage', (gl, [, f, w, h]) => put(gl.getParameter(0x8ca7), w * h * per(f)))
  wrap('renderbufferStorageMultisample', (gl, [, s, f, w, h]) => put(gl.getParameter(0x8ca7), w * h * per(f) * Math.max(1, s)))
  wrap('bufferData', (gl, [t, d]) => { const b = { 0x8892: 0x8894, 0x8893: 0x8895, 0x8a11: 0x8a28, 0x88eb: 0x88ed, 0x88ec: 0x88ef }[t]; if (b) put(gl.getParameter(b), typeof d === 'number' ? d : d?.byteLength ?? 0) })
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) wrap(k, (gl) => { if (gl.isContextLost()) C.dead++ })
  const get = HTMLCanvasElement.prototype.getContext, seen = new WeakSet()
  HTMLCanvasElement.prototype.getContext = function (t, ...a) { const g = get.call(this, t, ...a); if (/webgl/.test(t)) { if (!g) C.refused = (C.refused ?? 0) + 1; else if (!seen.has(g)) { seen.add(g); C.contexts++; this.addEventListener('webglcontextlost', () => C.lost++) } } return g }
  const W = window.Worker
  window.Worker = class extends W { constructor(...a) { super(...a); C.workers++ } terminate() { C.workers--; super.terminate() } }
  const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf((t) => { C.frames++; f(t) })
  addEventListener('unhandledrejection', (e) => C.errors.push('rejected: ' + (e.reason?.stack ?? JSON.stringify(e.reason) ?? 'undefined')))
  addEventListener('error', (e) => C.errors.push('error: ' + (e.error?.stack ?? e.message)))
})()
