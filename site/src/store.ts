import { create } from 'zustand'
import type { World } from './journey'

export type Mode = 'overview' | 'path' | 'free' | 'place'

interface State {
  world?: World
  error?: string
  mode: Mode
  playing: boolean
  /** Route metres, rounded: only for the interface. The camera keeps its own exact value. */
  s: number
  stage: number
  km: number
  time: number
  lat: number
  active?: string
  loading: Record<string, number>
  failed: Record<string, boolean>
  /** Dark ink for what stands against the sky. The land stays dark enough for pale ink all day. */
  brightSky: boolean
  townCredit: string
  zoom: number
  stagesOpen: boolean
  /** The day being announced. A new object for every showing. */
  title?: { stage: number; /** When somebody went to this day: it is shown for its time, whatever stands there. */ asked?: number; /** The day begins beside a scan: smaller and sooner gone. */ brief?: boolean }
  /** A short message that goes away by itself. */
  notice?: string
  /** Dan was found here just now. A new object every time. */
  met?: { id: string }
  /** The scan the walk stands at, if it could not be loaded. */
  missed?: string
  /** The first stretch is in place and nothing heavy is left to do: the walk can start. */
  ready: boolean
  /** How much of that is done, 0 to 1. */
  progress: number
  /** Start was pressed before that. */
  waiting?: 'walk' | 'play'
  /** No connection while the land was loading. It is tried again and again. */
  offline?: boolean
  /** The device took the picture away: it comes back by itself, or when asked. */
  lost?: 'soon' | 'ask'
}

export const useStore = create<State>(() => ({
  mode: 'overview',
  playing: false,
  s: 0,
  stage: 0,
  km: 0,
  time: 0,
  lat: 0,
  loading: {},
  failed: {},
  brightSky: false,
  townCredit: '',
  zoom: 0,
  stagesOpen: false,
  ready: false,
  progress: 0,
}))
export const set = useStore.setState
export const get = useStore.getState
