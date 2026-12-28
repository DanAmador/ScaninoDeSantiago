import { type Spot, type World, dayOf, locate } from '../journey'
import { get, set, useStore } from '../store'
import { api, rigRef } from '../world/Scene'
import { titled } from './words'

/** Keeps the address in step with the walk: #place-id in a scan, #stage-id on the way, nothing over the
 *  whole route. Walking only rewrites the current entry. The browser's back button gets a new one for four
 *  things: setting off from the whole route, looking closely at a scan, opening the days, and choosing something there. */

interface Entry {
  /** How many entries lie between this one and the whole route. -1: arrived by a link, there is none. */
  n: number
  /** Where on the walk this was, in route metres. */
  s?: number
  days?: boolean
  /** Looking closely at the scan of the address: back leads beside it. */
  close?: boolean
}
let n = 0
/** The current entry belongs to the open days panel. */
let days = false
/** The current entry belongs to a close look. */
let close = false
/** On the way back through the history; the answer comes as a popstate. */
let leaving = false
let quiet = 0

const TITLE = document.title
/** These two belong to count.ts. */
const COUNT = /^#(dont-)?count$/
const shown = () => location.hash.slice(1)
const url = (h: string) => (h ? '#' + h : location.pathname + location.search)
const entry = (): Entry => ({ n, s: rigRef.current?.s, ...(close && { close }) })

function wanted(world: World) {
  const { mode, active, stage, visit, above } = get()
  if (mode === 'overview') return ''
  // Down in its first room that has an address of its own.
  if (mode === 'path' && above) return above
  // Where a day begins beside the last scan of the day before, the address is the day: that scan's own would lead back into the other.
  const at = active ? world.byId.get(active) : undefined
  if (active && (mode !== 'path' || !at || dayOf(world, at) === stage)) return active
  // Away from the path the last address stays.
  return mode === 'free' && shown() ? shown() : visit?.back ? visit.id! : world.route.stages[stage].id
}

const settle = (world: World) => {
  clearTimeout(quiet)
  quiet = window.setTimeout(() => write(world), 250)
}
function write(world: World) {
  if (leaving || get().stagesOpen) return
  // Until the world stands, the address says where to go, not where you are.
  if (!rigRef.current?.running) return settle(world)
  const h = wanted(world)
  const place = world.byId.get(h)
  const name = place ? titled(place) : world.buildings.find((b) => b.id === h)?.name
  document.title = name ? `${name}, ${world.journey.title}` : TITLE
  if (days) {
    // Something was chosen in the days panel: its entry becomes the new place.
    days = false
    n = h ? n : 0
    return history.replaceState(entry(), '', url(h))
  }
  if (h === shown()) return
  if (!h && n > 0) {
    leaving = true
    return history.go(-n)
  }
  if (h && !shown()) {
    n = 1
    return history.pushState(entry(), '', url(h))
  }
  if (!h) n = 0
  history.replaceState(entry(), '', url(h))
}

export function openDays() {
  if (get().stagesOpen) return
  const h = shown()
  history.replaceState(entry(), '', url(h))
  if (n >= 0) n++
  days = true
  history.pushState({ n, days } satisfies Entry, '', url(h))
  set({ stagesOpen: true })
}
export function closeDays() {
  if (days && !leaving) {
    leaving = true
    history.back()
  } else set({ stagesOpen: false })
}

let hush = 0
export function say(notice: string) {
  clearTimeout(hush)
  set({ notice })
  hush = window.setTimeout(() => set({ notice: undefined }), 6000)
}
export const LOST = 'That stop is not on this walk.'

/** Goes where a spot says. */
function go({ place, s, day, visit, house }: Spot) {
  if (visit) rigRef.current?.toVisit(visit)
  else if (place && house) rigRef.current?.toHouse(place)
  else if (place) api.visit(place)
  else if (day !== undefined) rigRef.current?.toDay(day)
  else rigRef.current?.jump(s!)
}

