import { LIGHT } from './recover'

declare global {
  /** True only in the build for the laptop, see vite.config.ts. Everything behind it disappears from the public one. */
  const __STUDIO__: boolean
}

export const DATA_BASE = new URL(import.meta.env.BASE_URL + 'data/', document.baseURI).href
/** Where the scans are served from. The only thing to change when they move to another host: set
 *  VITE_SPLAT_BASE when building. That host has to allow Range requests for the scans to stream. */
export const SPLAT_BASE = new URL((import.meta.env.VITE_SPLAT_BASE ?? import.meta.env.BASE_URL + 'splats').replace(/\/*$/, '/'), document.baseURI).href

/** Names contain accents and brackets, so they are encoded. */
export const splatUrl = (name: string) => (/^(https?|blob):/.test(name) ? name : SPLAT_BASE + encodeURIComponent(name.replace(/^.*\//, '')))

export const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches
export const PHONE = matchMedia('(max-width: 700px), (pointer: coarse)').matches

/** The drawn figure of Dan on the walk. Off: nobody is drawn, the camera alone goes the way. */
export const FIGURE = false

/** Luma does not record real size or heading. Phones were held about 1.2 units above the ground in
 *  most captures, so one unit is taken as roughly 1.4 m until places[].transform says otherwise. */
export const DEFAULT_METRES_PER_UNIT = 1.4
/** Luma's y axis points down; half a turn about x stands the capture upright. */
export const DEFAULT_ROTATION: [number, number, number, number] = [1, 0, 0, 0]

export const MAX_PREVIEWS = PHONE || LIGHT ? 1 : 2
export const SPLAT_BUDGET = PHONE ? (LIGHT ? 250_000 : 400_000) : LIGHT ? 700_000 : 1_500_000
/** Scans held at once, and room for their blocks: 11 each, and some for one that is on its way out. */
export const MAX_LIVE = PHONE || LIGHT ? 2 : 3
export const SPLAT_BLOCKS = PHONE || LIGHT ? 33 : 39
export const PIXELS = PHONE ? (LIGHT ? 1 : 1.4) : LIGHT ? 1 : 1.5

/** The walk crossed from Portugal into Spain at the Minho; clocks differ by an hour. */
export const timeZoneAt = (lat: number) => (lat > 41.878 ? 'Europe/Madrid' : 'Europe/Lisbon')
