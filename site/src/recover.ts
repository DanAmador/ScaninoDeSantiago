import { get, set } from './store'

/** A phone short of memory takes the picture away (a lost WebGL context) or stops the whole page. Either way
 *  the page starts afresh where the walk was, with less to draw. */
interface Note {
  /** Position on the walk, see Rig.u. Missing on the overview. */
  u?: number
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
const falls = (found?.falls ?? []).filter((t) => Date.now() - t < 180000)
if (found && !found.away) falls.push(Date.now())
/** Draw less than usual. */
export const LIGHT = falls.length > 0
/** Where to go on. After several falls in a row that place itself may be the trouble. */
export const resumeAt = falls.length < 3 ? found?.u : undefined

let u: number | undefined
let lost = false
let left = false
let last = 0
// Pages are hidden once more after they have been left.
const note = () => !left && write({ u, away: document.hidden && !lost, falls })
export function remember(at?: number) {
  const now = performance.now()
  if ((at === undefined) === (u === undefined) && now - last < 2000) return
  last = now
  if (u === at) return
  u = at
  note()
}

export function watch(canvas: HTMLCanvasElement) {
  const gone = (e: Event) => {
    e.preventDefault()
    if (lost) return
    lost = true
    // Without a note the falls cannot be counted, and reloading by itself might never end.
    const kept = write({ u, away: false, falls })
    set({ lost: kept && falls.length < 2 ? 'soon' : 'ask' })
    // Not in the background, where the next picture would be taken away as well.
    const again = () => !document.hidden && get().lost === 'soon' && location.reload()
    setTimeout(again, 800)
    document.addEventListener('visibilitychange', again)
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
