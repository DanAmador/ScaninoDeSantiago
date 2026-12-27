import { useEffect, useRef } from 'react'
import { home, toVisitor } from '../camera'
import { last } from '../move/move'
import { now, tell, useStudio } from '../state'
import { Choice } from '../Look'
import { holding } from './Settings'
import { redo, undo, useSteps } from './history'
import { ctx } from './look'
import * as run from './run'
import { middle } from './look'
import { isPart, targetOf } from './parts'
import { dotOf } from './partKinds'
import { letter } from './targets'
import { usePocket } from './pocket'
import { end, useRide } from './ride'
import { Arming } from '../clean/Clean'
import { useClean } from '../clean/live'
import { cuts } from '../world'
import { onlyIn } from './sphere'
import { arm } from '../clean/shapes'
import { Go } from '../path/Watch'
import { board, cancel } from './stage'
import { before, choose, hide, is, open, part, put, useHandles } from './store'
import './handles.css'

/** What lies over the picture for the settings: their names and handles, and one bar with what one does with them. */
export function Hands() {
  const root = useRef<HTMLDivElement>(null)
  const { bare, raw, camera } = useStudio()
  const preview = useHandles((q) => q.preview)
  const on = run.useRun((q) => q.on)
  const riding = useRide((q) => q.on)
  const key = useHandles((q) => q.key)
  useEffect(() => {
    board(root.current)
    addEventListener('keydown', keys, true)
    return () => {
      board(null)
      run.stop()
      leave()
      removeEventListener('keydown', keys, true)
    }
  }, [])
  // The panel was brought back in another way: then the preview is over too.
  useEffect(() => { if (!bare && preview) leave() }, [bare, preview])
  return (
    <>
      <div className='hands' ref={root} />
      {!bare && !raw && !on && camera !== 'photo' && <Arming />}
      {!bare && !raw && !on && !riding && camera !== 'photo' && key === 'path' && <Placing />}
      {!bare && !raw && !on && !riding && camera === 'free' && (key === 'me' || key === 'water') && <Cross />}
      {preview ? <Preview /> : bare || camera === 'photo' ? null : on ? <Film /> : (!raw || key === 'sphere') && <Bar />}
    </>
  )
}

/** Where "here" is: the middle of what is free of the picture. */
const Cross = () => <i className='cross' aria-hidden ref={(e) => { if (e) e.style.top = `${((1 - middle().y) / 2) * 100}%` }} />

/** The next press on the scan is for a target. It can be dragged as well meanwhile. */
function Placing() {
  const placing = useHandles((q) => q.placing)
  const note = useHandles((q) => q.note)
  useHandles((q) => q.dot)
  useStudio((q) => (q.id ? q.drafts[q.id] : undefined))
  useEffect(() => {
    document.body.classList.toggle('placing', !!placing)
    return () => document.body.classList.remove('placing')
  }, [placing])
  const c = placing && ctx()
  if (!c) return note ? <Note note={note} /> : null
  const t = letter(targetOf(c, dotOf(c)))
  return (
    <div className='arming for-target' role='status'>
      <span>{note ? note.text : <>{placing === 'new' ? `Target ${t} is new. ` : ''}Press on the scan where {t} should be, or drag it.</>}</span>
      <button onClick={() => put({ placing: undefined, note: undefined })}>Done</button>
    </div>
  )
}

/** What a press did not do, or did besides. It goes by itself, and as soon as something else is changed. */
function Note({ note }: { note: NonNullable<ReturnType<typeof is>['note']> }) {
  const done = () => put({ note: undefined })
  const step = useSteps((q) => `${q.back}|${q.on}`)
  const dot = useHandles((q) => q.dot)
  const of = useRef({ note, now: step + dot })
  useEffect(() => {
    if (of.current.note !== note) of.current = { note, now: step + dot }
    else if (of.current.now !== step + dot) return done()
    const t = setTimeout(done, note.undo ? 14000 : 9000)
    return () => clearTimeout(t)
  }, [note, step, dot])
  return (
    <div className='arming for-target note' role='status'>
      <span>{note.text}</span>
      {note.undo && <button onClick={() => { undo(); done() }}>Undo</button>}
      <button aria-label='Close' onClick={done}>✕</button>
    </div>
  )
}

function keys(e: KeyboardEvent) {
  // Escape ends the pointing first, see review/Review.tsx
  if (now().screen !== 'place' || now().pointing) return
  const on = e.target as HTMLElement
  const typing = on.closest?.('textarea, dialog, input:not([type=range]):not([type=checkbox])')
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation() }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing) {
    const k = e.key.toLowerCase()
    if (k !== 'z' && k !== 'y') return
    stop()
    // In the middle of a drag it only takes back that drag, like Escape.
    if (cancel()) return
    k === 'y' || e.shiftKey ? redo() : undo()
    return
  }
  if (e.key.toLowerCase() === 'b' && !typing && !e.repeat && !e.altKey && !is().preview) { stop(); return onlyIn(!cuts(now().id!)) }
  if (e.key.toLowerCase() === 'h' && !typing && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !is().preview && !now().bare && !now().mark?.box && !run.useRun.getState().on) { stop(); return hide() }
  if (e.key !== 'Escape' || typing) return
  // One thing after another: the drag, the preview, the film, what was chosen.
  if (cancel()) return stop()
  if (now().bare && !is().preview) return // Escape brings the panel back, see Studio.tsx
  if (is().preview) { stop(); return leave() }
  if (run.useRun.getState().on) { stop(); return run.stop() }
  if (useClean.getState().arming) { stop(); return arm() }
  if (useRide.getState().on) { stop(); return end() }
  if (is().placing) { stop(); return put({ placing: undefined, note: undefined }) }
  if (isPart(is().key)) { stop(); return part() }
  if (is().key) { stop(); return choose() }
}

