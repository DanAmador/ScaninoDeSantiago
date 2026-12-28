import type { Place, SplatInfo, Vec3 } from '../journey'
import type { Setup } from '../world/setup'
import type { Name } from './handles/simple'

/** What the laptop answers (pipeline/progress.py). The page lives at /camino/, everything here one level up. */
export const API = '../'

export type Verdict = '' | 'keep' | 'redo' | 'out'
/** later: not trained yet. phone: a phone scan while the laptop does not say what was decided about it. */
export type Group = 'look' | 'redo' | 'keep' | 'out' | 'later' | 'phone'

/** GET /splats: one row for each place with a finished splat. */
export interface Row {
  id: string
  name: string
  /** Oldest first. */
  ways: Way[]
  /** The recommended one. */
  way: string
  position: [number, number]
  /** Without the fit to the map. The places of comments' `from` and `to` are measured in it. */
  transform: Required<NonNullable<Place['transform']>>
  view: NonNullable<Place['view']>
  verdict: Verdict
  /** at: seconds */
  judged?: Judged | null
  group: Exclude<Group, 'later' | 'phone'>
  /** Judged before the version that is recommended now. */
  stale: boolean
  /** Claude's choice, from pipeline/picks.json. reference: only there to compare with. first: those to look for the
   *  favourite among. names: plain names for versions the studio does not know. */
  pick?: { way: string; why: string; reference?: string[]; first?: string[]; names?: Record<string, string> } | null
  trial?: Trial
  comments: Comment[]
  /** A phone scan: no versions, only the one on the site. */
  phone?: boolean
  /** The site was built without it, because it was left out. */
  off?: boolean
  /** Its pictures are on the laptop, so it can be trained again. Missing until the laptop says so. */
  again?: boolean
}
/** What "Redo" means: keep the splat and tidy it, or train it anew. */
export type How = 'clean' | 'train'
/** at: seconds. how: only with "redo"; decisions from before that was asked have none. reasons: why, in the words of the comments. */
export interface Judged { way: string; at: number; when: string; how?: How; reasons?: Reason[] }
/** GET /phones: one for each phone scan. `at`: when its file was made, in seconds. */
export type Scan = Pick<Row, 'id' | 'name' | 'verdict' | 'judged' | 'group' | 'stale' | 'comments' | 'off' | 'again'> & { at: number }
/** What can be wrong at a spot. The laptop knows the same list (REASONS in pipeline/progress.py). */
export type Reason = 'floaters' | 'blurry' | 'wrong-size' | 'wrong-place' | 'holes' | 'wrong-colour' | 'cut-off' | 'surroundings' | 'trained-wrong'
export interface Way {
  way: string
  /** When it was finished, in seconds. */
  at: number
  recipe: string
  frames: number
  minutes: number
  megabytes: number
  /** Its ground has been measured already. Missing until the laptop can do that. */
  ground?: boolean
  /** Cut to what visitors see: points then and before, and its size as a file. Missing until the laptop has done it. */
  cut?: { points: number; all: number; bytes: number }
}
/** One thing that was said while comparing (POST /rank). The order follows from all of them, see order.ts. */
export type Said = { key: string; when?: string } & ({ order: string[][] } | { a: string; b: string; win: 'a' | 'b' | 'same'; blind?: boolean })
export interface Trial {
  log?: Said[]
  /** A remark for each version. */
  words?: Record<string, string>
}
export interface Comment {
  /** Its number, and when it was written, in milliseconds. */
  n: number
  way: string
  /** Empty when the reasons say it all. */
  text: string
  reasons?: Reason[]
  /** In the frame of Row.transform, not in that of the site. */
  view?: { from: Vec3; to: Vec3 }
  /** About one of the five parts, or without that and without a view about the whole scan. */
  part?: Name
  when: string
  /** In the splat's own axes. */
  spot?: Vec3
  /** x and y: share of the picture, 0 to 1. */
  photo?: { name: string; x: number; y: number }
  solved?: boolean
  /** Given by the page that sent it, so that sending it twice stores it once. */
  key?: string
}
/** POST /comment. Answers "saved", or 400 or 500 and a sentence that says why not. */
export type Note = { id: string; way: string } & (
  /** ago: made so many seconds before it is sent. back: "Undo" puts an older decision back, made at that time. */
  | { verdict: Verdict; how?: How; reasons?: Reason[]; ago?: number; back?: number }
  | { solve: number; on: boolean }
  | { remove: number }
  | { text: string; reasons?: Reason[]; view?: Comment['view']; part?: Name; spot?: Vec3; photo?: Comment['photo']; key?: string }
)

