import { create } from 'zustand'
import { peek } from '../world'
import { now } from '../state'
import type { Entry } from '../api'
import type { Group } from './table'
import type { About } from './about'
import type { Tip } from './ready'

export interface Handles {
  /** The group of the panel that is open, and the setting that was chosen. Only that one can be dragged. */
  group?: Group
  key?: string
  /** Everything over the picture is put away. */
  hidden: boolean
  /** The suggestion that is being looked at. */
  tip?: Tip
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
  /** "Show all settings": the main ones together, from outside. */
  all: boolean
  /** The handles one needs less often are there too. */
  more: boolean
  /** The things to check as they were when one began, and which suggestions were taken on the way. */
  round: string[]
  taken: string[]
  /** The place that was opened with an arrival view nobody has chosen yet. */
  lent?: string
}
/** What is judged with the eye alone, without anything drawn over the picture. */
export const byEye = (key?: string) => !!key && ['exposure', 'contrast', 'warmth', 'saturation', 'fog', 'sight', 'grey', 'largest'].includes(key)
export const useHandles = create<Handles>(() => ({ hidden: false, tips: [], preview: false, before: false, dragging: false, away: false, all: false, more: false, round: [], taken: [] }))
export const is = useHandles.getState
export const put = useHandles.setState
/** Chooses a setting, and opens its group. Nothing: lets go of it. */
export function choose(key?: string, group?: Group) {
  put((q) => ({ key, more: false, ...(key && { all: false }), group: group ?? q.group, ...(q.tip && q.tip.key !== key && { tip: undefined }) }))
}
export const open = (group?: Group) => put({ group, key: undefined, all: false, more: false })

/** "Before": without what was not saved yet, or without anything chosen. */
export function before(on: boolean) {
  const { id, drafts, saved } = now()
  if (!id || is().before === on) return
  peek(id, on ? (drafts[id] ? saved[id] ?? {} : ({} as Entry)) : undefined)
  put({ before: on })
}
