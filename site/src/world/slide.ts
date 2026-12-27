import type { Rig } from './rig'

/** Metres of walk for a pixel under the finger. */
const SWIPE = 9
/** Pixels from where it began after which a press is a drag: a hand is never quite still. */
export const slack = (e: PointerEvent) => (e.pointerType === 'touch' ? 12 : 8)

/** A finger that slides up or down walks, and the walk glides on a little: scrolling a page is the same. */
export class Slide {
  private v = 0
  private t = 0
  private y = 0
  on = false
  constructor(private rig: () => Rig | undefined) {}
  start(e: PointerEvent) {
    this.on = true
    this.v = 0
    this.t = 0
    this.y = e.clientY
  }
  move(e: PointerEvent) {
    const d = (this.y - e.clientY) * SWIPE
    this.y = e.clientY
    const v = d / Math.max(1, e.timeStamp - (this.t || e.timeStamp - 16))
    this.v = this.t ? this.v * 0.6 + v * 0.4 : v
    this.t = e.timeStamp
    this.rig()?.walk(d)
  }
  end(fling = true) {
    if (this.on && fling) this.rig()?.walk(this.v * 260)
    this.on = false
  }
}

/** Slides that begin on a button or a name walk as well; only a finger that hardly moved presses it. */
export function slides(rig: () => Rig | undefined, ready: () => boolean) {
  const slide = new Slide(rig)
  let at: { id: number; x: number; y: number } | undefined
  const down = (e: PointerEvent) => {
    const on = e.target as HTMLElement
    if (e.pointerType !== 'touch' || !ready() || !on.closest?.('.ui button, .labels button') || on.closest('dialog, details, .timeline')) return
    if (at) return void (at = undefined, slide.end(false))
    at = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  const move = (e: PointerEvent) => {
    if (e.pointerId !== at?.id) return
    if (slide.on) return slide.move(e)
    const [dx, dy] = [Math.abs(e.clientX - at.x), Math.abs(e.clientY - at.y)]
    if (Math.max(dx, dy) < slack(e)) return
    if (dx > dy) return void (at = undefined)
    rig()?.grip(true)
    // It may have begun on the button that lets the walk go by itself.
    rig()?.stop()
    slide.start(e)
  }
  const up = (e: PointerEvent) => {
    if (e.pointerId !== at?.id) return
    at = undefined
    if (!slide.on) return
    slide.end()
    rig()?.grip(false)
    hush = e.timeStamp
  }
  /** Some browsers still press the button where the finger ended. */
  let hush = -1e9
  const click = (e: MouseEvent) => {
    if (e.timeStamp - hush > 350) return
    hush = -1e9
    e.preventDefault()
    e.stopPropagation()
  }
  const all = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['click', click]] as [string, (e: Event) => void][]
  for (const [k, f] of all) addEventListener(k, f, true)
  return () => all.forEach(([k, f]) => removeEventListener(k, f, true))
}