/** What was answered about a building (scenes.json, `buildings`). Without an answer buildings.json counts. */
export interface Answer {
  name?: string
  the?: boolean
  named?: boolean
  osm?: string
  at?: [number, number]
  order?: string[]
  rev?: number
}
/** GET /houses?id=: what is round a scan on the map. Nobody has confirmed any of it. */
export interface Near {
  suggested: { name: string; the: boolean; osm?: string; at?: [number, number]; why: string }[]
  houses: { osm: string; name?: string; kind: string; off: number; at?: [number, number]; outline?: [number, number][] }[]
}
/** POST /building: set and homes are saved together or not at all. null takes an answer away. */
export interface Tell {
  id: string
  set?: { [K in keyof Omit<Answer, 'rev'>]: Answer[K] | null }
  /** Which building each of these scans was made in. */
  homes?: Record<string, string | null>
}

/** GET /opinions: what Claude thought of each splat at first sight. */
export type Opinions = Record<string, { grade: string; reason: string }>

/** One place of GET /state. */
export interface Later {
  id: string
  name: string
  state: 'left out' | 'trained' | 'working' | 'lined up' | 'weak' | 'photos ready' | 'waiting'
  photos: number
  /** Share of the photos that could be placed. */
  share: number
  rank: number
  pic: 'result' | 'photo' | ''
}

/** GET /cameras?id=: in the splat's own axes. */
export interface Shot {
  name: string
  lens: number
  at: Vec3
  turn: [number, number, number, number]
}
export interface Lens {
  w: number
  h: number
  fx: number
  fy: number
  cx: number
  cy: number
  k1: number
  k2: number
  p1: number
  p2: number
}
export interface Cameras {
  lenses: Record<number, Lens>
  shots: Shot[]
}

/** GET /about?id= */
export interface About {
  day: number
  from?: string | null
  to?: string | null
  /** lat, lon */
  at: [number, number]
  /** Metres from the walk. */
  off: number
  clips: { id: string; start: string; seconds: number; sure: boolean; day: string; low: number; top: number; flown: number }[]
  photos: Record<string, { time: string; high: number; iso?: string; shutter: string; f?: string; at: [number, number] | null }>
}

/** What is saved for one place. */
export interface Entry {
  view?: Place['view']
  scene?: Setup
}
/** GET /scenes */
export interface Scenes {
  places: Record<string, Stored>
  buildings?: Record<string, Answer>
}
/** seat: where the scan stood then, so all points count from there (carry.ts). look: it was placed again, and no view or point has been
 *  chosen since. rev: changes with every save. */
export type Stored = Entry & { seat?: { position: [number, number]; offset?: Vec3; look?: boolean }; rev?: number; saved?: string }
type Loose<T> = T extends unknown[] ? T | null : T extends object ? { [K in keyof T]?: Loose<T[K]> | null } : T | null
/** POST /scenes: only what changed; null takes a value away. Answers with the entry as stored, or 400 and { error }. With `rev` it is
 *  refused (409) if somebody has saved since. offset: what the points in it count from. */
export type Change = { id: string } & Loose<Entry>

/** GET /ground?id=&way=: still to come from the laptop. Its patch is at /ground.bin. */
export type Ground = SplatInfo
