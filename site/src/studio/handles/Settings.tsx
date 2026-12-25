import { useEffect, useMemo, useRef, useState } from 'react'
import { Vector2 } from 'three'
import type { PlaceNode } from '../../journey'
import { pathOf } from '../../world/setup'
import { Choice, useUpright } from '../Look'
import { type Seen, arrival, spread } from '../arrive'
import { capture, lookFrom, seen as standing } from '../camera'
import { useChanged } from '../desk'
import type { Entry } from '../api'
import * as scan from '../move/scan'
import { site } from '../frame'
import { plays } from '../../world/hidden'
import { put as lay } from '../settings'
import { now, tell, useStudio } from '../state'
import { peek, save } from '../world'
import { type Part, change, count } from './history'
import { frames, kind, through } from './kinds'
import { type Ctx, ctx, metres, round, viewOf } from './look'
import { Clean, Shape } from '../clean/Clean'
import { useClean } from '../clean/live'
import { type Tip, ready } from './ready'
import * as run from './run'
import { show, showAll, stir } from './stage'
import { byEye, choose, is, open, put, useHandles } from './store'
import { backTo, keep } from '../move/move'
import { type Dial, GROUPS, type Item, TAGS, at, back, changed, find, fit, join, lines, room, says, source, swatches, usual, within } from './table'

