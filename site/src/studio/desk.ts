import { create } from 'zustand'
import type { PlaceNode, World } from '../journey'
import { API, type Comment, type Entry, type Group, type How, type Later, type Note, type Reason, type Row, type Said, type Scan, type Verdict, type Way } from './api'
import { type Order, orderOf } from './order'
import { here } from './frame'
import { type Mark, type Tab, now, tell, useStudio } from './state'
import { equal } from './settings'

/** What the screens keep for themselves: whether the laptop answers, and words that are not sent yet. */
interface Desk {
  silent: boolean
  words: Record<string, string>
  /** What is wrong, as chosen from the list, and the spot it is about: the rest of an unfinished comment. */
  picked: Record<string, Reason[]>
  marks: Record<string, Mark>
  sending: Record<string, boolean>
  /** The comment that was saved last, for "Undo". n: which one, at: its number on the picture. spot: it is about a spot there. */
  last?: { id: string; n: number; at: number; spot: boolean }
  /** What was said here and is not on the laptop yet, the oldest first. */
  waiting: Waiting[]
  /** Why it was decided so, as chosen before the decision. */
  why: Record<string, Reason[]>
  /** What could not be written down, and of which scan: by then another one may be on screen. */
  lost: Record<string, { name: string; text: string }>
}
export const useDesk = create<Desk>(() => ({ silent: false, words: unsent('words'), picked: unsent('picked'), marks: unsent('marks'), why: unsent('why'), sending: {}, waiting: stored('camino-studio-waiting', []), lost: {} }))
function stored<T>(key: string, none: T, from = () => localStorage): T {
  try {
    return JSON.parse(from().getItem(key) ?? 'null') ?? none
  } catch {
    return none
  }
}
/** Kept on this device: a phone short of memory loads the page again by itself, and a window is closed quickly. */
function unsent<T>(what: string): Record<string, T> {
  const key = `camino-studio-${what}`
  // Until December 2026 they were kept for one window only.
  return { ...stored<Record<string, T>>(key, {}, () => sessionStorage), ...stored<Record<string, T>>(key, {}) }
}
function keep<K extends 'words' | 'picked' | 'marks' | 'why'>(what: K, id: string, value?: Desk[K][string]) {
  const change = <T extends object>(all: T) => {
    const { [id as keyof T]: _, ...rest } = all
    return (value === undefined ? rest : { ...rest, [id]: value }) as Desk[K]
  }
  useDesk.setState({ [what]: change(useDesk.getState()[what]) } as Pick<Desk, K>)
  try {
    const key = `camino-studio-${what}`
    // Another tab may have something about another scan.
    localStorage.setItem(key, JSON.stringify(change(stored(key, {}))))
    sessionStorage.removeItem(key)
  } catch {
    // Without it, only a reload loses them.
  }
}
export const write = (id: string, text: string) => keep('words', id, text || undefined)
export const choose = (id: string, l: Reason[]) => keep('picked', id, l.length ? l : undefined)
export const because = (id: string, l: Reason[]) => keep('why', id, l.length ? l : undefined)
/** A spot whose comment is saved, also when another scan is on screen by then. */
export function unmark(id: string, mark: Mark) {
  if (useDesk.getState().marks[id] === mark) keep('marks', id)
  if (now().mark === mark) tell({ mark: undefined })
}
/** Says that something was not saved. Without a text: that is over. */
export const lose = (row: Pick<Row, 'id' | 'name'>, text = '') => useDesk.setState(({ lost: { [row.id]: _, ...rest } }) => ({ lost: text ? { ...rest, [row.id]: { name: row.name, text } } : rest }))
/** Something was begun here and not saved. */
export const begun = ({ words, picked, marks }: Desk, id: string) => !!(words[id]?.trim() || picked[id] || marks[id])
// The spot too: whoever comes back to a place finds the box where it was. Leaving the place, or judging two versions, takes it off the screen only.
useStudio.subscribe((a, b) => { if (a.mark !== b.mark && a.id && a.id === b.id && !a.blind) keep('marks', a.id, a.mark) })

