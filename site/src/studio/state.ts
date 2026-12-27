import { create } from 'zustand'
import type { Vec3 } from '../journey'
import type { Comment, Entry, Group, Later, Lens, Row, Shot } from './api'
import type { Ask } from './order'

/** all: every one. unseen: worked out by the computer, and not looked at. talk: with an open comment. */
export type Tab = Group | 'talk' | 'all' | 'unseen'
export type Part = 'versions' | 'look' | 'photos' | 'comments' | 'facts'
/** A spot that is being written about. box: it was pointed out, so the words stand beside it, and the view and the version are those
 *  of that moment. Else it was only pressed, and the words stand under "Comments". */
export interface Mark { spot?: Vec3; photo?: { name: string; x: number; y: number }; box?: boolean; view?: Comment['view']; way?: string }
export interface Studio {
  rows: Row[]
  later: Later[]
  /** Which cards the board shows. talk: every place with an open comment. */
  tab: Tab
  /** Which of them: all, or only one sort. */
  kind: 'all' | 'drone' | 'phone'
  screen: 'map' | 'board' | 'place'
  /** From where the open scan was come to: the way back leads there. */
  from: 'map' | 'board'
  id?: string
  /** The version on screen. Missing: the one that is on the site now. */
  way?: string
  raw: boolean
  /** The switch over the picture, also after a reload. true: only what lies in the sphere, also in one that was only worked out. false: everything, also past one
   *  of Dan's. Missing: as visitors get it. It stays from scan to scan. */
  only?: boolean
  /** Two versions are being judged without their names. */
  blind?: Ask
  /** The open tab of the panel, and the place it was opened for. */
  part: Part
  partOf?: string
  /** On phones the panel is low while versions are compared, until it is pulled up. */
  up: boolean
  /** The order should come into sight. */
  seek: boolean
  /** Shrunk copies are listed too. */
  every: boolean
  /** Another version was asked for: the hand is at comparing, not at the path. */
  judging?: boolean
  camera: 'visitor' | 'free' | 'photo'
  /** "As a visitor" was chosen: touching the picture moves the site's own camera, with its limits. Else the hand takes over. */
  guest: boolean
  shape: 'wide' | 'phone'
  /** The panel is hidden. */
  bare: boolean
  shots: Shot[]
  lenses: Record<number, Lens>
  /** Which photo, -1 for none. */
  shot: number
  /** The photo itself did not come. */
  blank: boolean
  /** 0 splat to 1 photo. */
  fade: number
  frames: boolean
  mark?: Mark
  /** "Point out a problem" was pressed: the next press on the picture says where. */
  pointing: boolean
  saved: Record<string, Entry>
  drafts: Record<string, Entry>
}

/** Versions are being compared, or held against a photo: then the strip lies under the picture and the arrow keys choose among them. Else the handles do. */
export const comparing = (q = now()) => q.screen === 'place' && (!!q.blind || ((q.part === 'versions' || q.camera === 'photo') && !!q.rows.find((r) => r.id === q.id && r.ways.length > 1)))
/** The handles and the small picture would be in the way of what is being compared. A place that opens with its versions still shows them,
 *  until another version is asked for. */
export const inWay = (q = now()) => q.camera === 'photo' || (comparing(q) && (!!q.blind || !!q.judging))
const ONLY = 'camino-studio-only'
export function keepOnly(only?: boolean) {
  try {
    if (only === undefined) localStorage.removeItem(ONLY)
    else localStorage.setItem(ONLY, String(only))
  } catch {
    // Without it, the switch stands as usual next time.
  }
}
const only = (() => {
  try {
    const was = localStorage.getItem(ONLY)
    return was === null ? undefined : was === 'true'
  } catch {
    return
  }
})()
export const useStudio = create<Studio>(() => ({
  rows: [],
  later: [],
  tab: 'look',
  kind: 'all',
  screen: 'map',
  from: 'map',
  raw: false,
  only,
  every: false,
  part: 'look',
  up: false,
  seek: false,
  camera: 'visitor',
  guest: false,
  shape: 'wide',
  bare: false,
  shots: [],
  lenses: {},
  shot: -1,
  blank: false,
  fade: 0,
  frames: false,
  pointing: false,
  saved: {},
  drafts: {},
}))
/** on: the way in and out is being shown (handles/run.ts): the walk may leave the scan without the studio leaving the place, and
 *  the free camera may go this far away, in metres. */
export const running = { on: false, far: 0 }
/** Asked first when the picture was pressed once: true says that it was meant for somebody else than the comments. */
export const first: {
  press?: (e?: PointerEvent) => boolean
  /** A place was opened: brings the camera to where all of its path can be seen (path/opening.ts). home: the same once more. */
  open?: (id: string) => void
  home?: () => void
} = {}
export const tell = useStudio.setState
export const now = useStudio.getState
useStudio.subscribe((a, b) => { if (a.judging && (a.id !== b.id || (a.part !== b.part && !comparing(a)))) tell({ judging: false }) })