/** All settings of a place, in the same words as on the picture. Fed by table.ts. */
export function Settings({ p }: { p: PlaceNode }) {
  const { drafts, saved, way, shots } = useStudio()
  const { group, key, tip, before } = useHandles()
  const mine = drafts[p.id] ?? saved[p.id]
  // How many points go is known a moment after the change.
  useClean((q) => q.count)
  useClean((q) => q.found)
  // The scan stands only after the panel does; then everything that is measured on it is known.
  const [n, again] = useState(0)
  // On a phone the work comes first, there is no room beside it.
  const [wide] = useState(() => !matchMedia('(max-width: 800px)').matches)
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
    put({ of: p.id, tips: [], about: undefined, tip: undefined })
    void ready(p.id, p.transform, p.s - (p.scene?.come?.stop ?? 0)).then((r) => { if (is().of === p.id) { put({ tips: r.tips, about: r.about }); stir() } })
  }, [p])
  if (!c) return <p className='soft'>Getting the place ready…</p>
  if (tip) return <Step c={c} />
  return (
    <div className='settings'>
      {wide && <Known />}
      <Overview c={c} wide={wide} />
      {!wide && <Known />}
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
          {i.key === 'path' && <Path c={c} />}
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
function Slide({ d, c, i, onChange }: { d: Dial; c: Ctx; i: Item; onChange: (v: number) => void }) {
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

/** Paths with one view only: too short to be kept in the settings. */
const begun: Record<string, Pick<Seen, 'eye' | 'look'>[]> = {}
function Path({ c }: { c: Ctx }) {
  const path = c.e.scene?.path
  const [first, setFirst] = useState(begun[c.id] ?? [])
  const [said, say] = useState('')
  const keys = path?.keys ?? first
  const set = (part: Part) => change(c.id, part, 'path')
  const setKeys = (next: Pick<Seen, 'eye' | 'look'>[]) => {
    begun[c.id] = next.length < 2 ? next : []
    setFirst(begun[c.id])
    if (next.length >= 2) set({ scene: { move: 'path', path: { ...path, seconds: path?.seconds ?? 20, keys: spread(next) } } })
    else if (path) set({ scene: { move: null, path: null } })
  }
  const add = () => {
    const seen = capture()
    if (!seen) return say('Wait a moment, the splat is still coming.')
    if (keys.length >= 12) return say('Twelve views are enough for one path.')
    say('')
    setKeys([...keys, { eye: seen.eye, look: seen.look }])
  }
  const move = (i: number, d: number) => {
    const next = [...keys]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    setKeys(next)
  }
  return (
    <>
      {!!keys.length && (
        <ol className='keys'>
          {keys.map((k, i) => (
            <li key={i}>
              <button className='see' onClick={() => lookFrom(k.eye, k.look)}>View {i + 1}</button>
              <button aria-label={`Move view ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}>↑</button>
              <button aria-label={`Move view ${i + 1} down`} disabled={i === keys.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button aria-label={`Remove view ${i + 1}`} onClick={() => setKeys(keys.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
        </ol>
      )}
      <button onClick={add}>Add my view now</button>
      <p className='said' role='status'>{said || (keys.length === 1 ? 'One more view, and the camera can glide.' : '')}</p>
      {path && (
        <>
          <Slide d={{ name: 'Once through takes', min: 2, max: 120, step: 1, even: true, get: (_, e) => e.scene?.path?.seconds ?? 20, put: (_, v) => ({ scene: { path: { seconds: v } } }), read: (v) => `${v} s` }} c={c} i={find('path')!} onChange={(v) => set({ scene: { path: { ...path, seconds: v } } })} />
          <Choice name='At the end' value={path.loop ?? 'none'} options={[['none', 'Stop'], ['repeat', 'Again'], ['pingpong', 'Back']]} onChange={(v) => set({ scene: { path: { ...path, loop: v as 'none' } } })} />
          <Choice name='What the camera does' value={pathOf(c.e.scene) ? 'path' : 'orbit'} options={[['path', 'Follow the path'], ['orbit', 'Turn slowly']]} onChange={(v) => set({ scene: { move: v as 'path' | 'orbit' } })} />
        </>
      )}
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

function BackAll({ c }: { c: Ctx }) {
  const [sure, ask] = useState(false)
  useEffect(() => ask(false), [c])
  const own = lines(c).filter((i) => !i.apart && changed(i, c))
  if (!own.length) return null
  // Only what stands in this panel: water, shapes and notes are left alone.
  const all = join(...own.map((i) => back(i, c)), { scene: { come: { from: null, whole: null, gone: null } } })
  return (
    <div className='back-all'>
      {sure ? (
        <>
          <p>{own.length} {own.length > 1 ? 'settings go' : 'setting goes'} back to default. You can undo it.</p>
          <div className='pair'><button onClick={() => ask(false)}>No</button><button className='go' onClick={() => change(c.id, all, '')}>Yes, all of them</button></div>
        </>
      ) : <button className='quiet' onClick={() => ask(true)}>Everything back to default</button>}
    </div>
  )
}

// ---- what is still to decide
/** Suggestions that say something else than what is there, and questions nobody has answered yet. */
export function todo(c: Ctx) {
  const seen = new Set(c.own.scene?.checked)
  // From where visitors see it comes first: the rest is judged from there.
  const first = (t: Tip) => +(t.key !== 'arrive')
  return [...useHandles.getState().tips].sort((a, b) => first(a) - first(b)).filter((t) => {
    const i = find(t.key)
    if (!i || t.quiet || !(i.on?.(c) ?? true) || seen.has(t.key)) return false
    if (!t.part) return true
    // Not worth asking: it would read exactly the same, and nothing else comes with it.
    return !within(t.part, c.e) && (!!t.also?.length || i.read(c, lay(c.e, t.part) as Entry) !== i.read(c, c.e))
  })
}
function Overview({ c, wide }: { c: Ctx; wide: boolean }) {
  const list = todo(c)
  const dirty = useChanged(c.id)
  const { all, taken, lent } = useHandles()
  useHandles((q) => q.tips)
  const begin = (key = list[0].key) => {
    came = { id: c.id, stand: keep() }
    lit = false
    put({ round: list.map((t) => t.key), taken: [] })
    step(key)
  }
  return (
    <div className={`overview-card${list.length ? '' : ' calm'}`}>
      <p><b>{list.length ? `${list.length} thing${list.length > 1 ? 's' : ''} to check` : 'Nothing to check'}</b>{!dirty && <small>Everything is saved</small>}</p>
      {lent === c.id && !c.e.scene?.walk && !c.e.view?.fixed && <p className='soft'>You came in by the arrival view that is only suggested. Visitors see another one until you take it.</p>}
      {!!list.length && <button className='go' onClick={() => begin()}>Go through them</button>}
      {!!list.length && (
        <details className='asked' open={wide}>
          <summary>What is suggested</summary>
          <ul>{list.map((t) => { const i = find(t.key)!; return <li key={t.key}><button onClick={() => begin(t.key)}><span>{i.name}</span><em>{t.part ? i.read(c, lay(c.e, t.part) as Entry) : 'Is it right?'}</em></button></li> })}</ul>
        </details>
      )}
      <button className='every' aria-pressed={all} onClick={showAll}>Show all settings in the picture</button>
      {!!taken.length && dirty && (
        <div className='taken'>
          <p>You took these over. They are not saved yet:</p>
          <ul>{taken.map((k) => find(k)!).map((i) => <li key={i.key}>{i.name}: {i.read(c, c.e)}</li>)}</ul>
        </div>
      )}
    </div>
  )
}
/** Where Dan stood before going through them, and whether the camera stands in the arrival view for questions about light. */
let came: { id: string; stand: ReturnType<typeof keep> } | undefined
let lit = false
/** All answered, or enough of it: back to where one stood before. */
function finish() {
  put({ tip: undefined })
  if (came?.id === now().id) backTo(came!.stand)
  came = undefined
}
/** Leads to one suggestion: its group opens, its handle is chosen, and the camera goes where both can be seen. */
function step(key?: string) {
  const c = ctx()
  const tip = c && todo(c).find((t) => t.key === key)
  if (!tip) return finish()
  const i = find(tip.key)!
  put({ tip, key: tip.key, group: i.group, all: false, more: false })
  const light = byEye(tip.key)
  // Light and haze are judged as a visitor sees the place first, and not from far outside among the handles.
  if (light && !lit) { const v = viewOf(c, true, site.cam!.aspect < 0.8, hinted(c)); lookFrom(v.eye.toArray(), v.look.toArray()) }
  else if (!light && kind(tip.key)) show(tip.key)
  lit = light
}
/** With the arrival view that is suggested, while there is none of one's own. */
const hinted = (c: Ctx) => { const part = !c.e.scene?.walk && !c.e.view?.fixed && is().tips.find((t) => t.key === 'arrive')?.part; return part ? (lay(c.e, part) as Entry) : undefined }
function Step({ c }: { c: Ctx }) {
  const tip = useHandles((q) => q.tip)!
  const round = useHandles((q) => q.round)
  const i = find(tip.key)!
  const [listed, list] = useState(false)
  // Each new question begins at its top, also on a phone, where the panel is short.
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }); list(false) }, [tip.key])
  // Escape, or another place, while the button is held: its end is never heard then.
  useEffect(() => () => peek(c.id), [tip.key, c.id])
  const n = round.indexOf(tip.key)
  const waits = todo(c).map((t) => t.key)
  const after = round.slice(n + 1).find((k) => waits.includes(k))
  const later = tip.part ? (lay(c.e, tip.part) as Entry) : undefined
  const also = (later && tip.also) || []
  const note = (part?: Part) => {
    const checked = [...new Set([...(c.own.scene?.checked ?? []), tip.key])]
    change(c.id, join(part ?? {}, { scene: { checked } }))
    if (part) put({ taken: [...new Set([...is().taken, tip.key, ...also])] })
    step(after)
  }
  const hold = (on: boolean) => () => peek(c.id, on ? later : undefined)
  return (
    <div className='check-step'>
      <div className='check' ref={top}>
        <nav><button className='quiet' onClick={finish}>All settings</button><small>{n + 1} of {round.length}</small></nav>
        <h3>{i.name}</h3>
        {i.hint && <p className='soft'>{i.hint}</p>}
        <dl>
          <div><dt>Now</dt><dd>{i.read(c, c.e)}</dd></div>
          {later && <div className='new'><dt>Suggested</dt><dd>{i.read(c, later)}</dd></div>}
        </dl>
        {tip.ask && <p>{tip.ask}</p>}
        {later && (i.view
          ? <button onClick={() => { const v = viewOf(c, i.view!.first, i.view!.tall, later); lookFrom(v.eye.toArray(), v.look.toArray()) }}>Look through it</button>
          : <button {...holding(hold(true), hold(false))}>Hold to see it</button>)}
        <details className='why' key={tip.key}><summary>{tip.sure === 'guess' ? 'This is a guess. Why?' : tip.partly ? 'Partly a guess. Why?' : 'This was measured. How?'}</summary><p className='soft'>{tip.from.replace(/^./, (x) => x.toUpperCase())}.</p></details>
      </div>
      <div className='check-bar'>
        {!!also.length && <button className='also' aria-expanded={listed} onClick={() => list(!listed)}>Also changes {also.length} more setting{also.length > 1 ? 's' : ''}</button>}
        {listed && <div className='with'>{also.map((k) => <p key={k}>{find(k)!.name}: {find(k)!.read(c, later!)}</p>)}</div>}
        <div className='replies'>
          <button className='go' onClick={() => { peek(c.id); note(tip.part) }}>{tip.part ? 'Looks right, take it' : 'Looks right'}</button>
          {tip.part ? <button onClick={() => { peek(c.id); note() }}>Keep mine</button> : <button onClick={() => { came = undefined; put({ tip: undefined }) }}>Move it myself</button>}
          <button onClick={() => { peek(c.id); step(after) }}>Later</button>
        </div>
      </div>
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
