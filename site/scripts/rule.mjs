// The files of the site itself that pipeline/compress.py decides with, put together for Node, and a short name for them.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const { build } = createRequire(createRequire(site + '/package.json').resolve('vite'))('esbuild')
const usual = {
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error',
  // config.ts asks the browser for its size; nothing here depends on the answer.
  banner: { js: 'globalThis.matchMedia ??= () => ({ matches: false }); globalThis.document ??= { baseURI: "http://x/", createElementNS: () => ({}) }; globalThis.sessionStorage ??= { getItem: () => null };' },
  define: { __STUDIO__: 'false', 'import.meta.env.BASE_URL': '"./"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined' },
}
const own = (contents) => ({ ...usual, stdin: { contents, resolveDir: site + '/src', loader: 'ts' } })

/** What each script asks of the site. */
export const PHONE = `export { shownOf } from './world/wide'`
export const ROOM = `export { along, holds } from './world/room'`
export const DRONE = `export { trimmed, sunk, drawable } from './world/shown'; export { largest } from './world/setup'; export { turnPatch, turned } from './world/shift'; export { fieldOf } from './world/water/field'; export { sound, moved } from './world/water/settings'; export { rebase } from './world/water/rebase'; export { REACH } from './world/seats'`

/** Loads these exports of the site. beside: a folder in which a file may lie for a moment. */
export async function load(contents, beside, more = {}) {
  const js = await build({ ...own(contents), ...more })
  const tmp = path.join(beside, `site-${process.pid}.mjs`)
  fs.writeFileSync(tmp, js.outputFiles[0].text)
  return import(pathToFileURL(path.resolve(tmp)).href).finally(() => fs.unlinkSync(tmp))
}

/** Leaves out every file of which nothing is used, though it does something when it is loaded (the store, the settings of the page, React).
 *  Of a package only the name stays. */
const used = {
  name: 'used',
  setup(b) {
    b.onResolve({ filter: /./ }, async ({ path: p, pluginData, kind, ...from }) => {
      if (pluginData === used || kind === 'entry-point') return
      if (/rule\.mjs$/.test(p)) return { path: './rule.mjs', external: true }
      const r = await b.resolve(p, { importer: from.importer, resolveDir: from.resolveDir, namespace: from.namespace, kind, pluginData: used })
      if (r.errors.length) return { errors: r.errors }
      return r.external || /[\\/]node_modules[\\/]/.test(r.path) ? { path: p, external: true, sideEffects: false } : { path: r.path, sideEffects: false }
    })
  },
}

/** What a script does, and what it asks of the site: only the code that is used, without comments, and the versions of the packages in it. */
export async function deciding(script, contents) {
  // Not with short names: which letter each gets depends on code that is not used.
  const slim = { minifySyntax: true, minifyWhitespace: true, legalComments: 'none', banner: {}, metafile: true, plugins: [used] }
  const made = await Promise.all([
    build({ ...usual, ...slim, entryPoints: [path.join(site, 'scripts', script)] }),
    ...(contents ? [build({ ...own(contents), ...slim })] : []),
  ])
  const asked = made.flatMap((m) => Object.values(m.metafile.outputs).flatMap((o) => o.imports.map((i) => i.path))).filter((p) => !/^(node:|\.)/.test(p))
  const packages = [...new Set(asked.map((p) => p.split('/').slice(0, p[0] === '@' ? 2 : 1).join('/')))].sort()
  return {
    text: made.map((m) => m.outputFiles[0].text).join('\n'),
    files: [...new Set(made.flatMap((m) => Object.values(m.metafile.outputs).flatMap((o) => Object.entries(o.inputs).filter(([, i]) => i.bytesInOutput).map(([f]) => path.basename(f)))))].sort(),
    packages: packages.map((p) => `${p} ${JSON.parse(fs.readFileSync(path.join(site, 'node_modules', p, 'package.json'), 'utf8')).version}`),
  }
}

/** The same as long as a script and what it asks of the site do the same. Another part of the page is no reason to make scans again. */
export async function named(script, contents) {
  const { text, packages } = await deciding(script, contents)
  return createHash('sha256').update([text, ...packages].join('\n')).digest('hex').slice(0, 16)
}
