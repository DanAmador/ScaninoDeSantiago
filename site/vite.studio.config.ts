import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'

/** The studio: the same site with the review screens, for the laptop only. pipeline/progress.py serves .studio at /camino/. */
export default mergeConfig(base, defineConfig({ base: './', define: { __STUDIO__: 'true' }, build: { outDir: '.studio' } }))