/** AbortSignal.timeout is missing on older phones. */
function soon() {
  const c = new AbortController()
  setTimeout(() => c.abort(), PATIENCE)
  return c.signal
}
const ask = async <T,>(what: string): Promise<T> => {
  const r = await fetch(API + what, { cache: 'no-store', signal: soon() })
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
/** The laptop may be asleep: then a question would hang for minutes. */
const PATIENCE = 20000
let asked = 0
export async function refresh(): Promise<boolean> {
  const mine = ++asked
  try {
    const [trained, scans, state] = await Promise.all([ask<Row[]>('splats').then((l) => l.map(proper)), ask<Scan[]>('phones').catch(() => undefined), ask<{ places: Later[] }>('state').catch(() => undefined)])
    // A later question, or a verdict given meanwhile, has newer answers.
    if (mine !== asked) return true
    const old = now()
    const got = [...trained, ...(scans?.map(asRow) ?? old.rows.filter((r) => r.phone))]
    // Only the answer was lost on the way: it is there.
    const there = new Set(got.flatMap((r) => r.comments.map((c) => c.key)))
    drop(({ body }) => 'text' in body && there.has(body.key))
    const rows = got.map((r) => {
      const l = waiting().filter((w) => w.body.id === r.id && 'verdict' in w.body)
      return l.length ? decidedAs(r, as(l.at(-1)!)) : r
    })
    const known = new Set(rows.map((r) => r.id))
    tell({ rows: same(old.rows, rows), later: state ? same(old.later, state.places.filter((p) => !known.has(p.id))) : old.later })
    useDesk.setState({ silent: false })
    failed = 0
    if (waiting().length) void flush().then((n) => void (n && refresh()))
    return true
  } catch {
    if (mine === asked) useDesk.setState({ silent: true })
    return false
  }
}

/** '' when it is done, else what to say. gone: nobody answered, or the laptop could not write it down just now. */
async function post(to: 'comment' | 'rank', body: object): Promise<{ wrong: string; gone?: boolean }> {
  asked++
  try {
    const r = await fetch(API + to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: soon() })
    if (r.ok) return { wrong: '' }
    const why = (await r.text()).trim()
    return { wrong: / /.test(why) && why.length < 200 ? `Not saved. ${why}` : 'Not saved. The laptop had a problem.', gone: r.status >= 500 }
  } catch {
    return { wrong: 'Not saved. Is the laptop still on?', gone: true }
  }
}
/** Writes something down at once or not at all. '' when it is done, else what to say. */
export const note = (body: Note) => send('comment', body)
async function send(to: 'comment' | 'rank', body: object): Promise<string> {
  const { wrong } = await post(to, body)
  await refresh()
  return wrong
}

// ---- what was said and is not on the laptop yet
/** A comment or a decision. It is written down on this device before it is sent, and stays there until the laptop has it. */
interface Waiting { key: string; made: number; name: string; body: Note }
const WAITING = 'camino-studio-waiting'
function waiting(): Waiting[] {
  return useDesk.getState().waiting
}
function hold(l: Waiting[]) {
  useDesk.setState({ waiting: l })
  try {
    localStorage.setItem(WAITING, JSON.stringify(l))
  } catch {
    // Without it, only closing the page loses them.
  }
}
/** Another tab may have put something there, or sent it already. */
const drop = (gone: (w: Waiting) => boolean) => { if (waiting().some(gone)) hold(stored<Waiting[]>(WAITING, waiting()).filter((w) => !gone(w))) }
addEventListener('storage', (e) => e.key === WAITING && useDesk.setState({ waiting: stored<Waiting[]>(WAITING, []) }))
const seconds = () => Date.now() / 1000
/** What a decision looks like in the list. */
function as({ made, body }: Waiting): Pick<Row, 'verdict' | 'group' | 'stale' | 'judged'> {
  const { verdict, way, how, reasons, back } = body as Extract<Note, { verdict: Verdict }>
  return { verdict, group: verdict || 'look', stale: false, judged: verdict ? { way, at: back ?? made / 1000, when: '', ...(how && { how }), ...(reasons?.length && { reasons }) } : null }
}
let line: Promise<unknown> = Promise.resolve()
let busy = ''
let failed = 0
/** Sends what waits, one after the other, so that the last word on a scan stays the last. Tells how many are settled. */
function flush(): Promise<number> {
  const work = line.then(async () => {
    let n = 0
    for (let w = waiting()[0]; w; w = waiting()[0]) {
      // Nobody answered a moment ago.
      if (Date.now() - failed < 2000) break
      busy = w.key
      const { wrong, gone } = await post('comment', { ...w.body, ...('verdict' in w.body && { ago: Math.max(0, seconds() - w.made / 1000) }) })
      busy = ''
      if (gone) {
        failed = Date.now()
        break
      }
      n++
      failed = 0
      const { key } = w
      drop((x) => x.key === key)
      if (wrong && asking.has(key)) refused.set(key, wrong)
      // Nobody waits for the answer any more: the words go back to where they were typed.
      else if (wrong) {
        const { body } = w
        if ('text' in body && !useDesk.getState().words[body.id]) write(body.id, body.text)
        lose({ id: body.id, name: w.name }, `${'text' in body ? 'Your problem' : 'Your decision'}: ${wrong}`)
      }
    }
    return n
  })
  line = work.catch(() => 0)
  return work
}
const refused = new Map<string, string>()
const asking = new Set<string>()
/** Keeps it here and sends it. '' when it is on the laptop or waits here, else why the laptop did not take it. */
async function deliver(body: Note, key = fresh()): Promise<string> {
  // An older decision about the same scan that was not sent yet is not worth sending.
  const l = stored<Waiting[]>(WAITING, waiting()).filter((w) => w.key === busy || !('verdict' in body) || !('verdict' in w.body) || w.body.id !== body.id)
  hold([...l, { key, made: Date.now(), name: now().rows.find((r) => r.id === body.id)?.name ?? body.id, body }])
  asking.add(key)
  await flush()
  // Nobody answers: what is on screen stays, and it is sent later.
  if (only(key)) void refresh()
  else await refresh()
  asking.delete(key)
  const wrong = refused.get(key) ?? ''
  refused.delete(key)
  return wrong
}
/** Is this still only here? */
export const only = (key: string) => waiting().some((w) => w.key === key)

