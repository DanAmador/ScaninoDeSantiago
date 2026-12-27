import { create } from 'zustand'
import { API, type Entry, type How, type Opinions, type Reason } from '../api'
import { type Item, because, canTakeBack, choices, differs, judge, takeBack, useDesk } from '../desk'
import { now, tell, useStudio } from '../state'
import { useVersions } from '../versions'
import { get } from '../../store'
import { ONLINE, arrived, open, save, unsave, useWork } from '../world'

// Going through all splats, one after the other. What is done and what is left follows from the decisions on the laptop, so one
// can go on at any time and on any device. Only how one likes to work is kept here.

/** look: those without a decision. redo: those that wait for a better version. all: every one. */
export type Which = 'look' | 'redo' | 'all'
export type What = 'keep' | How | 'out'
export const WHAT: Record<What, { name: string; key: string; tip: string; done: string }> = {
  keep: { name: 'Keep', key: 'K', tip: 'Good enough to show', done: 'Kept' },
  clean: { name: 'Clean up', key: 'C', tip: 'Keep this splat, but remove floaters, cut it or correct its colours', done: 'To clean up' },
  train: { name: 'Train again', key: 'T', tip: 'Make a new splat from the same pictures', done: 'To train again' },
  out: { name: 'Leave out', key: 'L', tip: 'Not shown on the walk', done: 'Left out' },
}
interface Queue {
  on: boolean
  which: Which
  /** After a decision it goes on by itself. */
  auto: boolean
  /** Claude's first look is always shown. Off, so that it does not steer. */
  opinion: boolean
  /** Those to redo, as they were at the start: a new decision must not take one out of the row. */
  ids: string[]
  /** The last decision, for "Undo". */
  last?: { id: string; name: string; what: What; at: number; /** The version that was kept, where there was a choice. */ way?: string }
  /** Something to say for a moment. */
  said: string
  /** The list of all decisions is open. */
  list: boolean
}
const KEY = 'camino-studio-review'
const kept = (): Partial<Queue> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
export const useQueue = create<Queue>(() => ({ on: false, which: 'look', auto: true, opinion: false, ids: [], ...kept(), said: '', list: false }))
const set = useQueue.setState
const is = useQueue.getState
useQueue.subscribe(({ on, which, auto, opinion, ids }) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ on, which, auto, opinion, ids }))
  } catch {
    // Without it, the review starts with the usual settings next time.
  }
})
// Gone on with after a break: again with what the sphere keeps, see begin().
if (is().on && now().only === undefined) tell({ only: true })
let quiet = 0
export function say(said: string) {
  clearTimeout(quiet)
  set({ said })
  quiet = window.setTimeout(() => set({ said: '' }), 5000)
}

/** Everything there is something to decide about, in the order of the walk. */
export const walk = (all: Item[]) => all.filter((q) => q.row && q.open).sort((a, b) => a.s - b.s)
export const row = (l: Item[], { which, ids } = is()) => (which === 'redo' ? l.filter((q) => ids.includes(q.id) || q.group === 'redo') : l)
/** The one after this. Those without a decision that were passed over come again at the end. */
export function after(l: Item[], id?: string): Item | undefined {
  const own = row(l)
  const i = own.findIndex((q) => q.id === id)
  const { which } = is()
  if (which !== 'look') return own[i + 1]
  return [...own.slice(i + 1), ...own.slice(0, Math.max(0, i))].find((q) => q.group === 'look')
}
const HALF_DAY = 12 * 3600
/** Where to begin: after the one that was decided last, on whichever device, if that was not long ago. */
export function begin(l: Item[], which: Which) {
  set({ which, on: true, last: undefined, ids: which === 'redo' ? l.filter((q) => q.group === 'redo').map((q) => q.id) : [] })
  been.length = 0
  // What the sphere keeps is what there is to decide about.
  tell({ only: true })
  const own = row(l)
  const late = own.reduce<Item | undefined>((a, q) => ((q.row!.judged?.at ?? 0) > (a?.row!.judged?.at ?? Date.now() / 1000 - HALF_DAY) ? q : a), undefined)
  // Those to redo are few, and have all been decided about: they are looked at from the first.
  const to = which !== 'redo' && late ? after(l, late.id) : which === 'look' ? own.find((q) => q.group === 'look') : own[0]
  const go = to ?? own.find((q) => which !== 'look' || q.group === 'look')
  if (go) void open(go.id)
  else set({ list: true })
}
export const stop = () => set({ on: false, last: undefined })

