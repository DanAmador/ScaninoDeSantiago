import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { Choice } from '../Look'
import { usePocket } from '../handles/pocket'
import { ctx } from '../handles/look'
import { play as along } from '../handles/ride'
import * as run from '../handles/run'
import { is } from '../handles/store'
import { arm } from '../clean/shapes'
import { useClean } from '../clean/live'
import { site } from '../frame'
import { now, tell, useStudio } from '../state'
import { after } from '../world'
import './path.css'

// "Play the way in and out": the walk past this scan in full size, as visitors get it while they scroll. The film itself is made in
// handles/run.ts from the settings on screen, saved or not. Here are its controls, and the hand that scrolls it.

export const useWatch = create<{ on: boolean; /** Why it cannot be shown. */ said: string }>(() => ({ on: false, said: '' }))
const on = () => useWatch.getState().on
let kept: { shape: 'wide' | 'phone'; bare: boolean } | undefined
let quiet = 0
const say = (said: string) => {
  clearTimeout(quiet)
  useWatch.setState({ said })
  quiet = window.setTimeout(() => useWatch.setState({ said: '' }), 6000)
}

let begin = 0
export function watch() {
  if (on()) return stop()
  const c = ctx()
  const { camera, blind, bare, shape } = now()
  if (!c || blind || is().preview) return
  if (camera === 'photo') return say('Leave the photo first.')
  if (!run.possible()) {
    say('The walk does not stop at this scan, so only its path can be played.')
    if (is().key === 'path') along()
    return
  }
  if (useClean.getState().arming) arm()
  run.stop()
  kept = { shape, bare }
  goal = undefined
  tell({ bare: true, pointing: false })
  useWatch.setState({ on: true, said: '' })
  // Without the panel the picture is wider, and a wider picture has a way of its own: the film is made once it is.
  begin = window.setTimeout(() => {
    const c = ctx()
    if (c) run.start(c, true)
    if (!run.useRun.getState().on) { stop(); return say('Wait until the splat is there.') }
    tell({ guest: true })
  }, 160)
}
export function stop() {
  if (!on()) return
  clearTimeout(begin)
  useWatch.setState({ on: false })
  tell({ bare: kept?.bare ?? false, guest: false, shape: kept?.shape ?? 'wide' })
  kept = undefined
  run.stop()
}
// Something else ended it: another scan was opened, or the picture went away.
run.useRun.subscribe((a, b) => { if (b.on && !a.on && on()) stop() })
useStudio.subscribe((a, b) => { if (on() && (a.id !== b.id || a.screen !== b.screen)) stop() })

// ---- scrolling
let goal: number | undefined
/** As far as the same movement scrolls the walk itself, and gliding after the hand as there. */
function scroll(by: number) {
  const { t, playing } = run.useRun.getState()
  if (playing) run.scrub(t)
  goal = Math.min(run.scrolled(1e9), Math.max(run.scrolled(0), (goal ?? run.scrolled(run.useRun.getState().t)) + by))
}
after.add((dt) => {
  if (!on() || goal === undefined) return
  const { t } = run.useRun.getState()
  const u = run.scrolled(t)
  const to = u + (goal - u) * (1 - Math.exp(-dt * 7))
  if (Math.abs(goal - to) < 1) { run.scrub(run.momentOf(goal)); return void (goal = undefined) }
  run.scrub(run.momentOf(to))
})
const toggle = () => { goal = undefined; run.play() }
const scrub = (t: number) => { goal = undefined; run.scrub(t) }

