// Puts the streamed scans (.rad) into dist/, so that everything fits on one GitHub Pages site.
// Run after "vite build". A scan comes from site/media, SPLAT_READY or .cache/scans; whatever is
// missing is made from ../public/splats by pipeline/compress.py (about 25 minutes for all of them).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = (...p) => path.join(site, ...p)
const LIMIT = 950e6 // GitHub allows 1 GB per site
const work = at('.cache/scans')
const made = path.join(work, '_work/web/splats')
const folders = [at('media'), process.env.SPLAT_READY, made].filter(Boolean)
const find = (id) => folders.map((d) => path.join(d, id + '.rad')).find((f) => fs.existsSync(f))

const journey = JSON.parse(fs.readFileSync(at('public/data/journey.json'), 'utf8'))
const ids = journey.places.filter((p) => p.assets.some((a) => a.type === 'splat')).map((p) => p.id)
const missing = ids.filter((id) => !find(id))
if (missing.length) {
  console.log(`converting ${missing.length} scans`)
  execFileSync(process.env.PYTHON ?? 'python3', [at('../pipeline/compress.py'), '--jobs', '4', '--only', ...missing], {
    stdio: 'inherit',
    env: { ...process.env, CAMINO_FOOTAGE: work },
  })
}
fs.rmSync(at('dist/splats'), { recursive: true, force: true })
fs.mkdirSync(at('dist/splats'), { recursive: true })
for (const id of ids) {
  const from = find(id)
  if (!from || fs.statSync(from).size < 1e5) throw new Error(`no usable scan for ${id}`)
  fs.copyFileSync(from, at('dist/splats', id + '.rad'))
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? walk(path.join(d, f.name)) : fs.statSync(path.join(d, f.name)).size), 0)
const total = walk(at('dist'))
console.log(`${ids.length} scans, whole site ${(total / 1e6).toFixed(0)} MB`)
if (total > LIMIT) throw new Error('too large for one GitHub Pages site')
