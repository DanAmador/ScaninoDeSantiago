import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../../store'
import { here } from '../frame'
import { useHandles } from '../handles/store'
import { ctx } from '../handles/look'
import { useRide } from '../handles/ride'
import { useRun } from '../handles/run'
import { cutTo, offered } from '../handles/sphere'
import { now, useStudio } from '../state'
import './opening'
import { frame, open, play, slide, swap, usePeek } from './second'
import { ends } from './visit'
import './path.css'

const typing = (e: KeyboardEvent) => e.repeat || e.altKey || e.ctrlKey || e.metaKey || !!(e.target as HTMLElement).closest?.('input:not([type=range]):not([type=checkbox]), textarea, select, dialog, [contenteditable]') || !!document.querySelector('dialog[open]')
export const flip = () => { const { shut, big } = usePeek.getState(); if (big) swap(false); usePeek.setState({ shut: !shut }) }
// Heard before the handles hear them. Escape first gives the big picture back; for the handles it would close the path.
addEventListener('keydown', (e) => {
  if (typing(e) || !open() || useRide.getState().on || now().mark?.box) return
  const k = e.key.toLowerCase()
  if (e.key === 'Escape' && usePeek.getState().big && !useHandles.getState().dragging) swap(false)
  else if (k === 'i') flip()
  else if (k === 'x') { if (usePeek.getState().shut) usePeek.setState({ shut: false }); swap() }
  else return
  e.preventDefault()
  e.stopImmediatePropagation()
}, true)

/** A window of its own in the big picture, for as long as a scan is open. */
export function Peek() {
  const on = useStudio((s) => open(s))
  useHandles((q) => `${q.hidden}${q.preview}`)
  useRun((q) => q.on)
  const riding = useRide((q) => q.on)
  const shut = usePeek((q) => q.shut)
  if (!on || !open() || riding) return null
  if (shut) return <Shut />
  return <Small />
}
function Shut() {
  return <button className='peek-open' style={{ '--over': `${useTop()}px` } as CSSProperties} title='What visitors see, from the walk to the way out (I)' onClick={flip}>What visitors see<kbd aria-hidden>I</kbd></button>
}
/** Pixels that stay free around it, see path.css: left and right, below. Above it is the row of buttons, however many lines that has. */
const [SIDE, UNDER] = [14, 14]
/** Where the buttons above end, in pixels of the picture. */
function useTop() {
  const [top, set] = useState(0)
  const bare = useStudio((s) => s.bare)
  useLayoutEffect(() => {
    const el = document.querySelector('.tools')
    const measure = () => {
      const from = document.querySelector('.picture')?.getBoundingClientRect().top ?? 0
      set(Math.max(0, ...[...(el?.children ?? [])].map((c) => c.getBoundingClientRect()).filter((r) => r.width).map((r) => Math.round(r.bottom - from))))
    }
    measure()
    if (!el) return
    const look = new ResizeObserver(measure)
    look.observe(el)
    // A button that comes or goes does not always change the size of the row.
    const list = new MutationObserver(measure)
    list.observe(el, { childList: true, subtree: true })
    return () => { look.disconnect(); list.disconnect() }
  }, [bare])
  return Math.max(68, top + 8)
}
/** What stands in the window until its own first picture is there. */
function useWait() {
  const id = useStudio((s) => s.id)
  const there = usePeek((q) => !!q.of && q.of === id)
  const none = useStudio((s) => { const row = s.rows.find((r) => r.id === id); return s.rows.length > 0 && !row?.ways.length && !here()?.splat })
  const failed = useStore((q) => !!q.failed[id ?? ''])
  return there ? undefined : none ? 'No splat yet' : failed ? 'Not loaded' : 'Loading'
}
const between = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const SPEEDS = [1, 2, 4, 0.5]
/** The moment as the page needs it: while it plays in steps of about a pixel, or the page would be laid out anew for every picture. */
const useMoment = () => usePeek((q) => (q.playing ? Math.round(q.t * 100) / 100 : q.t))
const partOf = (q: { t: number }) => (q.t < 0 ? 'Way in' : q.t > 1 ? 'Way out' : 'Path')

