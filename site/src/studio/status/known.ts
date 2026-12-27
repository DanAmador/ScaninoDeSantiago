import { create } from 'zustand'
import { API, type Comment, type Entry } from '../api'
import { type Item, openComments, within } from '../desk'
import { change } from '../handles/history'
import { type Ctx } from '../handles/look'
import { ABOUT, GUESS, NAMES, type Name, type State, stateOf } from '../handles/parts'
import { said } from '../handles/simple'
import { now, type Tab } from '../state'
import { base } from '../world'

// What is known about each scan, for the board: what the computer worked out and how sure it is, what Dan set himself, and what he
// has looked at. Nothing here is a decision; those are in desk.ts.

/** GET /found: how simple.py came to each part, in its own words. */
type Found = Record<string, { from?: Partial<Record<Name, string>>; sure?: Partial<Record<Name, number>>; doubts?: string[]; ask?: string[] }>
export const useFound = create<{ all: Found }>(() => ({ all: {} }))
let asked = 0
export async function found() {
  if (Date.now() - asked < 60000) return
  asked = Date.now()
  try {
    // An older server does not know it: then only what the journey says is shown.
    const r = await fetch(API + 'found', { cache: 'no-store' })
    if (r.ok) useFound.setState({ all: await r.json() })
  } catch {
    asked = 0
  }
}

/** seen: he said that it looks right, or set it himself. */
export interface Known { name: Name; state: State; seen: boolean; sure: string; why: string }
const SURE: [number, string][] = [[0.8, 'sure'], [GUESS, 'fairly sure'], [0, 'a guess']]
const sureOf = (n?: number) => (n === undefined ? '' : SURE.find(([min]) => n >= min)![1])
export function known(id: string, own: Entry | undefined, all: Found): Known[] {
  const b = base(id)
  const f = all[id]
  return NAMES.map((name) => {
    const { state, why } = stateOf(name, own, b, f?.sure)
    const yours = state === 'yours'
    const looked = !!own?.scene?.checked?.includes(name)
    const plain_ = plain(name, f?.from?.[name])
    return { name, state, seen: yours || looked, sure: yours ? '' : sureOf(f?.sure?.[name]), why: yours ? 'You set this.' : [plain_ || why, looked && 'You found it right.'].filter(Boolean).join(' ') }
  })
}
/** Worked out, and nobody has looked at all of it yet. */
export const unseen = (own?: Entry) => NAMES.filter((n) => !said(own?.scene, n) && !own?.scene?.checked?.includes(n))
/** All five parts of a scan are looked at once somebody has said so. */
export const allRight = (c: Ctx) => change(c.id, { scene: { checked: [...new Set([...(c.own.scene?.checked ?? []), ...unseen(c.own)])] } })

/** simple.py writes for whoever works on it. The sentences it uses, in plain words; one that is not known here is shown as it is. */
const SAYS: Record<Name, [RegExp, string | ((m: RegExpMatchArray) => string)][]> = {
  sphere: [
    [/OpenStreetMap building '([^']+)'/, (m) => `Round the building "${m[1]}" on the map, which the photos look at.`],
    [/lines of sight of the photos meet/, 'Round the spot that most photos look at, as far as the scan is good.'],
    [/stand\.wide\.close|a room/, 'Round the middle of the room, up to its walls.'],
    [/stand\.wide|stand\.edge/, 'Round the middle of the scan, out to its furthest side.'],
  ],
  path: [
    [/sides the phone filmed(?: \((\d+) pictures)?/, (m) => `Along the sides the phone filmed${m[1] ? ` (${m[1]} pictures)` : ''}, from further out.`],
    [/directions of (\d+) photos/, (m) => `From the directions of ${m[1]} drone photos.`],
    [/the way the phone was carried/, 'The way the phone was carried, evened out.'],
    [/kept from before/, 'Kept from before it was trained again.'],
  ],
  me: [
    [/^a guess:? *(.*)/, (m) => `Only a guess${m[1] ? `: ${m[1]}` : ''}.`],
    [/the recorded phone, (\d+)% of the pictures/, (m) => `From the recording: ${m[1]}% of the pictures were taken at this spot.`],
    [/^me\.json: (.+?)(?:, within [\d.]+ m)?(, not confirmed.*)?$/, (m) => `${m[1][0].toUpperCase()}${m[1].slice(1)}.${m[2] ? ' You have not confirmed it yet.' : ''}`],
  ],
  water: [
    [/switched off/, 'Water was found, but it is switched off until you look at it.'],
    [/not sure enough/, 'Perhaps there is water, but not surely, so none is shown.'],
    [/none found/, 'No water found.'],
    [/water\.json: (\w+)/, (m) => `From the map: ${m[1]}.`],
  ],
  fog: [
    [/mist (\d+)%/, (m) => `Mist in ${m[1]}% of the pictures.`],
    [/a room/, 'A room, so no fog.'],
    [/no mist|nothing says there was mist/, 'No mist in the pictures.'],
  ],
}
export function plain(name: Name, raw?: string): string {
  if (!raw) return ''
  for (const [is, say] of SAYS[name]) { const m = raw.match(is); if (m) return typeof say === 'string' ? say : say(m) }
  return raw[0].toUpperCase() + raw.slice(1) + (/[.!?]$/.test(raw) ? '' : '.')
}
/** The same for what it was not sure about. */
const DOUBTS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Sharp only up to ([\d.]+) m, in pieces from ([\d.]+) m/, (m) => `Sharp up to ${Math.round(+m[1])} m from its middle, and in pieces from ${Math.round(+m[2])} m.`],
]
export function plainDoubt(raw: string): string {
  for (const [is, say] of DOUBTS) { const m = raw.match(is); if (m) return say(m) }
  return raw
}
/** What a comment is about, if not a spot in the picture. */
export const aboutOf = (c: Pick<Comment, 'part' | 'view'>) => (c.part ? ABOUT[c.part].name : c.view ? '' : 'The whole scan')

// ---- which ones the board shows
export const shown = (q: Item, tab: Tab, own?: Entry) =>
  tab === 'all' ? true : tab === 'unseen' ? q.open && q.group !== 'out' && unseen(own).length > 0 : within(q, tab)
export const own = (id: string) => { const { drafts, saved } = now(); return drafts[id] ?? saved[id] }
/** The last thing that was said about it. */
export const lastWords = (q: Item) => openComments(q.row).at(-1)
