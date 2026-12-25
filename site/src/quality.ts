import { create } from 'zustand'
import { PHONE, REDUCED_MOTION } from './config'
import { LIGHT } from './recover'

/** How much is put along the path. Chosen by the device, by the visitor (credits, bottom right), or with ?quality=light.
 *  After a lost picture it starts light, whatever was chosen; the choice stays kept for the next visit. */
export type Quality = 'light' | 'full'
export const AMOUNT = {
  light: { rings: [{ plants: 20, leaves: 420, step: 6.5, near: 0, far: 42 }, { plants: 110, leaves: 110, step: 7, near: 42, far: 120 }, { plants: 420, leaves: 44, step: 12, near: 120, far: 350 }, { plants: 900, leaves: 14, step: 24, near: 350, far: 1200 }], tufts: 150, drone: true },
  full: { rings: [{ plants: 56, leaves: 900, step: 6.5, near: 0, far: 50 }, { plants: 300, leaves: 240, step: 6.5, near: 50, far: 140 }, { plants: 700, leaves: 70, step: 11, near: 140, far: 420 }, { plants: 2000, leaves: 18, step: 22, near: 420, far: 1600 }], tufts: 480, drone: true },
} as const

const KEY = 'camino-quality'
const read = () => {
  const asked = new URLSearchParams(location.search).get('quality')
  try {
    return asked ?? localStorage.getItem(KEY)
  } catch {
    return asked
  }
}
const given = read()
/** Somebody decided: it is not changed behind their back. */
let chosen = given === 'light' || given === 'full'
export const useQuality = create<{ quality: Quality }>(() => ({ quality: LIGHT || (PHONE && !chosen) ? 'light' : chosen ? (given as Quality) : 'full' }))
export const quality = () => useQuality.getState().quality
export function choose(q: Quality) {
  chosen = true
  useQuality.setState({ quality: q })
  try {
    localStorage.setItem(KEY, q)
  } catch {
    // Private windows may keep nothing.
  }
}

let slow = 0
/** Called once per frame. Three seconds of slow pictures, and the lighter version takes over. */
export function heed(dt: number) {
  if (chosen || quality() === 'light' || REDUCED_MOTION) return
  slow = Math.max(0, slow + (dt > 1 / 32 ? dt : -dt))
  if (slow > 3) useQuality.setState({ quality: 'light' })
}
