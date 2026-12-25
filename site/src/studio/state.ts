import { create } from 'zustand'
import type { Vec3 } from '../journey'
import type { Comment, Entry, Group, Later, Lens, Row, Shot } from './api'
import type { Ask } from './order'

export type Tab = Group | 'talk'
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
  id?: string
  /** The version on screen. Missing: the one that is on the site now. */
  way?: string
  raw: boolean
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
export const useStudio = create<Studio>(() => ({
  rows: [],
  later: [],
  tab: 'look',
  kind: 'all',
  screen: 'map',
  raw: false,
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
export const first: { press?: (e?: PointerEvent) => boolean } = {}
export const tell = useStudio.setState
export const now = useStudio.getState
