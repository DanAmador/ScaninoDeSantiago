// Builds grounded-page.ts for a test without a browser, for grounded.mjs and seams.mjs.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { here, site } from './load.mjs'
const esbuild = createRequire(site + 'package.json')('esbuild')
/** Enough of the library that draws the points for everything around them to run. */
const spark = `import * as THREE from 'three'
export class SparkRenderer extends THREE.Object3D { material = { vertexShader: '' } }
export class SplatMesh extends THREE.Object3D {}
export class PagedSplats {}
export class SplatAccumulator {}
export const SplatFileType = {}
export const dyno = new Proxy({}, { get: (_, k) => (k === 'dynoBlock' ? () => ({ apply: () => ({}) }) : (value) => ({ value })) })`
const stub = { name: 'stub', setup(b) { b.onResolve({ filter: /^@sparkjsdev/ }, () => ({ path: 'spark', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: spark, loader: 'js', resolveDir: site })) } }
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'grounded-')), 'page.mjs')
await esbuild.build({ entryPoints: [here + '/grounded-page.ts'], outfile: file, bundle: true, format: 'esm', platform: 'browser', nodePaths: [site + 'node_modules'], alias: { site: site.slice(0, -1) }, plugins: [stub], define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', __STUDIO__: 'false' }, logLevel: 'error' })
globalThis.self ??= globalThis
console.warn = () => {}
if (process.argv.includes('--phone')) globalThis.matchMedia = () => ({ matches: true })
export const page = await import(pathToFileURL(file))