/** The ones that were on screen before, for "Previous". */
const been: string[] = []
/** The ones that were decided about here, for "Undo", also more than once. */
const made: string[] = []
/** The settings that "Keep and save" wrote over, and what it wrote. Kept on this device, so that "Undo" works after a reload too. */
type Wrote = Record<string, { was: Entry; is: Entry }>
const WROTE = 'camino-studio-wrote'
const wrote = (): Wrote => {
  try {
    return JSON.parse(localStorage.getItem(WROTE) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
function hold(id: string, w?: Wrote[string]) {
  const { [id]: old, ...rest } = wrote()
  try {
    // Kept twice: back to before the first time.
    localStorage.setItem(WROTE, JSON.stringify(w ? { ...rest, [id]: { was: old?.was ?? w.was, is: w.is } } : rest))
  } catch {
    // Without it, "Undo" takes back the decision alone.
  }
}
/** What is being written down now: "Undo" waits for it. */
const writing = new Map<string, Promise<unknown>>()
let since = 0
let step = false
useStudio.subscribe((a, b) => {
  if (a.id === b.id) return
  since = performance.now()
  if (b.id && !step) been.push(b.id)
})
export function go(l: Item[], d: 1 | -1) {
  const { id } = now()
  if (d > 0) {
    const to = after(l, id)
    return to ? void open(to.id) : set({ list: true })
  }
  const own = row(l)
  const to = been.pop() ?? own[own.findIndex((q) => q.id === id) - 1]?.id
  if (!to || to === id) return say('This is the first one.')
  step = true
  void open(to)
  step = false
}

/** Nobody can judge what is not there. '' when it is. */
export function unseen(id: string): string {
  const { failed, loading, ready } = get()
  const { line, trouble } = useWork.getState()
  if (failed[id] || trouble) return 'This splat did not load. Try again, or go on with N.'
  return !ready || line || !((loading[id] ?? 0) >= 1) ? 'Wait until the splat is there.' : ''
}
/** A decision about the splat on screen. Nothing is sent if it is what was decided already. */
export function decide(l: Item[], item: Item, what: What, pressed: number) {
  const r = item.row!
  const way = now().way ?? (item.phone ? ONLINE : undefined)
  // The second half of a double press is not meant for the next one, which nobody has seen yet. It may be heard late, while the page
  // was busy with the next one, so what counts is when it was pressed.
  if (pressed < Math.max(since + 700, arrived() + 400)) return
  if (!way) return say('This is the one online. Choose another version to decide about it.')
  const none = unseen(item.id)
  if (none) return say(none)
  const { coming } = useVersions.getState()
  if (coming && coming !== way) return say('Another version is on its way.')
  if (what === 'train' && r.again === false) return say('Its recording is not on this computer, so it cannot be trained again. "Clean up" is possible.')
  const how = what === 'clean' || what === 'train' ? what : undefined
  const verdict = how ? 'redo' : (what as 'keep' | 'out')
  const reasons = useDesk.getState().why[item.id] ?? (r.group === 'look' ? [] : r.judged?.reasons)
  const same = r.group === verdict && r.judged?.how === how && r.judged?.way === way
  // Keeping it means as it is on screen: with the sphere, the path and all else that was changed.
  const { saved, drafts } = now()
  const dirty = what === 'keep' && differs(saved[item.id], drafts[item.id])
  if (!same || dirty) {
    useDesk.setState({ last: undefined })
    const was = saved[item.id] ?? {}
    // Another decision about it, and what was kept before has nothing to do with it any more.
    if (!same) hold(item.id)
    const work = Promise.all([same ? '' : judge(r, verdict, way, { how, reasons }), dirty ? save(item.id) : '']).then(([a, b]) => {
      if (dirty && !b) hold(item.id, { was, is: now().saved[item.id] ?? {} })
      complain(item, a ? WHAT[what].name : 'Your changed settings', [a, a && b && 'The changed settings:', b].filter(Boolean).join(' '))
      if (dirty && !a && !b) say(`${item.name}: ${WHAT[what].done.toLowerCase()}, and your changed settings are saved`)
    })
    writing.set(item.id, work)
    void work.finally(() => writing.get(item.id) === work && writing.delete(item.id))
    if (!same) {
      because(item.id, [])
      made.push(item.id)
    }
    set({ last: { id: item.id, name: item.name, what, at: Date.now(), ...(what === 'keep' && choices(r).length > 1 && { way }) } })
  }
  if (is().on && is().auto) go(l, 1)
}
export const complain = (item: Pick<Item, 'id' | 'name'>, what: string, wrong: string) =>
  useDesk.setState(({ lost: { [item.id]: _, ...rest } }) => ({ lost: wrong ? { ...rest, [item.id]: { name: item.name, text: `${what}: ${wrong}` } } : rest }))
/** Takes back the last decision that was made here, and shows its splat again. id: the last one about this splat. */
export function undo(l: Item[], id?: string) {
  const at = id ? made.lastIndexOf(id) : made.length - 1
  const q = l.find((x) => x.id === (id ?? made[at]))
  if (at >= 0) made.splice(at, 1)
  // With the key only what was decided here, a moment ago. A decision from another day goes only if its own button was pressed.
  if (!q?.row || (!id && !canTakeBack(q.row))) return say('Nothing to undo.')
  const was = q.row.judged?.reasons ?? []
  void (async () => {
    await writing.get(q.id)
    const kept = q.row!.verdict === 'keep' ? wrote()[q.id] : undefined
    const taken = takeBack(now().rows.find((r) => r.id === q.id) ?? q.row!)
    if (now().rows.find((r) => r.id === q.id)?.group === 'look') because(q.id, was)
    const wrong = await taken
    const lost = kept && !wrong ? await unsave(q.id, kept.was, kept.is) : ''
    if (kept && !wrong && !lost) hold(q.id)
    complain(q, 'Undo', [wrong, lost && `The decision is taken back, but the settings you saved with it stay. ${lost}`].filter(Boolean).join(' '))
    if (wrong || lost) return
    if (kept) say('Taken back. What you changed is there again, not saved.')
    else if (q.row!.verdict === 'keep' && now().saved[q.id]?.scene) say('Decision taken back. The settings you saved stay.')
  })()
  set({ last: undefined })
  if (now().id !== q.id) void open(q.id)
}
/** Why: for the decision that comes, or for the one that was made. */
export function reason(item: Item, r: Reason) {
  const own = item.row!
  const flip = (x: Reason[] = []) => (x.includes(r) ? x.filter((y) => y !== r) : [...x, r])
  if (own.group === 'look') return because(item.id, flip(useDesk.getState().why[item.id]))
  const { way, how, reasons, at } = own.judged!
  void judge(own, own.verdict, way, { how, reasons: flip(reasons), same: true, at }).then((wrong) => complain(item, 'Reason', wrong))
}

// ---- Claude's first look
export const useOpinions = create<{ all?: Opinions; shown?: string }>(() => ({}))
let asked = 0
/** Only when somebody wants to see it. The list may still be growing, so it is asked for again after a while. */
export async function opinions() {
  if (Date.now() - asked < 60000) return
  asked = Date.now()
  try {
    const r = await fetch(API + 'opinions', { cache: 'no-store' })
    if (r.ok) useOpinions.setState({ all: await r.json() })
  } catch {
    asked = 0
  }
}
export function peek() {
  const { id } = now()
  useOpinions.setState((q) => ({ shown: q.shown === id ? undefined : id }))
  void opinions()
}
export const settings = (change: Partial<Pick<Queue, 'auto' | 'opinion' | 'list'>>) => set(change)
/** Back to the map. The review stays where it is and can be gone on with. */
export const pause = () => {
  stop()
  tell({ screen: 'board' })
}