export function followAddress(world: World) {
  const old = history.state as Entry | null
  /** Reloaded during a close look: it is taken up again once everything stands. */
  let again = old?.close ? world.byId.get(shown()) : undefined
  close = !!again
  /** Coming closer is an entry of its own, and leaving takes it away again, whichever button did it. */
  const step = (a: string, b: string) => {
    if (a === b || leaving) return
    if (a === 'place' && !close) {
      if (n >= 0) n++
      close = true
      history.pushState(entry(), '', url(shown()))
    } else if (b === 'place' && close && !again) {
      // Something was chosen in the days: their entry takes over, and back leads to the close look.
      if (days) return void (close = false)
      leaving = true
      history.back()
    }
  }
  n = old?.n ?? (shown() ? -1 : 0)
  if (shown() && !locate(world, shown())) {
    say(LOST)
    n = Math.max(0, n)
    history.replaceState({ n: 0 } satisfies Entry, '', url(''))
  } else {
    // Reloaded with the days open: they open again, so that every press of back still does something.
    days = !!old?.days
    history.replaceState({ n, s: old?.s, ...(days && { days }), ...(close && { close }) } satisfies Entry, '', url(shown()))
    if (days) set({ stagesOpen: true })
  }

  const pop = (e: PopStateEvent) => {
    if (COUNT.test(location.hash)) return
    const to = e.state as Entry | null
    const was = days
    const looked = close
    const ours = leaving
    leaving = false
    days = !!to?.days
    close = !!to?.close
    n = to?.n ?? (n < 0 ? -1 : n + 1)
    // Closing the days panel never moves you.
    if (was || days) {
      set({ stagesOpen: days })
      return days ? undefined : write(world)
    }
    set({ stagesOpen: false })
    const p = world.byId.get(shown())
    if (close && !looked && p?.splat) return rigRef.current?.explore(p)
    if (looked && !close) {
      if (get().mode === 'place') rigRef.current?.leave()
      return write(world)
    }
    if (shown() === wanted(world) && !(to?.s !== undefined && world.byId.get(shown()) === undefined)) return
    // Someone set off again before the way back was done: they win.
    if (!shown() && ours && get().mode !== 'overview') return write(world)
    if (!shown()) return void (get().mode !== 'overview' && rigRef.current?.toOverview())
    const at = locate(world, shown(), to?.s)
    if (at) go(at)
    else {
      say(LOST)
      history.replaceState(entry(), '', url(wanted(world)))
    }
  }
  // Once at rest, the exact metre is kept too, so that a reload or the back button returns to it.
  let rest = 0
  const keep = () => !days && !leaving && history.replaceState(entry(), '', url(shown()))
  const stop = useStore.subscribe((a, b) => {
    step(a.mode, b.mode)
    if (again && a.ready && a.mode === 'path' && a.active === again.id) {
      const p = again
      again = undefined
      setTimeout(() => get().mode === 'path' && get().active === p.id && rigRef.current?.explore(p), 1200)
    }
    if (a.mode !== b.mode || a.active !== b.active || a.stage !== b.stage || a.visit !== b.visit || a.above !== b.above || a.stagesOpen !== b.stagesOpen) settle(world)
    if (a.km === b.km) return
    clearTimeout(rest)
    rest = window.setTimeout(keep, 700)
  })
  settle(world)
  addEventListener('popstate', pop)
  return () => {
    stop()
    clearTimeout(quiet)
    clearTimeout(rest)
    removeEventListener('popstate', pop)
  }
}

/** The phone's own share sheet, or a copied link. Says what happened. */
export async function share(title: string, id: string) {
  const link = new URL(url(id), location.href).href
  if (matchMedia('(pointer: coarse)').matches && navigator.share) {
    try {
      return void (await navigator.share({ title, url: link }))
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(link)
    return say('Link copied')
  } catch {
    // Without https there is no clipboard, for example on a home network.
    const t = document.createElement('textarea')
    t.value = link
    t.style.cssText = 'position:fixed;opacity:0'
    const back = document.activeElement as HTMLElement | null
    document.body.append(t)
    t.select()
    const done = document.execCommand('copy')
    t.remove()
    back?.focus()
    say(done ? 'Link copied' : link)
  }
}
