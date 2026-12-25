import { get, set } from './store'
import type { Mark } from './world/way'

/** A device short of memory takes the picture away (a lost WebGL context) or stops the whole page. Either way
 *  the page starts afresh where the walk was, with less to draw. After three falls in a row it shows a still picture and
 *  waits for a press, so it can never fall over and over by itself. */
interface Note {
  /** Where on the walk, in a way that holds for every shape of screen. Missing on the overview. */
  at?: Mark
  /** The page was in the background: then it says nothing about what this phone can carry. */
  away: boolean
  /** When this happened before. */
  falls: number[]
}
const KEY = 'camino.at'
const read = (): Note | undefined => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') ?? undefined
  } catch {
    return
  }
}
const write = (n?: Note) => {
  try {
    if (n) sessionStorage.setItem(KEY, JSON.stringify(n))
    else sessionStorage.removeItem(KEY)
  } catch {
    return false // Some browsers refuse. Then the walk simply starts from the beginning.
  }
  return true
}

// The note is taken away when the page is left as usual, so finding one means that it was not.
const found = read()
const falls = (found?.falls ?? []).filter((t) => Date.now() - t < 1800000)
if (found && !found.away) falls.push(Date.now())
/** Draw less than usual, for as long as the last fall is less than half an hour ago. The studio is for judging scans, so there
 *  a single fall changes nothing yet. */
export const LIGHT = falls.length > (__STUDIO__ ? 1 : 0)
/** Where to go on. */
export const resumeAt = found?.at
/** Three falls within three minutes: that place itself may be the trouble. Nothing is drawn before somebody asks for it. */
export const REST = falls.filter((t) => Date.now() - t < 180000).length > 2
/** The browser took the picture away before, so if it gives none now that will pass. */
export const FELL = falls.length > 0
/** While nothing is drawn, loading the page again is no fall, and the place stays known. */
export const rest = () => write({ at, away: true, falls })
/** Forgets where the walk was and starts it anew. One more fall, and it rests again. */
export function afresh() {
  write({ away: true, falls: falls.slice(-2) })
  location.replace(location.pathname + location.search)
}

/** Does the browser give a picture right now? The one it was asked for goes back at once, there are only a few of them.
 *  After two crashes of its graphics part Chrome refuses for two minutes, unless the visitor loads the page again. */
export function drawable() {
  const gl = document.createElement('canvas').getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!gl
}

// Known from the start: the next fall may come before the walk stands.
let at: Mark | undefined = found?.at
let lost = false
let left = false
let last = 0
// Pages are hidden once more after they have been left.
const note = () => !left && !lost && write({ at, away: document.hidden, falls })
export function remember(to?: Mark) {
  const now = performance.now()
  if (!to === !at && now - last < 2000) return
  last = now
  if (to?.id === at?.id && to?.stay === at?.stay && to?.e === at?.e) return
  at = to
  note()
}

/** The picture is gone, or never came. The page loads again, which also gives back all its memory. */
export function fall() {
  if (lost) return
  lost = true
  // Without a note the falls cannot be counted, and reloading by itself might never end.
  const kept = write({ at, away: document.hidden, falls })
  set({ lost: kept ? 'soon' : 'ask' })
  // Not in the background, where the next picture would be taken away as well.
  const again = () => !document.hidden && get().lost === 'soon' && location.reload()
  setTimeout(again, 800)
  document.addEventListener('visibilitychange', again)
}

export function watch(canvas: HTMLCanvasElement) {
  const gone = (e: Event) => {
    e.preventDefault()
    fall()
  }
  const leave = () => {
    if (lost) return
    write()
    left = true
  }
  const back = () => {
    left = false
    note()
  }
  canvas.addEventListener('webglcontextlost', gone)
  document.addEventListener('visibilitychange', note)
  addEventListener('pagehide', leave)
  addEventListener('pageshow', back)
  note()
  return () => {
    canvas.removeEventListener('webglcontextlost', gone)
    document.removeEventListener('visibilitychange', note)
    removeEventListener('pagehide', leave)
    removeEventListener('pageshow', back)
  }
}