// Heard before everything else, or Escape would only bring the panel back.
const typing = (e: KeyboardEvent) => e.repeat || e.altKey || e.ctrlKey || e.metaKey || !!(e.target as HTMLElement).closest?.('input:not([type=range]):not([type=checkbox]), textarea, select, dialog, [contenteditable]') || !!document.querySelector('dialog[open]')
addEventListener('keydown', (e) => {
  const q = now()
  if (q.screen !== 'place') return
  if (!on()) {
    if (e.key.toLowerCase() !== 'v' || typing(e) || q.pointing || q.mark?.box) return
    e.preventDefault()
    e.stopImmediatePropagation()
    return watch()
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const slider = (e.target as HTMLElement).closest?.('input[type=range]')
  if (e.key === 'Escape' || e.key.toLowerCase() === 'v') stop()
  else if (e.key === ' ') toggle()
  else if (!slider && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) scroll(700)
  else if (!slider && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) scroll(-700)
  else if (e.key === 'Home') scrub(0)
  else if (e.key === 'End') scrub(run.useRun.getState().total)
  // Tab and Enter work on the bar as usual. All else would decide about a scan nobody sees as a whole.
  else if (e.key === 'Tab' || e.key === 'Enter' || slider) return
  e.preventDefault()
  e.stopImmediatePropagation()
}, true)

/** The one big button. */
export function Go({ small }: { small?: boolean }) {
  const said = useWatch((q) => q.said)
  return (
    <>
      <button className={small ? 'watch-go' : 'go watch-go'} title='The whole way past this scan in full size, as visitors get it while scrolling (V)' onClick={watch}>
        <svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d='M6 3.5v13l10-6.5z' fill='currentColor' /></svg><span>Play the way in and out</span><kbd aria-hidden>V</kbd>
      </button>
      {!small && said && <p className='soft' role='status'>{said}</p>}
    </>
  )
}

/** Scans beside this one that are in the picture as they are here. Visitors may still have an older one there, which can lie elsewhere
 *  and lift the land, and with it the way of the camera, by some metres. */
const beside = () => [...(site.stage?.splats.live.values() ?? [])].filter((l) => l.place.id !== now().id && l.place.splat?.source === 'run' && l.fx.t.value > 0.02).map((l) => l.place.name)

export function Watch() {
  const playing = useWatch((q) => q.on)
  return playing ? <Screen /> : null
}
function Screen() {
  const { t, total, playing, speed, parts } = run.useRun()
  const shape = useStudio((q) => q.shape)
  const dirty = useStudio((q) => !!q.id && !!q.drafts[q.id])
  const pane = useRef<HTMLDivElement>(null)
  const small = matchMedia('(max-width: 800px)').matches
  usePocket(shape === 'phone' && !small)
  useEffect(() => {
    document.body.dataset.watch = 'true'
    const el = pane.current!
    let from: { id: number; y: number; moved: number } | undefined
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      // The same as on the walk (Scene.tsx).
      if (!e.ctrlKey) scroll((Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 33 : 1) * 7)
    }
    const down = (e: PointerEvent) => { el.setPointerCapture(e.pointerId); from ??= { id: e.pointerId, y: e.clientY, moved: 0 } }
    const move = (e: PointerEvent) => {
      if (from?.id !== e.pointerId) return
      const d = from.y - e.clientY
      from.y = e.clientY
      from.moved += Math.abs(d)
      if (from.moved > 5) scroll(d * 9)
    }
    const up = (e: PointerEvent) => {
      if (from?.id !== e.pointerId) return
      if (e.type === 'pointerup' && from.moved < 5) toggle()
      from = undefined
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => void delete document.body.dataset.watch
  }, [])
  const mark = parts.slice(1)
  const others = beside()
  return (
    <>
      <div className='watch-pane' ref={pane} />
      <div className='bar film watch' role='group' aria-label='The way in and out, as visitors get it'>
        <button className='go' aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (space)' : 'Play (space)'} onClick={toggle}><svg viewBox='0 0 20 20' aria-hidden className='arrow'>{playing ? <path d='M7 4v12M13 4v12' /> : <path d='M6 3.5v13l10-6.5z' fill='currentColor' />}</svg></button>
        <div className='time'>
          <output>{run.part(t)}{dirty && <em>, with your unsaved changes</em>}</output>
          <span className='track'>
            <input type='range' aria-label='Moment' min={0} max={total} step={0.05} value={t} aria-valuetext={`${run.part(t)}, ${t.toFixed(0)} seconds`} style={{ '--at': `${(t / (total || 1)) * 100}%`, '--from': '0%' } as React.CSSProperties} onChange={(e) => scrub(+e.target.value)} />
            {mark.map((p) => <i key={p.t} style={{ left: `${(p.t / (total || 1)) * 100}%` }} title={p.name} />)}
          </span>
          <small>{t.toFixed(0)} of {total.toFixed(0)} s, scrolling moves it too</small>
        </div>
        <button className='speed' aria-label={`Speed ${speed} times, press to change`} title='Speed' onClick={() => run.useRun.setState({ speed: speed === 1 ? 2 : speed === 2 ? 4 : speed === 4 ? 0.5 : 1 })}>{speed === 0.5 ? '½' : speed}×</button>
        {!small && <Choice name='Screen' value={shape} options={[['wide', 'Computer'], ['phone', 'Phone']]} onChange={(v) => { const at = t / total; tell({ shape: v as 'wide' }); setTimeout(() => { again(at) }, 150) }} />}
        <button className='x' aria-label='Back to where you were' title='Back to where you were (Esc)' onClick={stop}>✕</button>
      </div>
      {others.length > 0 && <p className='watch-beside'>You see {others.join(' and ')} beside it as it is here. Online it may still be an older version.</p>}
    </>
  )
}
/** Another shape of screen has a way of its own: the film is made anew, and goes on at the same share of it. */
function again(share: number) {
  const c = ctx()
  if (!on() || !c) return
  const { playing } = run.useRun.getState()
  run.reel(c)
  scrub(share * run.useRun.getState().total)
  if (playing) run.play()
}
