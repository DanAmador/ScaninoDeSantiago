// Takes the points away that were marked in the studio, in a copy of the scan. The original is only read.
//   node scripts/clean.mjs <scan.spz> <job.json> <copy.spz>     job: { transform, shapes?, loose? }
// Called by pipeline/compress.py. Decides with the same file as the studio (src/studio/clean/cut.js).
import fs from 'node:fs'
import zlib from 'node:zlib'
import { judge, read, sift, without } from '../src/studio/clean/cut.js'

const [scan, job, copy] = process.argv.slice(2)
if (!copy || fs.existsSync(copy) && fs.realpathSync(copy) === fs.realpathSync(scan)) throw new Error('usage: clean.mjs <scan.spz> <job.json> <copy.spz>')
const { transform, shapes = [], loose = 0 } = JSON.parse(fs.readFileSync(job, 'utf8'))
const b = zlib.gunzipSync(fs.readFileSync(scan))
const points = read(b)
const { gone, all, each, loose: found } = sift(points, shapes, transform, loose, loose > 0 ? judge(points).score : undefined)
if (points.n - all < 1000) throw new Error(`only ${points.n - all} of ${points.n} points would be left. Look at the clean-up shapes in the studio again`)
fs.writeFileSync(copy, zlib.gzipSync(without(b, gone)))
console.log(JSON.stringify({ points: points.n, gone: all, shapes: each, loose: found }))