// Not crypto.randomUUID: a browser gives that only to https and to this computer itself.
export const fresh = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(8, '0')}`
/** Sends a comment, once at a time. undefined: one is on its way already. kept: it waits on this device. */
export async function comment(body: Extract<Note, { text: string }>): Promise<{ wrong: string; kept?: boolean } | undefined> {
  const { id } = body
  if (useDesk.getState().sending[id]) return
  const busy = (on: boolean) => useDesk.setState((q) => ({ sending: { ...q.sending, [id]: on } }))
  busy(true)
  const key = fresh()
  const wrong = await deliver({ ...body, key }, key)
  busy(false)
  if (wrong) return { wrong }
  if (only(key)) return { wrong, kept: true }
  // Something else was sent meanwhile, and that answer is still to come.
  const list = () => now().rows.find((r) => r.id === id)?.comments ?? []
  if (!list().some((c) => c.key === key)) await refresh()
  const at = list().findIndex((c) => c.key === key)
  useDesk.setState({ last: at < 0 ? undefined : { id, n: list()[at].n, at: at + 1, spot: !!(body.spot || body.photo) } })
  return { wrong }
}
type Decided = Pick<Row, 'verdict' | 'group' | 'stale' | 'judged'>
const decidedAs = (r: Row, { verdict, group, stale, judged }: Decided): Row => ({ ...r, verdict, group, stale, judged })
/** What was decided before each decision made here, for "Undo": the last one at the end. */
const before = new Map<string, { now: Verdict; was: Decided }[]>()
/** Was the last decision about it made here, and is it still the one that holds? */
export const canTakeBack = (row: Row) => { const l = before.get(row.id)?.at(-1); return !!l && l.now === row.verdict }
/** Back to what was decided before, with the time it was decided; a decision from another day is taken away. */
export async function takeBack(row: Row): Promise<string> {
  const l = before.get(row.id) ?? []
  const last = l.pop()
  const was = last?.now === row.verdict ? last.was : undefined
  // Without one, it is about the version it was made for. The newest one may be another by now.
  const wrong = await judge(row, was?.verdict ?? '', was?.judged?.way ?? row.judged?.way ?? row.way, { ...was?.judged, was: was ?? null })
  if (wrong && last) l.push(last)
  return wrong
}
/** Shown at once. was: an older decision comes back (null: none), nothing to remember. same: only its reasons changed. at: when it was
 *  decided, if that was before now. */
export async function judge(row: Row, next: Row['verdict'], way: string, { how, reasons, was, same, at }: { how?: How; reasons?: Reason[]; was?: Decided | null; same?: boolean; at?: number } = {}): Promise<string> {
  const { id } = row
  const { verdict, group, stale, judged } = row
  if (was === undefined && !same) before.set(id, [...(before.get(id) ?? []), { now: next, was: { verdict, group, stale, judged } }])
  const body: Note = { id, way, verdict: next, ...(next === 'redo' && how && { how }), ...(next && reasons?.length && { reasons }), ...(next && at && { back: at }) }
  const put = (d: Decided) => tell((q) => ({ rows: q.rows.map((x) => (x.id === id ? decidedAs(x, d) : x)) }))
  const shown = was ?? as({ key: '', made: Date.now(), name: '', body })
  put(shown)
  const wrong = await deliver(body)
  // Not taken, and the list did not come: what was there before.
  if (wrong && now().rows.find((r) => r.id === id)?.judged === shown.judged) put(row)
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
export const named = (l?: Reason[]) => (l ?? []).map((r) => REASONS.find(([k]) => k === r)?.[1] ?? r)
/** A comment in one line: what was chosen, then the words. */
export const sayOf = (c: Pick<Comment, 'text' | 'reasons'>) => [named(c.reasons).join(', '), c.text].filter(Boolean).join(': ')
/** The reasons of all open comments of a place, each once. */
export const wrongs = (r?: Row) => [...new Set(openComments(r).flatMap((c) => named(c.reasons)))]

export const GROUPS: [Group, string, string][] = [
  ['look', 'Waiting for you', 'No decision yet, or made again since you decided.'],
  ['redo', 'Needs changes', 'Waiting for a better version. Phone scans will be cleaned or made again.'],
  ['keep', 'Accepted', 'You said "Keep": good enough to show.'],
  ['out', 'Left out', 'Not shown on the walk. One that is online stays there until the site is published again.'],
  ['later', 'Not trained yet', 'They appear under "Waiting for you" by themselves when they are ready.'],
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
  /** How far along the walk, in metres. */
  s: number
}
export const isLive = (p?: PlaceNode) => !!(p && (p.studio?.state ? p.studio.published : p.assets.length))
const TO: Record<How, string> = { clean: 'To clean up', train: 'To train again' }
/** What was decided about it, in a word or two. */
export const decidedLine = (r: Row) => (r.group === 'keep' ? 'Kept' : r.group === 'out' ? 'Left out' : r.group === 'redo' ? (r.judged?.how ? TO[r.judged.how] : r.phone ? 'To be cleaned or made again' : 'To redo') : 'No decision yet')
const why = (r: Row) => {
  if (r.stale) return `New version since you chose ${r.verdict === 'keep' ? 'Keep' : 'Redo'}`
  if (r.group === 'look') return r.phone ? 'No decision yet' : 'New, no decision yet'
  if (r.group === 'redo') return r.judged?.how ? [TO[r.judged.how], named(r.judged.reasons).join(', ').toLowerCase()].filter(Boolean).join(': ') : r.phone ? 'To be cleaned or made again' : 'Waiting for a better version'
  if (r.group === 'out') return 'You chose Leave out'
  return 'You chose Keep' + (r.judged?.way && r.judged.way !== r.way ? ` for "${wayName(r.judged.way)}"` : '')
}
/** Everything there is, in the order of the board. */
export function items(world: World, rows: Row[], later: Later[]): Item[] {
  const at = (id: string) => world.byId.get(id)?.s ?? 0
  const along = (a: { id: string }, b: { id: string }) => at(a.id) - at(b.id)
  const of = (row: Row): Item => ({ id: row.id, name: row.name, group: row.group, why: why(row), row, open: true, live: isLive(world.byId.get(row.id)) && !row.off, phone: !!row.phone, s: at(row.id) })
  const ofRow = rows.filter((r) => !r.phone).map(of)
  const known = new Set(rows.map((r) => r.id))
  const wait = later.map((p): Item => {
    const live = isLive(world.byId.get(p.id))
    return { id: p.id, name: p.name, group: 'later', why: (STAGE[p.state] ?? p.state) + (live ? ', an older one is on the site' : ''), open: live, live, phone: false, s: at(p.id) }
  })
  for (const p of later) known.add(p.id)
  // Without the laptop only the site's own places are known.
  // With it, one that it does not name was joined with another scan and will never come.
  const joined = (p: PlaceNode) => later.length > 0 && !phone(p.id) && !isLive(p)
  const rest = world.places.filter((p) => !known.has(p.id) && !joined(p)).map((p): Item => {
    const live = isLive(p)
    return { id: p.id, name: p.name, group: phone(p.id) ? 'phone' : 'later', why: phone(p.id) ? 'On the site' : live ? 'On the site' : 'Not trained yet', open: live, live, phone: phone(p.id), s: at(p.id) }
  })
  return [...ofRow, ...wait, ...rest.sort(along), ...rows.filter((r) => r.phone).sort(along).map(of)]
}
/** One that stands in no list, because it has no splat of its own and never will: still there for whoever has its address. */
export const lone = (p: PlaceNode): Item => ({ id: p.id, name: p.name, group: 'later', why: 'Has no splat of its own', open: false, live: false, phone: phone(p.id), s: p.s })
/** There is nothing to load: no version was trained, and none is on the site. Only known once the laptop has answered. */
export const useNone = (id?: string) => useStudio((s) => s.rows.length > 0 && !!id && !s.rows.find((r) => r.id === id)?.ways.length && !here()?.splat)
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

/** Something was changed and not saved yet. */
export const differs = (saved?: Entry, draft?: Entry) => !!draft && !equal(saved ?? {}, draft)
export const useChanged = (id?: string) => useStudio((q) => !!id && differs(q.saved[id], q.drafts[id]))
