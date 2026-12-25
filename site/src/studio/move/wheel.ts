// A mouse wheel and two fingers on a trackpad arrive as the same event, and no browser says which it was. This finds out.

export interface Turned {
  deltaX: number
  deltaY: number
  deltaMode: number
  wheelDeltaY?: number
  ctrlKey: boolean
  shiftKey: boolean
  timeStamp: number
}
export type Device = 'pad' | 'wheel'
/** What was chosen under "How to move"; without a choice it is found out. */
export type Wish = Device | 'auto'

/** Looks at one event alone. undefined: it could be either. */
export function sign(e: Turned, safari: boolean): Device | undefined {
  if (e.deltaMode !== 0) return 'wheel'
  // Fingers never move quite straight.
  if (e.deltaX && e.deltaY) return 'pad'
  if (e.deltaX && !e.shiftKey) return 'pad'
  const y = Math.abs(e.deltaY)
  // Safari counts a notch in fractions, like 4.0002, and fingers in whole dots.
  if (safari) return y % 1 ? 'wheel' : y > 0 && y < 4 ? 'pad' : undefined
  const w = Math.abs(e.wheelDeltaY ?? 0)
  // Elsewhere a notch is always 120, whatever way it goes; for fingers it is three times the dots.
  if (w && w % 120 === 0 && Math.abs(w - 3 * y) > 1) return 'wheel'
  if (w && Math.abs(w - 3 * y) <= 1.5 && y < 40) return 'pad'
  return y > 0 && y < 12 ? 'pad' : undefined
}

export function teller(start: Device, safari: boolean) {
  let last = start
  let at = -1e9
  return (e: Turned): { device: Device; fresh: boolean } => {
    const fresh = e.timeStamp - at > 220
    at = e.timeStamp
    const s = sign(e, safari)
    // Within one movement only a clear sign of fingers changes the answer.
    if (s && (fresh || s === 'pad')) last = s
    return { device: last, fresh }
  }
}
/** Notches of a mouse wheel, forwards below zero. */
export function notches(e: Turned) {
  const n = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaMode === 2 ? e.deltaY : e.wheelDeltaY ? -e.wheelDeltaY / 120 : e.deltaY / 100
  return Math.max(-3, Math.min(3, n || (e.shiftKey ? e.deltaX / 100 : 0)))
}
