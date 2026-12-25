import { create } from 'zustand'
import type { Change, Entry } from '../api'
import { equal } from '../desk'
import { rejoin } from '../settings'
import { now } from '../state'
import { chosen, draft, restore, undo as fresh } from '../world'
import { is } from './store'

// Undo and redo for the settings of each place. One drag or one push of a slider is one step.

export type Part = Omit<Change, 'id'>
/** Before and after. Only what differs is taken back, on top of what is there then: another device may have saved something. */
interface Step {
  was: Entry
  is: Entry
}
interface Steps {
  past: Step[]
  next: Step[]
}
const all = new Map<string, Steps>()
const of = (id: string) => all.get(id) ?? all.set(id, { past: [], next: [] }).get(id)!
/** How many steps there are for the open place. */
export const useSteps = create(() => ({ back: 0, on: 0 }))
export function count(id = now().id) {
  const s = id ? of(id) : undefined
  const [back, on] = [s?.past.length ?? 0, s?.next.length ?? 0]
  const was = useSteps.getState()
  if (was.back !== back || was.on !== on) useSteps.setState({ back, on })
}

let last = { id: '', tag: '', at: 0 }
/** Changes a setting. The same `tag` again within a second belongs to the same step. */
export function change(id: string, part: Part, tag = '') {
  const was = chosen(id)
  draft(id, part)
  if (equal(was, chosen(id))) return
  const t = performance.now()
  if (!tag || last.id !== id || last.tag !== tag || t - last.at > 1000) push(id, was)
  last = { id, tag, at: t }
}
function push(id: string, was: Entry) {
  const s = of(id)
  s.past.push({ was, is: chosen(id) })
  if (s.past.length > 80) s.past.shift()
  s.next = []
  count()
}
function go(id: string, from: 'past' | 'next', to: 'past' | 'next') {
  const s = of(id)
  // In the middle of a drag there is nothing yet to take back.
  if (is().dragging) return false
  const e = s[from].pop()
  if (!e) return false
  s[to].push(e)
  const [a, b] = from === 'past' ? [e.is, e.was] : [e.was, e.is]
  restore(id, rejoin(chosen(id), a, b) as Entry)
  last.id = ''
  count()
  return true
}
export const undo = (id = now().id) => !!id && go(id, 'past', 'next')
export const redo = (id = now().id) => !!id && go(id, 'next', 'past')

/** Back to what is saved, in one step that can be undone as well. */
export function drop(id: string) {
  const was = chosen(id)
  fresh(id)
  if (!equal(was, chosen(id))) push(id, was)
  last.id = ''
}

/** A drag: live while it lasts, one step when it ends, nothing at all when it is broken off. */
export function gesture(id: string) {
  const was = chosen(id)
  return {
    set: (part: Part) => draft(id, part),
    end() {
      if (!equal(was, chosen(id))) push(id, was)
      last.id = ''
    },
    cancel: () => restore(id, was),
  }
}
