import type { Vec3 } from '../../site/src/journey'
import { tell } from '../../site/src/studio/state'
export const glass = (_: HTMLElement | null) => {}
export const home = () => {}
export const toFree = () => tell({ camera: 'free', guest: false })
export const toVisitor = (guest = false) => tell({ camera: 'visitor', guest })
export const lookFrom = (_: Vec3, __: Vec3) => {}
let n = 0
export const capture = (): { eye: Vec3; look: Vec3; high: number } | undefined => ({ eye: [30 * Math.sin((n += 0.6)), 20, 60], look: [0, 5, 0], high: 20 })
export const seen = (_?: number): any => undefined
export const siteLens = () => 42
