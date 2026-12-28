// The studio's screens with stand-ins for the 3D side, into tests/stand-in/site:  node tests/stand-in/build.mjs
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../../site/node_modules/vite/dist/node/index.js'
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../../site')
await build({
  root, configFile: path.join(root, 'vite.studio.config.ts'), logLevel: 'warn',
  build: { outDir: path.join(here, 'site'), emptyOutDir: false },
  plugins: [{ name: 'stand-in', enforce: 'pre', resolveId: (id, from) => (from && /src[\\/]studio[\\/]/.test(from) && /^\.\.?\/(world|camera|photos)$/.test(id) ? path.join(here, path.basename(id) + '.ts') : undefined) }],
})
