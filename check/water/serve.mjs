// node serve.mjs : builds in water/out at http://127.0.0.1:5301/<build>/ ; test data first, then the site's own; Range like the host
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const W = 'C:/Users/me/Videos/Camino/_work', T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' }
http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'), s = /\/splats\/([^/]+)$/.exec(u)?.[1], d = /\/data\/(.+)$/.exec(u)?.[1]
  const f = [!s && !d && W + '/water/out' + u, s && W + '/web/splats/' + s, s && W + '/prep/splats/' + s, d && W + '/water/out/data/' + d, d && W + '/water/site/public/data/' + d].find((x) => x && fs.existsSync(x) && fs.statSync(x).isFile())
  if (!f || u.includes('..')) { r.writeHead(404); return r.end() }
  const size = fs.statSync(f).size, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? ''), a = m ? +m[1] : 0, e = m?.[2] ? Math.min(+m[2], size - 1) : size - 1
  r.writeHead(m ? 206 : 200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'content-length': e - a + 1, 'accept-ranges': 'bytes', ...(m && { 'content-range': `bytes ${a}-${e}/${size}` }) })
  const o = fs.createReadStream(f, { start: a, end: e }); r.on('close', () => o.destroy()); o.pipe(r)
}).listen(5301, '127.0.0.1')
