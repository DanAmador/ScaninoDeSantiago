import { useEffect, useMemo, useState } from 'react'
import { Vector2 } from 'three'
import type { PlaceNode } from '../../journey'
import { Choice, useUpright } from '../Look'
import { arrival } from '../arrive'
import { capture, seen as standing } from '../camera'
import type { Entry } from '../api'
import * as scan from '../move/scan'
import { site } from '../frame'
import { plays } from '../../world/hidden'
import { put as lay } from '../settings'
import { now, tell, useStudio } from '../state'
import { save } from '../world'
import { type Part, change, count } from './history'
import { frames, through } from './kinds'
import { type Ctx, ctx, metres, round, viewOf } from './look'
import { Clean, Shape } from '../clean/Clean'
import { useClean } from '../clean/live'
import { Five } from './Five'
import { Where } from './Where'
import { isPart } from './parts'
import { ready } from './ready'
import * as run from './run'
import { show, stir } from './stage'
import { choose, is, open, put, useHandles } from './store'
export type { Dial } from './table'
import { type Dial, GROUPS, type Item, TAGS, at, back, changed, find, fit, join, lines, room, says, source, swatches, usual, within } from './table'

/** All settings of a place, in the same words as on the picture. Fed by table.ts. */
export function Settings({ p }: { p: PlaceNode }) {
  const { drafts, saved, way, shots } = useStudio()
  const { group, key, before, rest } = useHandles()
  const mine = drafts[p.id] ?? saved[p.id]
  // How many points go is known a moment after the change.
  useClean((q) => q.count)
  useClean((q) => q.found)
  // The scan stands only after the panel does; then everything that is measured on it is known.
  const [n, again] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const c = useMemo(() => ctx(), [p, mine, way, n, before, shots])
  useEffect(() => {
    if (c) return
    const t = setInterval(() => ctx() && again((k) => k + 1), 200)
    return () => clearInterval(t)
  }, [c])
  // The path and the ground come a moment later still.
  useEffect(() => {
    const t = setTimeout(() => again((k) => k + 1), 1500)
    return () => clearTimeout(t)
  }, [p.id, way])
  useEffect(() => {
    count(p.id)
    if (is().of === p.id) return
    put({ of: p.id, tips: [], about: undefined })
    void ready(p.id, p.transform, p.pass - (p.scene?.come?.stop ?? 0)).then((r) => { if (is().of === p.id) { put({ tips: r.tips, about: r.about }); stir() } })
  }, [p])
  if (!c) return <p className='soft'>Getting the place ready…</p>
  const rare = rarely(c).length
  return (
    <div className='settings'>
      <Five c={c} />
      <Where key={p.id} c={c} />
      <section className={`spare${rest ? ' open' : ''}`}>
      <h3><button aria-expanded={rest} onClick={() => { put({ rest: !rest }); if (rest && !isPart(key)) open() }}><span>More</span><small>{rare ? `${rare} changed` : 'hardly ever needed'}</small></button></h3>
      {rest && <>
      <Known />
      {GROUPS.map(([g, name, what]) => {
        const own = lines(c, g)
        const n = own.filter((i) => changed(i, c)).length
        const on = group === g
        return (
          <section key={g} className={`fold${on ? ' open' : ''}`}>
            <h3><button aria-expanded={on} onClick={() => open(on ? undefined : g)}><span>{name}</span><small>{n ? `${n} changed` : ''}</small></button></h3>
            {on && (
              <div>
                <p className='soft'>{what}</p>
                {g === 'mood' && <Strip c={c} />}
                {g === 'way' && <button className='wide' onClick={() => run.start(ctx()!)} disabled={!run.possible()}>{run.possible() ? 'Play the way in and out' : 'Not on the walk yet'}</button>}
                {g === 'clear' && <Clean c={c} />}
                {own.map((i) => <Line key={i.key} i={i} c={c} on={key === i.key} />)}
                {g === 'mood' && <CopyMood c={c} />}
              </div>
            )}
          </section>
        )
      })}
      <BackAll c={c} />
      </>}
      </section>
    </div>
  )
}

