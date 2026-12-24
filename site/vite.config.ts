import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const here = path.dirname(fileURLToPath(import.meta.url))
// SPLAT_DIRS in .env.local adds folders outside the repository, separated by semicolons.
const extra = loadEnv('development', here, 'SPLAT_DIRS').SPLAT_DIRS ?? ''
const splatDirs = [path.resolve(here, '../public/splats'), ...extra.split(';').map((s) => s.trim()).filter(Boolean)]

/** Serves the splat folders at splats/ while developing, so nothing large is ever copied. */
function localSplats(): Plugin {
  const handler = (req: any, res: any, next: () => void) => {
    const name = path.basename(decodeURIComponent((req.url ?? '').split('?')[0]))
    const file = splatDirs.map((d) => path.join(d, name)).find((f) => name && fs.existsSync(f) && fs.statSync(f).isFile())
    if (!file) {
      res.statusCode = 404
      return res.end()
    }
    res.setHeader('Content-Type', 'application/octet-stream')
    // Streamed scans (.rad) are read in pieces.
    const { size } = fs.statSync(file)
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    const start = m ? Number(m[1]) : 0
    const end = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start > end) {
      res.statusCode = 416
      res.setHeader('Content-Range', `bytes */${size}`)
      return res.end()
    }
    if (m) {
      res.statusCode = 206
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
    }
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Content-Length', end - start + 1)
    res.setHeader('Cache-Control', 'public, max-age=3600')
    const stream = fs.createReadStream(file, { start, end })
    stream.on('error', next)
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  }
  return {
    name: 'local-splats',
    configureServer: (s) => void s.middlewares.use('/splats', handler),
    configurePreviewServer: (s) => void s.middlewares.use('/splats', handler),
  }
}

export default defineConfig({
  // Relative by default, so the build works at /ScaninoDeSantiago/ or anywhere else.
  base: process.env.SITE_BASE ?? './',
  plugins: [react(), localSplats()],
  build: { target: 'es2022', chunkSizeWarningLimit: 5000 },
})
