import { pathToFileURL } from 'node:url'
const { build } = await import(pathToFileURL('C:/Users/me/OneDrive/Documents/Coding/ScaninoDeSantiago/site/node_modules/vite/dist/node/index.js'))
for (const on of [false, true]) await build({ root: import.meta.dirname, configFile: false, logLevel: 'warn', define: { __STUDIO__: JSON.stringify(on) }, build: { outDir: on ? 'out-studio' : 'out-public', emptyOutDir: false } })