// ---- one line
function Line({ i, c, on }: { i: Item; c: Ctx; on: boolean }) {
  const from = source(i, c)
  const new_ = changed(i, c)
  const away = useHandles((q) => q.away && q.key === i.key)
  const set = (part: Part, tag = i.key) => change(c.id, part, tag)
  const offer = useHandles((q) => q.tips).find((t) => t.key === i.key && t.part && !within(t.part, c.e))
  if (i.strip) return <div className='line strip-line'>{i.dials!(c).map((d) => <Slide key={d.name} d={d} c={c} i={i} onChange={(v) => set(d.put(c, v), i.key + d.name)} />)}</div>
  return (
    <div className={`line${on ? ' on' : ''}${new_ ? ' changed' : ''}`}>
      <button className='head' aria-expanded={on} onClick={() => (on ? choose() : choose(i.key, i.group))}>
        <span>{i.name}</span>
        <em>{i.read(c, c.e)}</em>
        <small className={from.tag}>{TAGS[from.tag]}</small>
      </button>
      {on && (
        <div className='more'>
          {away && <button onClick={() => show(i.key)}>Show it in the picture</button>}
          {i.hint && <p className='soft'>{i.hint}</p>}
          {i.dials?.(c).map((d) => <Slide key={d.name} d={d} c={c} i={i} onChange={(v) => set(d.put(c, v), i.key + d.name)} />)}
          {i.choice && <Choice name={i.name} value={i.choice.get(c.e, c)} options={i.choice.options} onChange={(v) => set(i.choice!.put(v, c))} />}
          {i.view && <ViewButtons i={i} c={c} />}
          {i.words && <Words i={i} c={c} />}
          {i.group === 'clear' && <Shape key={i.key} i={i} c={c} />}
          {i.key === 'dan' && <button onClick={() => { const v = scan.spot(new Vector2(0, -0.05)); if (v) set({ scene: { dan: { at: v.toArray().map((x) => round(x)) as [number, number, number] } } }) }}>{c.e.scene?.dan ? 'Put me in the middle of the picture' : 'Put me here, in the middle of the picture'}</button>}
          {i.key === 'find' && <Try c={c} />}
          {i.key === 'photos' && <button aria-pressed={now().frames} onClick={() => { frames(); stir() }}>{now().frames ? 'Hide the cameras' : 'Show the cameras'}</button>}
          {offer && <p className='usual offer'><span>Suggested: {i.read(c, lay(c.e, offer.part) as Entry)}.</span><button onClick={() => set(offer.part!, '')}>Take it</button></p>}
          {(!i.apart || i.key === 'loose') && <p className='usual'>
            <span>{new_ ? <>Default: {i.read(c, usual(i, c))}. </> : 'This is the default. '}{i.why(c).text !== i.read(c, usual(i, c)) && `${i.why(c).text.replace(/^./, (x) => x.toUpperCase())}.`}</span>
            {new_ && <button onClick={() => set(back(i, c), '')}>Back to default</button>}
          </p>}
        </div>
      )}
    </div>
  )
}

/** Plays what visitors get when they have found Dan here. The camera stays where it is. */
function Try({ c }: { c: Ctx }) {
  const [said, say] = useState('')
  const play = () => {
    const { stage, cam, gl } = site
    if (!plays(c.p)) return say('Put this place into the game first.')
    if (!stage || !cam || !gl || !stage.finder.try(c.id, cam, gl.domElement)) return say('Wait a moment, the splat is still coming.')
    const at = stage.finder.where(c.id, cam)
    say(at === 'seen' ? '' : at === 'hidden' ? 'From here something is in front of Dan. Visitors could not find them from this side.' : 'Dan is not in the picture now. Turn until you see the spot, and try again.')
  }
  return (<>
    <button onClick={play}>Try it</button>
    <p className='said' role='status'>{said}</p>
  </>)
}

const onScale = (d: Dial, v: number) => (d.even ? (Math.log(Math.max(v, low(d)) / low(d)) / Math.log(d.max / low(d))) * 1000 : v)
const offScale = (d: Dial, v: number) => (d.even ? Math.max(d.min, Math.round((low(d) * (d.max / low(d)) ** (v / 1000)) / d.step) * d.step) : v)
/** The even scale can not begin at nothing. */
const low = (d: Dial) => Math.max(d.min, d.step * 2)
export function Slide({ d, c, i, onChange }: { d: Dial; c: Ctx; i: Item; onChange: (v: number) => void }) {
  const v = d.get(c, c.e)
  const mark = d.get(c, usual(i, c))
  const [min, max] = d.even ? [0, 1000] : [d.min, d.max]
  const pos = (x: number) => `${((Math.min(max, Math.max(min, onScale(d, x))) - min) / (max - min)) * 100}%`
  const fine = (k: number) => onChange(round(Math.min(d.max, Math.max(d.min, Math.round((v + k * d.step) / d.step) * d.step)), 4))
  const new_ = !!i.strip && changed(i, c)
  return (
    <div className={`slide${new_ ? ' changed' : ''}`}>
      <label>
        <span>{d.name}</span>
        <output>{d.read(v)}</output>
      </label>
      <div className='fine'>
        <button aria-label={`${d.name}: a little less`} onClick={() => fine(-1)}>−</button>
        <input type='range' aria-label={d.name} min={min} max={max} step={d.even ? 1 : d.step} value={onScale(d, v)} aria-valuetext={d.read(v)} onChange={(e) => onChange(round(offScale(d, +e.target.value), 4))} style={{ '--at': pos(v), '--from': pos(mark) } as React.CSSProperties} />
        <button aria-label={`${d.name}: a little more`} onClick={() => fine(1)}>+</button>
      </div>
      {new_ && <button className='undo' onClick={() => change(c.id, back(i, c))} aria-label={`${i.name}: back to default`}>Default</button>}
    </div>
  )
}

