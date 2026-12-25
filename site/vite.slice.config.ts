// For pictures and measurements: OPEN=1 leaves window.camino in.
import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'
export default mergeConfig(base, defineConfig({ base: './', publicDir: false, define: { 'import.meta.env.DEV': process.env.OPEN ? 'true' : 'false' }, build: { emptyOutDir: true } }))