const Icon = ({ d }: { d: string }) => <svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d={d} /></svg>
const DO = {
  handles: 'M10 2.5v15M2.5 10h15M10 2.5L7.8 5M10 2.5L12.2 5M10 17.5L7.8 15M10 17.5l2.2-2.5M2.5 10L5 7.8M2.5 10L5 12.2M17.5 10L15 7.8M17.5 10L15 12.2',
  undo: 'M7 4L3 8l4 4M3.4 8H12a4.5 4.5 0 0 1 0 9H8', redo: 'M13 4l4 4-4 4M16.6 8H8a4.5 4.5 0 0 0 0 9h4',
  before: 'M10 2.5v15M3 5h4.5v10H3M17 5h-4.5v10H17', guest: 'M1.8 10S5 4.8 10 4.8 18.2 10 18.2 10 15 15.2 10 15.2 1.8 10 1.8 10M10 7.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6',
}
function Bar() {
  const { back, on } = useSteps()
  const { hidden, before: held } = useHandles()
  const some = useStudio((q) => { const e = q.id ? q.drafts[q.id] ?? q.saved[q.id] : undefined; return !!e && Object.keys(e).length > 0 })
  const dirty = useStudio((q) => !!q.id && !!q.drafts[q.id])
  return (
    <div className='bar' role='toolbar' aria-label='Settings on the picture'>
      <button aria-pressed={!hidden} onClick={() => hide()} title={hidden ? 'Show the handles and what visitors see (H)' : 'Only the splat: hides all handles and what visitors see (H)'}><Icon d={DO.handles} /><span>{hidden ? 'Show all' : 'Hide all'}</span><kbd aria-hidden>H</kbd></button>
      <button disabled={!back} onClick={() => undo()} aria-label='Undo' title='Undo'><Icon d={DO.undo} /></button>
      <button disabled={!on} onClick={() => redo()} aria-label='Redo' title='Redo'><Icon d={DO.redo} /></button>
      <button disabled={!some} aria-pressed={held} title={dirty ? 'Hold: as it was saved' : 'Hold: without your choices'} {...holding(() => before(true), () => before(false))}><Icon d={DO.before} /><span>{held ? (dirty ? 'As saved' : 'Without your choices') : 'Hold: before'}</span></button>
      <button onClick={() => visit()}><Icon d={DO.guest} /><span>As visitors see it</span></button>
      <Go small />
    </div>
  )
}

// ---- exactly as on the site
let kept: Pick<ReturnType<typeof now>, 'shape' | 'only'> | undefined
function visit() {
  kept = { shape: now().shape, only: now().only }
  put({ preview: true })
  toVisitor(true)
  tell({ bare: true, raw: false, only: undefined })
  home()
}
export function leave() {
  if (!is().preview) return
  put({ preview: false })
  tell({ bare: false, guest: false, ...kept })
  kept = undefined
  if (now().screen === 'place') last()
}
function Preview() {
  const shape = useStudio((q) => q.shape)
  const small = matchMedia('(max-width: 800px)').matches
  usePocket(!small && shape === 'phone')
  return (
    <div className='bar preview' role='toolbar' aria-label='As visitors see it'>
      {!small && <Choice name='Screen' value={shape} options={[['wide', 'Computer'], ['phone', 'Phone']]} onChange={(v) => { tell({ shape: v as 'wide' }); setTimeout(home, 120) }} />}
      <button className='go' onClick={leave}>Back to the settings</button>
    </div>
  )
}

// ---- the way in and out
function Film() {
  const { t, total, playing, through, parts } = run.useRun()
  const early = parts.length > 0 && !parts.some((p) => p.name === 'It begins to appear')
  const drone = now().id?.startsWith('drone')
  return (
    <div className='bar film' role='group' aria-label='The way in and out'>
      <button className='go' aria-label={playing ? 'Pause' : 'Play'} onClick={run.play}><svg viewBox='0 0 20 20' aria-hidden className='arrow'>{playing ? <path d='M7 4v12M13 4v12' /> : <path d='M6 3.5v13l10-6.5z' fill='currentColor' />}</svg></button>
      <div className='time'>
        <output>{early && t < total * 0.2 ? 'It already stands by now' : run.part(t)}</output>
        <span className='track'>
          <input type='range' aria-label='Moment' min={0} max={total} step={0.05} value={t} aria-valuetext={`${run.part(t)}, ${t.toFixed(0)} seconds`} style={{ '--at': `${(t / (total || 1)) * 100}%`, '--from': '0%' } as React.CSSProperties} onChange={(e) => run.scrub(+e.target.value)} />
          {parts.slice(1).map((p) => <i key={p.t} style={{ left: `${(p.t / (total || 1)) * 100}%` }} title={p.name} />)}
        </span>
        <small>{t.toFixed(0)} of {total.toFixed(0)} s</small>
      </div>
      {drone && <Choice name='Seen' value={through ? 'eyes' : 'out'} options={[['out', 'From outside', 'Outside'], ['eyes', 'As a visitor', 'Visitor']]} onChange={(v) => run.seen(v === 'eyes')} />}
      <button className='x' aria-label='Close' onClick={run.stop}>✕</button>
    </div>
  )
}
useStudio.subscribe((a, b) => { if (a.id !== b.id || a.screen !== b.screen || (a.raw && !b.raw) || (a.camera === 'photo' && b.camera !== 'photo')) run.stop() })
// For tests, next to what world.ts puts there.
import * as stage from './stage'
import * as history from './history'
import * as parts from './parts'
import * as ride from './ride'
import * as simple from './simple'
Object.assign(window, { handles: { stage, history, run, use: useHandles, choose, open, part, ctx, parts, ride, simple } })
