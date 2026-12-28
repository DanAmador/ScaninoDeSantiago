// DATA=<folder>: its journey.json, splat-info.json and so on come first, for example those of preview.py.
// Bundles the camera of the site for a test without a browser: make() and tour() of rig-page.ts.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
export const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), site = here + '/../site/'
const esbuild = createRequire(site + 'package.json')('esbuild')
Object.assign(globalThis, { matchMedia: () => ({ matches: false }), document: { baseURI: 'http://x/', querySelector: () => null }, location: { hash: '', href: 'http://x/', search: '' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, removeEventListener() {} })
globalThis.window ??= globalThis
globalThis.XMLHttpRequest = class { open(_, u) { this.u = u } setRequestHeader() {} getResponseHeader() { return 'application/json' } abort() {} send() { const n = this.u.split('/data/')[1], b = fs.readFileSync(n === 'journey.json' && process.env.JOURNEY || (process.env.DATA && fs.existsSync(process.env.DATA + '/' + n) ? process.env.DATA + '/' : site + 'public/data/') + n); this.status = 200; this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); setTimeout(() => this.onload()) } }
// Node 18 does not know this kind of compression by its name.
import { createInflateRaw } from 'node:zlib'
import { Duplex } from 'node:stream'
globalThis.DecompressionStream = class { constructor() { return Duplex.toWeb(createInflateRaw()) } }
const stub = { name: 'stub', setup(b) { b.onResolve({ filter: /^@sparkjsdev/ }, () => ({ path: 'spark', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' })) } }
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'walk-')), 'rig.mjs')
await esbuild.build({ entryPoints: [here + '/rig-page.ts'], outfile: file, bundle: true, format: 'esm', platform: 'browser', nodePaths: [site + 'node_modules'], alias: { site: site.slice(0, -1) }, plugins: [stub], define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, logLevel: 'error' })
globalThis.requestAnimationFrame ??= (f) => setTimeout(f)
export const { make, tour, land, real, walls, grounds, loadWorld, THREE } = await import(pathToFileURL(file))