function Words({ i, c }: { i: Item; c: Ctx }) {
  const own = (at(c.e, i.paths[0]) as string | undefined) ?? (i.key === 'name' ? c.p.name : '')
  const [text, write] = useState(own)
  useEffect(() => write(own), [own])
  const keep = () => {
    const t = text.trim()
    if (t !== own) change(c.id, { scene: { about: { [i.key]: t || null } } })
  }
  const same = { value: text, maxLength: i.words!.most, 'aria-label': i.name, onBlur: keep }
  return i.words!.long ? <textarea {...same} rows={4} onChange={(e) => write(e.target.value)} /> : <input className='words' {...same} onChange={(e) => write(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && keep()} />
}

// ---- views
/** What is on screen becomes one of the four views. Gives back what to say about it. */
export function useMyView(id: string, first: boolean, tall: boolean): string {
  const seen = capture()
  const c = ctx()
  if (!seen || !c) return 'Wait a moment, the splat is still coming.'
  const { view, off } = arrival(seen, room(c, first, tall), tall, first ? undefined : c.e.view, first ? undefined : c.b.view)
  const { fixed: _, portrait, ...desk } = view
  const { fixed: __, ...phone } = portrait ?? {}
  const wider = fit(c, tall ? phone : desk)
  change(id, join(first ? { scene: { walk: tall ? { portrait: phone } : desk } } : { view }, wider))
  if (wider.scene) return 'Kept. It lay outside of what visitors could turn to, so they can turn further now.'
  return off ? 'Kept. The site stays a little higher above the ground here.' : 'Kept. Save it when you like it.'
}
/** How far one stands from the place now, and how far one usually stands for this view. */
function farOff(c: Ctx, first: boolean, tall: boolean) {
  const s = standing()
  if (!s) return
  const now = s.eye.distanceTo(c.mid)
  const usual = viewOf(c, first, tall, c.b).eye.distanceTo(c.mid)
  return now > usual * 3 && now > c.size * 1.5 ? { now, usual } : undefined
}
function ViewButtons({ i, c }: { i: Item; c: Ctx }) {
  const { first, tall } = i.view!
  const upright = useUpright()
  const more = useHandles((q) => q.more)
  const small = matchMedia('(max-width: 800px)').matches
  const [said, say] = useState('')
  const [far, setFar] = useState<{ now: number; usual: number }>()
  const [sure, ask] = useState(false)
  useEffect(() => { say(''); ask(false) }, [i.key])
  useEffect(() => {
    const look = () => { const d = ctx(); setFar((f) => { const n = d && farOff(d, first, tall); return !!f === !!n && (!n || Math.abs(n.now / f!.now - 1) < 0.05) ? f : n }) }
    look()
    const t = setInterval(look, 300)
    return () => clearInterval(t)
  }, [first, tall, c.id])
  const fits = upright === tall
  const use = () => { ask(false); say(useMyView(c.id, first, tall)) }
  return (
    <>
      <div className='pair'>
        <button className={fits && far ? 'go' : ''} onClick={() => { through(ctx()!, first, tall); say(''); ask(false) }}>Look through</button>
        {fits && <button className={far ? '' : 'go'} onClick={() => { say(''); farOff(ctx()!, first, tall) ? ask(true) : use() }}>Use my view now</button>}
      </div>
      {sure && far && (
        <div className='tell' role='alert'>
          <p>You stand {metres(far.now)} away. Usually it is {metres(far.usual)}. Use it anyway?</p>
          <div className='pair'><button onClick={() => ask(false)}>No</button><button onClick={use}>Use it anyway</button></div>
        </div>
      )}
      {!fits && (small ? <p className='soft'>Turn the phone round, or choose this one on the computer.</p> : <button onClick={() => tell({ shape: tall ? 'phone' : 'wide' })}>{tall ? 'Choose it in the shape of a phone' : 'Choose it in the shape of a computer'}</button>)}
      <button aria-pressed={more} onClick={() => put({ more: !more })}>Handles for height and aim</button>
      <p className='said' role='status'>{said}</p>
    </>
  )
}

// ---- mood
function Strip({ c }: { c: Ctx }) {
  const all = swatches(c)
  return (
    <div className='swatches' role='img' aria-label='Typical colours: above as filmed, below as they are now'>
      <span>as filmed</span>{all.map(([a], i) => <i key={i} style={{ background: a }} />)}
      <span>now</span>{all.map(([, b], i) => <i key={i} style={{ background: b }} />)}
    </div>
  )
}
// Not how far one sees: those are metres of one place.
const MOOD = ['exposure', 'warmth', 'saturation', 'contrast', 'fog', 'sun']
function CopyMood({ c }: { c: Ctx }) {
  const [on, turn] = useState(false)
  const [to, choose_] = useState<string[]>([])
  const [said, say] = useState('')
  const [done, finish] = useState<string[]>([])
  const places = c.world.places.filter((p) => p.splat && p.id !== c.id).sort((a, b) => a.name.localeCompare(b.name))
  if (!on) return <button className='quiet' onClick={() => turn(true)}>Use this mood for other places</button>
  const copy = () => {
    const mood = join(...MOOD.flatMap((k) => find(k)!.paths).map((path) => path.split('.').reduceRight<unknown>((o, k) => ({ [k]: o }), at(c.e, path) ?? null) as Part))
    for (const id of to) change(id, mood)
    count(c.id)
    finish(to)
    say(`${to.length} ${to.length > 1 ? 'places have' : 'place has'} this mood now. Not saved yet.`)
  }
  const keep = async () => {
    const wrong = (await Promise.all(done.map(save))).filter(Boolean)
    say(wrong[0] ? says(wrong[0]) : 'Saved.')
    if (!wrong.length) finish([])
  }
  return (
    <div className='copy'>
      <p>Which places?</p>
      <div className='ticks scrolls'>
        {places.map((p) => <label key={p.id}><input type='checkbox' checked={to.includes(p.id)} onChange={() => choose_(to.includes(p.id) ? to.filter((x) => x !== p.id) : [...to, p.id])} />{p.name}</label>)}
      </div>
      <p className='said' role='status'>{said}</p>
      <div className='pair'>
        <button onClick={() => { turn(false); say(''); finish([]) }}>Close</button>
        {done.length ? <button className='go' onClick={() => void keep()}>Save them</button> : <button className='go' disabled={!to.length} onClick={copy}>{to.length ? `Copy to ${to.length}` : 'Copy'}</button>}
      </div>
    </div>
  )
}
function Known() {
  const a = useHandles((q) => q.about)
  if (!a?.count) return null
  return (
    <section className='found'>
      <h3>What was found out</h3>
      {a.text && <p>{a.text}</p>}
      <dl className='known'>{a.short.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <button className='every' onClick={() => { tell({ part: 'facts', up: true }); requestAnimationFrame(() => { const t = document.getElementById('tab-facts'); t?.focus({ preventScroll: true }); t?.closest('.panel')?.querySelector('.tabs')?.scrollIntoView({ block: 'start' }) }) }}>See all {a.count} facts</button>
    </section>
  )
}

/** What was changed under "More". The water is one of the five, also where its flow and waves are set. */
const rarely = (c: Ctx) => lines(c).filter((i) => i.group !== 'simple' && i.group !== 'where' && !i.apart && !i.paths.includes('scene.water') && changed(i, c))
function BackAll({ c }: { c: Ctx }) {
  const [sure, ask] = useState(false)
  useEffect(() => ask(false), [c])
  const own = rarely(c)
  if (!own.length) return null
  // Only what stands under "More": the five parts have a button of their own, and shapes and notes are left alone.
  const all = join(...own.map((i) => back(i, c)), { scene: { come: { from: null, whole: null, gone: null } } })
  return (
    <div className='back-all'>
      {sure ? (
        <>
          <p>{own.length} {own.length > 1 ? 'settings' : 'setting'} under "More" {own.length > 1 ? 'go' : 'goes'} back to default. You can undo it.</p>
          <div className='pair'><button onClick={() => ask(false)}>No</button><button className='go' onClick={() => change(c.id, all, '')}>Yes, all of them</button></div>
        </>
      ) : <button className='quiet' onClick={() => ask(true)}>All of these back to default</button>}
    </div>
  )
}

/** For buttons that count while they are held, with a finger, the mouse or the space bar. */
export function holding(on: () => void, off: () => void) {
  return {
    onPointerDown: (e: React.PointerEvent) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); on() },
    onPointerUp: off, onPointerCancel: off, onLostPointerCapture: off, onBlur: off,
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) on() },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') off() },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
}
