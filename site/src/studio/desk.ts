import { create } from 'zustand'
import type { PlaceNode, World } from '../journey'
import { API, type Comment, type Entry, type Group, type Later, type Note, type Reason, type Row, type Said, type Scan, type Verdict, type Way } from './api'
import { type Order, orderOf } from './order'
import { type Mark, type Tab, now, tell, useStudio } from './state'

/** What the screens keep for themselves: whether the laptop answers, and words that are not sent yet. */
interface Desk {
  silent: boolean
  words: Record<string, string>
  /** What is wrong, as chosen from the list, and the spot it is about: the rest of an unfinished comment. */
  picked: Record<string, Reason[]>
  marks: Record<string, Mark>
  sending: Record<string, boolean>
  /** The comment that was saved last, for "Undo". n: which one, at: its number on the picture. */
  last?: { id: string; n: number; at: number }
  /** Decisions that are on their way to the laptop. */
  deciding: Record<string, boolean>
  /** What could not be written down, and of which scan: by then another one may be on screen. */
  lost: Record<string, { name: string; text: string }>
}
export const useDesk = create<Desk>(() => ({ silent: false, words: unsent('words'), picked: unsent('picked'), marks: unsent('marks'), sending: {}, deciding: {}, lost: {} }))
/** Kept for this window: a phone short of memory loads the page again by itself. */
function unsent<T>(what: string): Record<string, T> {
  try {
    return JSON.parse(sessionStorage.getItem(`camino-studio-${what}`) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
function keep<K extends 'words' | 'picked' | 'marks'>(what: K, id: string, value?: Desk[K][string]) {
  const { [id]: _, ...rest } = useDesk.getState()[what]
  const all = value === undefined ? rest : { ...rest, [id]: value }
  useDesk.setState({ [what]: all } as Pick<Desk, K>)
  try {
    sessionStorage.setItem(`camino-studio-${what}`, JSON.stringify(all))
  } catch {
    // Without it, only a reload loses them.
  }
}
export const write = (id: string, text: string) => keep('words', id, text || undefined)
export const choose = (id: string, l: Reason[]) => keep('picked', id, l.length ? l : undefined)
/** A spot whose comment is saved, also when another scan is on screen by then. */
export function unmark(id: string, mark: Mark) {
  if (useDesk.getState().marks[id] === mark) keep('marks', id)
  if (now().mark === mark) tell({ mark: undefined })
}
/** Says that something was not saved. Without a text: that is over. */
export const lose = (row: Row, text = '') => useDesk.setState(({ lost: { [row.id]: _, ...rest } }) => ({ lost: text ? { ...rest, [row.id]: { name: row.name, text } } : rest }))
/** Something was begun here and not saved. */
export const begun = ({ words, picked, marks }: Desk, id: string) => !!(words[id]?.trim() || picked[id] || marks[id])
// The spot too: whoever comes back to a place finds the box where it was. Leaving the place, or judging two versions, takes it off the screen only.
useStudio.subscribe((a, b) => { if (a.mark !== b.mark && a.id && a.id === b.id && !a.blind) keep('marks', a.id, a.mark) })

const ask = async <T,>(what: string): Promise<T> => {
  const r = await fetch(API + what, { cache: 'no-store' })
  if (!r.ok) throw new Error(`${what}: ${r.status}`)
  return r.json()
}
/** Unchanged lists stay the same objects, so nothing is drawn again. */
const same = <T,>(a: T, b: T) => (JSON.stringify(a) === JSON.stringify(b) ? a : b)
/** A shrunk copy is never the recommended version. */
const proper = (r: Row): Row => (retired(r.way) ? { ...r, way: r.ways.filter((w) => !retired(w.way)).at(-1)?.way ?? r.way } : r)
/** A phone scan as a row without versions. Its comments are measured in its own axes, which stay when its size or place is put right. */
const STILL: Row['transform'] = { rotation: [0, 0, 0, 1], scale: 1, offset: [0, 0, 0] }
const asRow = ({ at: _, ...s }: Scan): Row => ({ ...s, phone: true, ways: [], way: 'on-the-site', position: [0, 0], transform: STILL, view: {} as Row['view'] })
let asked = 0
export async function refresh(): Promise<boolean> {
  const mine = ++asked
  try {
    const [trained, scans, state] = await Promise.all([ask<Row[]>('splats').then((l) => l.map(proper)), ask<Scan[]>('phones').catch(() => undefined), ask<{ places: Later[] }>('state').catch(() => undefined)])
    // A later question, or a verdict given meanwhile, has newer answers.
    if (mine !== asked) return true
    const old = now()
    const rows = [...trained, ...(scans?.map(asRow) ?? old.rows.filter((r) => r.phone))].map((r) => {
      const g = going.get(r.id)
      if (!g) return r
      g.real = r
      return decidedAs(r, g.shown)
    })
    const known = new Set(rows.map((r) => r.id))
    tell({ rows: same(old.rows, rows), later: state ? same(old.later, state.places.filter((p) => !known.has(p.id))) : old.later })
    useDesk.setState({ silent: false })
    return true
  } catch {
    useDesk.setState({ silent: true })
    return false
  }
}

/** Writes down a comment or a verdict. '' when it is done, else what to say. */
export const note = (body: Note) => send('comment', body)
async function send(to: 'comment' | 'rank', body: object): Promise<string> {
  asked++
  let wrong = ''
  try {
    const r = await fetch(API + to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) {
      const why = (await r.text()).trim()
      wrong = / /.test(why) && why.length < 200 ? `Not saved. ${why}` : 'Not saved. The laptop had a problem.'
    }
  } catch {
    wrong = 'Not saved. Is the laptop still on?'
  }
  await refresh()
  return wrong
}
// Not crypto.randomUUID: a browser gives that only to https and to this computer itself.
export const fresh = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(8, '0')}`
/** The last comment of each place that was not confirmed. The same one again gets the same key. */
const tried = new Map<string, { said: string; key: string }>()
/** Sends a comment, once at a time. undefined: one is on its way already. */
export async function comment(body: Extract<Note, { text: string }>): Promise<string | undefined> {
  const { id } = body
  if (useDesk.getState().sending[id]) return
  const busy = (on: boolean) => useDesk.setState((q) => ({ sending: { ...q.sending, [id]: on } }))
  busy(true)
  const said = JSON.stringify([body.way, body.text, body.reasons, body.spot, body.photo])
  const old = tried.get(id)
  const key = old?.said === said ? old.key : fresh()
  tried.set(id, { said, key })
  const wrong = await note({ ...body, key })
  busy(false)
  // Something else was sent meanwhile, and that answer is still to come.
  if (!wrong && !now().rows.find((r) => r.id === id)?.comments.some((c) => c.key === key)) await refresh()
  // The answer may have been lost on the way, and the comment not.
  const l = now().rows.find((r) => r.id === id)?.comments ?? []
  const at = l.findIndex((c) => c.key === key)
  if (wrong && at < 0) return wrong
  tried.delete(id)
  useDesk.setState({ last: at < 0 ? undefined : { id, n: l[at].n, at: at + 1 } })
  return ''
}
/** What was decided before the last decision made here, for "Undo". */
const before = new Map<string, { now: Verdict; verdict: Verdict; way?: string }>()
/** Back to what was decided before; a decision from another day is taken away. */
export function takeBack(row: Row): Promise<string> {
  const was = before.get(row.id)
  before.delete(row.id)
  const to = was?.now === row.verdict ? was : undefined
  // Without one, it is about the version it was made for. The newest one may be another by now.
  return judge(row, to?.verdict ?? '', to?.way ?? row.judged?.way ?? row.way, true).then((wrong) => {
    if (wrong && was) before.set(row.id, was)
    return wrong
  })
}
/** Decisions on their way: what is shown meanwhile, and what the laptop said last. */
const going = new Map<string, { left: number; turn: Promise<unknown>; shown: Row; real: Row }>()
const decidedAs = (r: Row, { verdict, group, stale, judged }: Row): Row => ({ ...r, verdict, group, stale, judged })
/** Shown at once, and taken back if the laptop did not write it down. Those of one scan are sent one after the other, so the last one holds. */
export async function judge(row: Row, next: Row['verdict'], way: string, back = false): Promise<string> {
  // One that no longer held is not worth going back to.
  if (!back) before.set(row.id, { now: next, ...(decided(row) ? { verdict: row.verdict, way: row.judged?.way } : { verdict: '' }) })
  const { id } = row
  const put = (r: Row) => tell((q) => ({ rows: q.rows.map((x) => (x.id === id ? decidedAs(x, r) : x)) }))
  const shown: Row = { ...row, verdict: next, group: next || 'look', stale: false, judged: next ? { way, at: Date.now() / 1000, when: '' } : null }
  const g = going.get(id) ?? { left: 0, turn: Promise.resolve(), shown, real: row }
  going.set(id, g)
  g.shown = shown
  g.left++
  put(shown)
  const busy = (on: boolean) => useDesk.setState((q) => ({ deciding: { ...q.deciding, [id]: on } }))
  busy(true)
  const work = g.turn.then(async () => {
    const was = g.real
    const wrong = await note({ id, way, verdict: next })
    // Written down, but the list did not come.
    if (!wrong && g.real === was) g.real = decidedAs(was, shown)
    return wrong
  })
  g.turn = work
  const wrong = await work
  if (!--g.left) {
    going.delete(id)
    put(g.real)
    busy(false)
  }
  return wrong
}

// ---- comparing
type Answer = { order: string[][] } | { a: string; b: string; win: 'a' | 'b' | 'same'; blind?: boolean }
type Told = Answer | { undo: string } | { way: string; words: string }
/** Something was said about the versions of a place. Shown at once, and taken back if the laptop did not write it down. */
export async function rank(row: Row, told: Told, key = fresh()): Promise<string> {
  const id = row.id
  const body = 'order' in told || 'win' in told ? { ...told, key } : told
  const old = now().rows.find((r) => r.id === id)?.trial ?? {}
  const log = old.log ?? []
  const trial = 'words' in body ? { ...old, words: { ...old.words, [body.way]: body.words } } : { ...old, log: 'undo' in body ? log.filter((s) => s?.key !== body.undo) : [...log, body as Said] }
  const put = (t: Row['trial']) => tell((q) => ({ rows: q.rows.map((r) => (r.id === id ? { ...r, trial: t } : r)) }))
  put(trial)
  let wrong = await send('rank', { id, ...body })
  // The answer may only have been lost on the way. The same key is stored once.
  if (wrong) wrong = await send('rank', { id, ...body })
  if (wrong && now().rows.find((r) => r.id === id)?.trial === trial) put(old)
  return wrong
}
/** Larger than this is too much for the site. */
const LARGE = 20e6
/** Thinned copies from before versions were cut to what visitors see. They are no choice any more. */
export const retired = (w: string) => w.endsWith('-as-on-site')
/** Only there to compare with. */
export const reference = (row: Row, w: Way) => !!row.pick?.reference?.includes(w.way) || (w.cut?.bytes ?? 0) > LARGE
/** Those there is a choice of, Claude's pick first, then the newest. */
export function choices(row: Row): Way[] {
  const l = row.ways.filter((w) => !retired(w.way) && !reference(row, w)).reverse()
  const best = l.findIndex((w) => w.way === row.pick?.way)
  return best > 0 ? [l[best], ...l.slice(0, best), ...l.slice(best + 1)] : l
}
const orders = new WeakMap<Row, Order>()
export function order(row: Row): Order {
  let o = orders.get(row)
  if (!o) {
    const ways = choices(row).map((w) => w.way)
    // The favourite is looked for among a few first. Not named in picks.json: the pick and the newest.
    const few = (row.pick?.first ?? []).filter((w) => ways.includes(w))
    orders.set(row, (o = orderOf(row.trial?.log ?? [], ways, few.length > 1 ? few : ways.slice(0, 5))))
  }
  return o
}
/** Best so far, once there is no question left that could change it at first, or once it was put there by hand. */
export function favourites(row?: Row): string[] {
  if (!row || choices(row).length < 2) return []
  const { tiers, ask } = order(row)
  return tiers.length && (ask?.stage !== 'favourite' || row.trial?.log?.some((s) => 'order' in s)) ? tiers[0] : []
}
/** There is a decision, and it is about what there is now. */
export const decided = (row: Row) => !!row.verdict && row.group !== 'look'
/** How many versions wait to be compared. None once there is a favourite or a decision that holds. */
export function unsorted(row?: Row): number {
  if (!row || decided(row) || choices(row).length < 2 || favourites(row).length) return 0
  return (order(row).ask?.left ?? 0) + 1
}

export const REASONS: [Reason, string][] = [
  ['floaters', 'Floaters'], ['blurry', 'Blurry'], ['holes', 'Holes'], ['wrong-size', 'Wrong size'], ['wrong-place', 'Wrong place or direction'], ['wrong-colour', 'Wrong colour'],
  ['cut-off', 'Too much cut off'], ['surroundings', 'Bad surroundings'], ['trained-wrong', 'Trained wrong'],
]
const named = (l?: Reason[]) => (l ?? []).map((r) => REASONS.find(([k]) => k === r)?.[1] ?? r)
/** A comment in one line: what was chosen, then the words. */
export const sayOf = (c: Pick<Comment, 'text' | 'reasons'>) => [named(c.reasons).join(', '), c.text].filter(Boolean).join(': ')
/** The reasons of all open comments of a place, each once. */
export const wrongs = (r?: Row) => [...new Set(openComments(r).flatMap((c) => named(c.reasons)))]

export const GROUPS: [Group, string, string][] = [
  ['look', 'To look at', 'No decision yet, or made again since you decided.'],
  ['redo', 'To redo', 'Waiting for a better version. Phone scans will be cleaned or made again.'],
  ['keep', 'Kept', 'Good enough to show.'],
  ['out', 'Left out', 'Not shown on the walk. One that is online stays there until the site is published again.'],
  ['later', 'Not trained yet', 'They appear under "To look at" by themselves when they are ready.'],
  ['phone', 'Phone scans', 'Made with the phone on the way.'],
]
export const nameOf = (g: Group) => GROUPS.find(([k]) => k === g)![1]

const WAYS: Record<string, string> = {
  standard: 'Standard',
  'half-the-frames': 'Half the photos',
  'full-width': 'First version',
  long: 'Long training',
  'soft-shadows': 'Shadows opened',
  'soft-solid': 'Shadows opened, holes closed',
  'soft-solid-clean': 'Holes closed, fewer floaters',
  'on-the-site': 'On the site now',
}
/** Trials are named after what was set: test-3-20k-steps. The difference comes first. picks.json can give others. */
const TRIALS: [RegExp, string][] = [
  [/3M-splats-20k-steps/, 'Large and longer training'],
  [/3M-splats/, 'Large, 3 million points'],
  [/20k-steps/, 'Longer training'],
  [/current-recipe/, 'Usual training'],
  [/settling-fix/, 'Settles earlier'],
  [/visible-part-only/, 'Only what visitors see'],
  [/distraction-off/, 'Moving things not removed'],
  [/floater-control-off/, 'No clean-up in the air'],
  [/600k-short/, 'Small and short training'],
  [/600k/, 'Small, 600,000 points'],
  [/750k/, 'Medium, 750,000 points'],
]
const day = (at: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(at * 1000)
export function wayName(w?: string): string {
  if (w === undefined) return 'On the site now'
  const { rows } = now()
  const given = rows.map((r) => r.pick?.names?.[w]).find((n) => typeof n === 'string')
  if (given) return given
  if (WAYS[w]) return WAYS[w]
  if (retired(w)) return `${wayName(w.replace(/-as-on-site$/, ''))}, shrunk`
  if (w.startsWith('night-')) return `${wayName(w.slice(6))}, last night`
  const trial = /^test-/.test(w) && TRIALS.find(([at]) => at.test(w))
  if (trial) return trial[1]
  const own = rows.flatMap((r) => r.ways).find((x) => x.way === w)
  return own ? `New version, ${day(own.at)}` : w.replaceAll('-', ' ')
}
/** Its number: the oldest is 1. It stays the same whatever the order, and is the key that shows it. */
export function wayNumber(row: Row | undefined, w: string): number | undefined {
  const i = row?.ways.filter((x) => !retired(x.way)).findIndex((x) => x.way === w) ?? -1
  return i < 0 ? undefined : i + 1
}
const many = (n: number) => (n > 950000 ? `${+(n / 1e6).toFixed(1)} million` : `${(Math.round(n / 10000) * 10000).toLocaleString('en-GB')}`)
/** One plain line about a version. */
export function wayLine(row: Row, w: Way): string {
  const size = w.cut ? `${Math.round(w.cut.bytes / 1e6)} MB on the site` : 'size on the site not known yet'
  return [w.cut && `${many(w.cut.all)} points`, `${Math.round(w.minutes)} min`, retired(w.way) ? 'no longer a choice' : size + (reference(row, w) ? ', too large' : '')].filter(Boolean).join(', ')
}

const STAGE: Record<Later['state'], string> = {
  'lined up': 'Ready to train',
  'photos ready': 'Waiting to be lined up',
  working: 'Being trained now',
  waiting: 'Waiting to be lined up',
  weak: 'Photos could not be lined up yet',
  'left out': 'Left out by us',
  trained: 'Trained, almost ready to look at',
}
const phone = (id: string) => !id.startsWith('drone')

export interface Item {
  id: string
  name: string
  group: Group
  /** One line why it is in its group. */
  why: string
  row?: Row
  /** There is something to show. */
  open: boolean
  /** Visitors see it now. */
  live: boolean
  /** Made with the phone. */
  phone: boolean
}
export const isLive = (p?: PlaceNode) => !!(p && (p.studio?.state ? p.studio.published : p.assets.length))
const why = (r: Row) => {
  if (r.stale) return `New version since you chose ${r.verdict === 'keep' ? 'Keep' : 'Redo'}`
  if (r.group === 'look') return r.phone ? 'No decision yet' : 'New, no decision yet'
  if (r.group === 'redo') return r.phone ? 'To be cleaned or made again' : 'Waiting for a better version'
  if (r.group === 'out') return 'You chose Leave out'
  return 'You chose Keep' + (r.judged?.way && r.judged.way !== r.way ? ` for "${wayName(r.judged.way)}"` : '')
}
/** Everything there is, in the order of the board. */
export function items(world: World, rows: Row[], later: Later[]): Item[] {
  const along = (a: { id: string }, b: { id: string }) => (world.byId.get(a.id)?.s ?? 0) - (world.byId.get(b.id)?.s ?? 0)
  const of = (row: Row): Item => ({ id: row.id, name: row.name, group: row.group, why: why(row), row, open: true, live: isLive(world.byId.get(row.id)) && !row.off, phone: !!row.phone })
  const ofRow = rows.filter((r) => !r.phone).map(of)
  const known = new Set(rows.map((r) => r.id))
  const wait = later.map((p): Item => {
    const live = isLive(world.byId.get(p.id))
    return { id: p.id, name: p.name, group: 'later', why: (STAGE[p.state] ?? p.state) + (live ? ', an older one is on the site' : ''), open: live, live, phone: false }
  })
  for (const p of later) known.add(p.id)
  // Without the laptop only the site's own places are known.
  const rest = world.places.filter((p) => !known.has(p.id)).map((p): Item => {
    const live = isLive(p)
    return { id: p.id, name: p.name, group: phone(p.id) ? 'phone' : 'later', why: phone(p.id) ? 'On the site' : live ? 'On the site' : 'Not trained yet', open: live, live, phone: phone(p.id) }
  })
  return [...ofRow, ...wait, ...rest.sort(along), ...rows.filter((r) => r.phone).sort(along).map(of)]
}
/** The line under a name. Nobody knows here which version is online, only that it is the one that was published last. */
export const about = ({ row, live, group, why, phone }: Item) => why + (row && live && (!phone || group === 'out') ? (group === 'look' ? ', an older one is on the site' : group === 'out' ? '. Online until the site is published again' : '. Visitors see the one published last') : '')
/** Is it among the cards of this group? */
export const within = (q: Item, tab: Tab) => (tab === 'talk' ? openComments(q.row).length > 0 : q.group === tab)
/** Is it of the sort that is shown? */
export const ofKind = (q: Item, kind: 'all' | 'drone' | 'phone') => kind === 'all' || (kind === 'phone') === q.phone
/** The next one without a decision: the one that follows on the board, first of the same sort. */
export function nextOf(all: Item[], id?: string): Item | undefined {
  const i = all.findIndex((q) => q.id === id)
  const l = [...all.slice(i + 1), ...all.slice(0, Math.max(0, i))].filter((q) => q.group === 'look' && q.open)
  return l.find((q) => q.phone === all[i]?.phone) ?? l[0]
}
export const openComments = (r?: Row): Comment[] => r?.comments.filter((c) => !c.solved) ?? []

/** Equal for the eye: a missing value and an empty group are the same. */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]))
  const bare = (v: unknown) => v === undefined || v === null || (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(bare))
  if (bare(a) || bare(b)) return bare(a) && bare(b)
  if (typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => equal(x[k], y[k]))
}
/** Something was changed and not saved yet. */
export const differs = (saved?: Entry, draft?: Entry) => !!draft && !equal(saved ?? {}, draft)
export const useChanged = (id?: string) => useStudio((q) => !!id && differs(q.saved[id], q.drafts[id]))
