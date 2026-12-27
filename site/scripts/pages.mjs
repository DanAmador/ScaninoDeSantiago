// Puts the streamed scans (.rad) into dist/, so that everything fits on one GitHub Pages site.
// Run after "vite build". ../pipeline/compress.py decides which scans have to be made: it keeps a manifest beside them that says what
// each was made from (original, clean-up, shown part, eyes of the phone, way of the camera, rules). All of them take 40 to 60 minutes on GitHub, which
// keeps them from one time to the next (.github/workflows/pages.yml). If one fails, the build stops and nothing is published; those that are
// finished stay for the next time. It stops too if the original of a scan is missing, even if a light file of it is still there.
//   SPLAT_READY=<folder like _work/web>[;<another>]   light files that exist already: whatever is right among them is copied
//   PACK_JOBS=4                                      scans at a time
//   node scripts/pages.mjs --key                     only says "key=..." for the light files that are there, for the workflow
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = (...p) => path.join(site, ...p)
const LIMIT = 950e6 // GitHub allows 1 GB per site
const work = at('.cache/scans')
const web = path.join(work, '_work/web')
const manifest = () => (fs.existsSync(path.join(web, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(web, 'manifest.json'), 'utf8')) : {})

if (process.argv.includes('--key')) {
  // With what each was made from: another rule can give the same bytes, and unless that is kept too, all is made again the next time.
  const all = Object.entries(manifest()).filter(([, d]) => d.sign).map(([id, d]) => JSON.stringify([id, d.sum, Object.entries(d.sign).sort()])).sort()
  console.log('key=' + (all.length ? createHash('sha256').update(all.join('\n')).digest('hex').slice(0, 20) : ''))
  process.exit(0)
}

const journey = JSON.parse(fs.readFileSync(at('public/data/journey.json'), 'utf8'))
const ids = journey.places.filter((p) => p.assets.some((a) => a.type === 'splat')).map((p) => p.id)
const ready = (process.env.SPLAT_READY ?? '').split(path.delimiter).filter(Boolean)
if (fs.existsSync(at('media')) && fs.readdirSync(at('media')).some((f) => f.endsWith('.rad'))) console.log('site/media is not used any more: nobody knows what those files were made from')
const { CAMINO_WEB: _w, CAMINO_DATA: _d, ...env } = process.env
execFileSync(process.env.PYTHON ?? 'python3', [at('../pipeline/compress.py'), '--jobs', process.env.PACK_JOBS ?? '4', '--prune', ...(ready.length ? ['--ready', ...ready] : [])], {
  stdio: 'inherit',
  env: { ...env, CAMINO_FOOTAGE: work },
})
fs.rmSync(at('dist/splats'), { recursive: true, force: true })
fs.mkdirSync(at('dist/splats'), { recursive: true })
const made = manifest(), signs = {}
for (const id of ids) {
  const from = path.join(web, 'splats', id + '.rad'), d = made[id]
  if (!d?.sign || !fs.existsSync(from) || fs.statSync(from).size < 1e5) throw new Error(`no usable scan for ${id}`)
  const b = fs.readFileSync(from)
  if (b.length !== d.bytes || createHash('sha256').update(b).digest('hex').slice(0, 24) !== d.sum) throw new Error(`the scan of ${id} is not whole`)
  fs.writeFileSync(at('dist/splats', id + '.rad'), b)
  signs[id] = { sign: d.sign, bytes: d.bytes }
}
// For "compress.py --check": what the public light files were made from. Only short names, nothing can be read from them.
fs.writeFileSync(at('dist/splats/signs.json'), JSON.stringify(signs))
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? walk(path.join(d, f.name)) : fs.statSync(path.join(d, f.name)).size), 0)
const total = walk(at('dist'))
console.log(`${ids.length} scans, whole site ${(total / 1e6).toFixed(0)} MB`)
if (total > LIMIT) throw new Error('too large for one GitHub Pages site')
