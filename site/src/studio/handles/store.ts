import { create } from 'zustand'
import { peek } from '../world'
import { now } from '../state'
import type { Entry } from '../api'
import type { Group } from './table'
import type { About } from './about'
import type { Tip } from './ready'
import type { Name } from './simple'

export interface Handles {
  /** The group of the panel that is open, and the setting that was chosen. Only that one can be dragged. */
  group?: Group
  key?: string
  /** Everything over the picture is put away. */
  hidden: boolean
  tips: Tip[]
  /** What the night found out about the place. Nothing until it is here. */
  about?: About
  /** Whose they are. */
  of?: string
  /** "As visitors see it". */
  preview: boolean
  /** Being held: the picture as it was before. */
  before: boolean
  dragging: boolean
  /** The chosen handle lies outside the picture. */
  away: boolean
  /** The handles one needs less often are there too. */
  more: boolean
  /** The chosen dot of the path, and whether it is the spot looked at instead. The chosen water. */
  dot: number
  aim: boolean
  pond: number
  /** "More" is open: everything one hardly ever needs. */
  rest: boolean
  /** Opened from "Next to check": this part opens as soon as the scan is here. */
  want?: Name
  /** The place that was opened with an arrival view nobody has chosen yet. */
  lent?: string
}
export const useHandles = create<Handles>(() => ({ hidden: false, tips: [], preview: false, before: false, dragging: false, away: false, more: false, dot: 0, aim: false, pond: 0, rest: false }))
export const is = useHandles.getState
export const put = useHandles.setState
/** Chooses a setting, and opens its group. Nothing: lets go of it. */
export function choose(key?: string, group?: Group) {
  put((q) => ({ key, more: false, group: group ?? q.group }))
}
export const open = (group?: Group) => put({ group, key: undefined, more: false })
/** Opens one of the five parts; nothing: closes them. */
export const part = (key?: Name) => put({ key, group: key && 'simple', more: false, dot: 0, aim: false, pond: 0, want: undefined })

/** "Before": without what was not saved yet, or without anything chosen. */
export function before(on: boolean) {
  const { id, drafts, saved } = now()
  if (!id || is().before === on) return
  peek(id, on ? (drafts[id] ? saved[id] ?? {} : ({} as Entry)) : undefined)
  put({ before: on })
}