function Small() {
  const [tall, big, x, y, wide, part] = [usePeek((q) => q.tall), usePeek((q) => q.big), usePeek((q) => q.x), usePeek((q) => q.y), usePeek((q) => q.wide), usePeek(partOf)]
  const root = useRef<HTMLElement>(null)
  const over = useTop()
  const wait = useWait()
  const el = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    frame(el.current)
    document.body.dataset.peek = 'true'
    return () => { frame(null); delete document.body.dataset.peek }
  }, [])
  // Moved by its upper edge or by the picture itself, made larger at its corner. On phones it stays where it is.
  const hand = useRef<{ id: number; x: number; y: number; left: number; top: number; w: number; h: number; W: number; H: number; size: boolean; moved: boolean }>(undefined)
  const down = (e: PointerEvent, size = false) => {
    if (e.button || (e.target as Element).closest('button:not(.view, .corner)') || matchMedia('(max-width: 800px)').matches) return
    const [a, b] = [root.current!.getBoundingClientRect(), root.current!.parentElement!.getBoundingClientRect()]
    hand.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: a.left - b.left, top: a.top - b.top, w: a.width, h: a.height, W: b.width, H: b.height, size, moved: false }
    // A quick hand is off the corner before the first move is heard.
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  const at = (left: number, top: number, w: number, h: number, W: number, H: number) => ({ x: between((left - SIDE) / Math.max(1, W - w - 2 * SIDE)), y: between((top - over) / Math.max(1, H - h - over - UNDER)) })
  const move = (e: PointerEvent) => {
    const q = hand.current
    if (q?.id !== e.pointerId) return
    const [dx, dy] = [e.clientX - q.x, e.clientY - q.y]
    if (!q.moved) {
      if (Math.hypot(dx, dy) < 5) return
      q.moved = true
    }
    if (!q.size) return usePeek.setState(at(q.left + dx, q.top + dy, q.w, q.h, q.W, q.H))
    const w = between(q.w + dx, tall && !big ? 150 : 250, Math.min(q.W * 0.75, q.W - q.left - SIDE))
    // Its upper left corner stays. The picture grows with it, the rows above and below do not.
    usePeek.setState({ wide: w / q.W / (tall && !big ? 0.55 : 1), ...at(q.left, q.top, w, q.h + (w - q.w) * (tall && !big ? 1 / 0.46 : 1 / 1.6), q.W, q.H) })
  }
  const up = () => { const q = hand.current; setTimeout(() => { if (hand.current === q) hand.current = undefined }) }
  const hold = { onPointerDown: (e: PointerEvent) => down(e), onPointerMove: move, onPointerUp: up, onPointerCancel: up }
  const other = big ? 'Back to the scan from outside in the big picture' : 'Play it in the big picture'
  return (
    <section ref={root} className={`peek${tall && !big ? ' tall' : ''}`} aria-label={big ? 'From outside' : 'What visitors see'} style={{ '--x': x, '--y': y, '--wide': wide, '--over': `${over}px` } as CSSProperties}>
      <header {...hold}>
        <strong>{big ? 'From outside' : 'What visitors see'}</strong><small>{part}</small>
        <button className='x' aria-label='Close this window' title='Close this window (I)' onClick={flip}>✕</button>
      </header>
      <button className='view' aria-label={other} title={`${other} (X)`} {...hold} onClick={() => { if (!hand.current?.moved) swap() }}>
        <canvas ref={el} />
        {wait && <em role='status'>{wait}</em>}
      </button>
      <Along />
      <div className='row'>
        <button className='turn-over' title={`${other} (X)`} onClick={() => swap()}><svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d='M3 7h12M12 3.5L15.5 7 12 10.5M17 13H5M8 9.5L4.5 13 8 16.5' /></svg><span>Swap</span><kbd aria-hidden>X</kbd></button>
        <button className='shape-of' aria-label={`As on a ${tall ? 'phone' : 'computer'}, press to change`} title={tall ? 'As on a phone. Press for a computer' : 'As on a computer. Press for a phone'} onClick={() => { const { big } = usePeek.getState(); if (big) swap(false); usePeek.setState({ tall: !tall }); if (big) swap(true) }}>
          <svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d={tall ? 'M6 2.5h8v15H6zM9 15h2' : 'M2.5 4h15v9.5h-15zM7 17h6M10 13.5V17'} /></svg><span>{tall ? 'Phone' : 'Computer'}</span>
        </button>
        <Cut />
      </div>
      <i className='corner' aria-hidden {...hold} onPointerDown={(e) => down(e, true)} />
    </section>
  )
}
/** On phones the button for it stands here: under the upper bar it would lie on the small picture. */
function Cut() {
  const on = useStudio((s) => offered(s.id))
  return on ? <button className='go cut' aria-label='Cut to this sphere' title='Cut to this sphere' onClick={() => { const c = ctx(); if (c) cutTo(c) }}>Cut</button> : null
}
/** The slider of the visit, Play and the speed. It moves the small picture and the camera on the line; the big picture stays where it is. */
export function Along({ card }: { card?: boolean }) {
  const [t, playing, shut, speed] = [useMoment(), usePeek((q) => q.playing), usePeek((q) => q.shut), usePeek((q) => q.speed)]
  const [from, end] = ends()
  const at = (between(t, from, end) - from) / (end - from)
  const share = (v: number) => `${((v - from) / (end - from)) * 100}%`
  const was = useRef(false)
  return (
    <div className={`ride${card && !shut ? ' twice' : ''}`} role='group' aria-label='The visit: way in, path, way out'>
      <button className='start' aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={play}><svg viewBox='0 0 20 20' aria-hidden>{playing ? <path d='M7 4v12M13 4v12' /> : <path d='M6 3.5v13l10-6.5z' fill='currentColor' />}</svg></button>
      <span className='track'>
        <input type='range' aria-label='Moment of the visit' min={from * 1000} max={end * 1000} value={between(t, from, end) * 1000} aria-valuetext={t < 0 ? 'Way in' : t > 1 ? 'Way out' : `${Math.round(t * 100)}% of the path`}
          // Held, it stands still. Let go of, it plays on from there if it played before.
          onPointerDown={() => { was.current = playing }} onPointerUp={() => { if (was.current) usePeek.setState({ playing: true }); was.current = false }}
          onChange={(e) => slide(+e.target.value / 1000)} style={{ '--at': `${at * 100}%`, '--from': '0%' } as CSSProperties} />
        {from < 0 && <><i style={{ left: share(0) }} title='In' /><i style={{ left: share(1) }} title='Out' /></>}
      </span>
      <button className='speed' aria-label={`Speed ${speed} times, press to change`} title='Speed' onClick={() => usePeek.setState({ speed: SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] })}>{speed === 0.5 ? '½' : speed}×</button>
    </div>
  )
}

