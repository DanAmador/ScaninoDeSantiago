import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { Choice } from '../Look'
import { seen } from '../camera'
import { live, site } from '../frame'
import * as scan from '../move/scan'
import { useStudio } from '../state'
import { open } from '../world'
import { Film, through } from './Film'
import { change } from './history'
import { type Ctx, V, ahead, amid, ctx, metres, round } from './look'
import { ABOUT, MOST, isPart, NAMES, type Name, STATES, type State, allowed, dropPoint, fog, heights, me, offer, lookAll, pointFrom, pointsOf, reads, reset, setFog, setMe, setSphere, sphere, stateOf, sureOf, targetOf, targets, movePoint } from './parts'
import { addDot, dotName, dotOf, look, newTarget, crossing, hidden, removeTarget, whoLooks } from './partKinds'
import { letter, tint } from './targets'
import { end, useRide } from './ride'
import { Along } from '../path/Peek'
import { Shapes } from '../path/Shapes'
import { allRight, found, unseen, useFound } from '../status/known'
import { Go } from '../path/Watch'
import { type Dial, Slide } from './Settings'
import { cutTo } from './sphere'
import { airOf } from './simple'
import { show } from './stage'
import { hide, is, part, put, useHandles } from './store'
import { find, within } from './table'
import { MOST as PONDS, NAMES as KINDS, addPond, dropPond, levelOf, listOf, pondOf, setLevel, setPond } from './water'

// The five things one sets for a scan, each with one plain line. Everything else is under "More" (Settings.tsx).

const LOOK: Record<State, string> = { yours: '●', auto: '○', unsure: '?' }
/** Whose a value is: a sign and a word, never only a colour. */
export const Whose = ({ state, bare }: { state: State; bare?: boolean }) => <span className={`whose ${state}`}><b aria-hidden>{LOOK[state]}</b>{!bare && STATES[state]}</span>

export function Five({ c }: { c: Ctx }) {
  const key = useHandles((q) => q.key)
  const want = useHandles((q) => q.want)
  // From "Next to check" on the board.
  // Nobody has a view of their own to lose there yet, so the picture goes where the handles are, once the flight in is over.
  useEffect(() => {
    if (!want) return
    const t = setInterval(() => {
      if (!site.stage || site.stage.rig['flight'] || !scan.ready() || !live()?.ready) return
      clearInterval(t)
      part(want)
      show(want)
    }, 100)
    return () => clearInterval(t)
  }, [want])
  const hidden = useHandles((q) => q.hidden)
  const list = useRef<HTMLDivElement>(null)
  // The one above closed, so the page has moved: what was opened begins at the top.
  useEffect(() => { if (isPart(key)) list.current?.querySelector(`[data-part="${key}"]`)?.scrollIntoView({ block: 'start' }) }, [key])
  const sure = useFound((q) => q.all[c.id]?.sure)
  useEffect(() => void found(), [])
  const states = NAMES.map((n) => [n, stateOf(n, c.own, c.b, sure)] as const)
  const unsure = states.filter(([, s]) => s.state === 'unsure').length
  return (
    <div className='five' ref={list}>
      {hidden && <p className='usual offer'><span>The handles are hidden.</span><button onClick={() => hide(false)}>Show all</button></p>}
      {!!unsure && <p className='soft'><Whose state='unsure' bare /> {unsure} of 5 only guessed. Open it, put it right, or say it looks right.</p>}
      {unseen(c.own).length > 0 && <button onClick={() => allRight(c)}>It all looks right</button>}
      {states.map(([n, s]) => {
        const on = key === n
        return (
          <section key={n} className={on ? 'open' : ''} data-part={n}>
            <h3><button aria-expanded={on} onClick={() => { end(); part(on ? undefined : n) }}>
              <b>{ABOUT[n].name}</b><Whose state={s.state} />
              <span>{ABOUT[n].line}</span>
              <em>{n === 'water' ? find('water')!.read(c, c.e) : reads(n, c)}</em>
            </button></h3>
            {on && <Open n={n} c={c} state={s} />}
          </section>
        )
      })}
    </div>
  )
}

function Open({ n, c, state }: { n: Name; c: Ctx; state: { state: State; why: string } }) {
  const away = useHandles((q) => q.away)
  const riding = useRide((q) => q.on)
  const tips = useHandles((q) => q.tips)
  const tip = offer(n, c, tips)
  const Body = { sphere: Ball, path: Path, me: Pin, water: Ponds, fog: Fog }[n]
  const right = () => change(c.id, { scene: { checked: [...new Set([...(c.own.scene?.checked ?? []), n])] } })
  return (
    <div className='within'>
      {away && !riding && <button className='bring' onClick={() => show(n)}>Bring all of it into the picture</button>}
      <Body c={c} />
      {tip && state.state === 'unsure' && !within(tip.part, c.e) && <p className='usual offer'><span>Found in the pictures: another {n === 'me' ? 'spot' : n}.</span><button onClick={() => change(c.id, tip.part)}>Take it</button></p>}
      <p className='usual'>
        <span>{state.why}</span>
        {state.state === 'yours' ? <button onClick={() => change(c.id, reset(n))}>Reset</button> : state.state === 'unsure' && (n !== 'me' || me(c)) ? <button onClick={right}>Looks right</button> : null}
      </p>
    </div>
  )
}
const dial = (c: Ctx, name: string, min: number, max: number, step: number, v: (c: Ctx, e: Ctx['e']) => number, put: Dial['put'], read: Dial['read'] = metres, even = false): ReactNode[] => {
  const d: Dial = { name, min, max, step, get: v, put, read, even }
  const i = find(is().key)!
  return [<Slide key={name} d={d} c={c} i={i} onChange={(x) => change(c.id, put(c, x), i.key + name)} />]
}

// ---- sphere
function Ball({ c }: { c: Ctx }) {
  const mine = stateOf('sphere', c.own, c.b).state === 'yours'
  // Round the worked-out one, so that the slider does not run away while it is pushed.
  const [low, high] = heights(c)
  return (<>
    <p className='soft'>{mine ? 'Visitors see only what lies inside, on all sides, also above and below. Drag the middle, its height or the edge.' : 'Automatic: visitors still see all of the scan. B switches between what the sphere keeps and everything.'}</p>
    {!mine && <button className='go' onClick={() => cutTo(c)}>Cut to this sphere</button>}
    {dial(c, 'Height of the middle', low, high, 0.05, (c, e) => sphere(c, e).c[1], (c, v) => { const q = sphere(c).c; return setSphere(c, { c: [q[0], v, q[2]] }) }, (v) => `${v.toFixed(1)} m`)}
    {dial(c, 'From the middle to the edge', c.drone ? 5 : 1, c.drone ? 400 : 60, c.drone ? 0.5 : 0.1, (c, e) => sphere(c, e).r, (c, v) => setSphere(c, { r: v }), metres, true)}
  </>)
}

// ---- path
function Path({ c }: { c: Ctx }) {
  useHandles((q) => q.dot)
  const pts = pointsOf(c)
  const i = dotOf(c)
  const who = dotName(i, pts.length)
  const said = who === 'In' || who === 'Out' ? `"${who}"` : who.toLowerCase()
  const pick = (k: number) => { end(); put({ dot: k, aim: false, placing: undefined }) }
  const all = targets(c)
  const use = () => {
    const s = seen()
    const d = ctx()
    if (!s || !d) return
    // What lies in the middle of the picture, where there is something; else only the direction.
    const way = s.look.clone().sub(s.eye).normalize()
    const far = ahead()?.sub(s.eye).dot(way) ?? s.look.distanceTo(s.eye)
    end(false)
    change(d.id, pointFrom(d, i, s.eye, s.eye.clone().addScaledVector(way, Math.min(Math.max(far, 1), d.size * 4))))
  }
  const high = (d: Ctx, e: Ctx['e']) => { const p = e === d.e ? pointsOf(d)[i] : undefined; return p ? p[1] - d.high(p[0], p[2]) : 0 }
  return (<>
    <Go />
    <Along card />
    <Shapes c={c} />
    <div className='dots-row' role='group' aria-label='Dots of the path'>
      {pts.map((_, k) => <button key={k} aria-pressed={k === i} aria-label={`${dotName(k, pts.length)}, looks at ${letter(targetOf(c, k, all))}`} style={{ '--tint': tint(targetOf(c, k, all)) } as CSSProperties} onClick={() => pick(k)}>{k === 0 ? 'In' : k === pts.length - 1 ? 'Out' : k}</button>)}
      {pts.length - 2 < MOST && <button className='add' aria-label='Add a dot' onClick={() => { end(); addDot(c) }}>+ Dot</button>}
    </div>
    <LooksAt c={c} i={i} said={said} />
    <button className='go' onClick={use}>Use this view for {said}</button>
    <p className='soft'>Look at the scan as it should be seen from there, then press this. Or drag the dots.</p>
    <div className='pair'>
      <button onClick={() => through(c, i)}>Look through {said}</button>
      {i > 0 && i < pts.length - 1 && <button onClick={() => { change(c.id, dropPoint(c, i)); put({ dot: i - 1 }) }}>Remove {said}</button>}
    </div>
    {dial(c, `${who}: above the ground`, 0.2, Math.max(20, Math.round(c.size * 1.5)), 0.1, (d, e) => high(d, e), (d, v) => { const p = V(pointsOf(d)[i]); return movePoint(d, i, p.setY(d.high(p.x, p.z) + v)) }, metres, true)}
    <Film c={c} name={who} />
  </>)
}

/** What the chosen dot looks at: one press gives it another target, or a new one. */
function LooksAt({ c, i, said }: { c: Ctx; i: number; said: string }) {
  const placing = useHandles((q) => q.placing)
  const all = targets(c)
  const t = targetOf(c, i, all)
  const n = pointsOf(c).length
  const root = useRef<HTMLDivElement>(null)
  // On a phone the card lies under the picture: whoever taps a dot there finds this without looking for it.
  const first = useRef(true)
  useEffect(() => {
    if (!first.current && matchMedia('(max-width: 800px)').matches) root.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    first.current = false
  }, [i])
  const hits = crossing(c)
  const off = all.filter((q) => hidden(c, q))
  return (
    <div className='looks-at' ref={root}>
      <div className='dots-row' role='group' aria-label={`What ${said} looks at`}>
        <b>{dotName(i, n)} looks at</b>
        {all.map((q) => <button key={q.key} className='target' aria-pressed={q.key === t.key} style={{ '--tint': tint(q) } as CSSProperties} title={`Target ${letter(q)}: ${whoLooks(q, n)}`} aria-label={`Target ${letter(q)}, ${whoLooks(q, n)}`}
          onClick={() => { end(); q.key === t.key ? put({ aim: true, placing: undefined }) : look(c, i, q) }}>{letter(q)}</button>)}
        <button className='add' onClick={() => { end(); newTarget(c, i) }}>+ New target</button>
      </div>
      {off.map((q) => <p className='said' role='status' key={q.key}>Visitors never see what {letter(q)} is on: on the walk the scan is not shown that far. Put {letter(q)} nearer to its middle.</p>)}
      {hits && <p className='said' role='status'>Between {dotName(hits.dots[0], n)} and {dotName(hits.dots[1], n)} the way leads {hits.none ? 'right ' : ''}through {letter(hits.t)}{hits.none ? '. Like this visitors get the usual way instead' : ', and the picture whirls round'}. Move one of the two, or add a dot beside {letter(hits.t)}.</p>}
      <div className='pair'>
        <button aria-pressed={!!placing} onClick={() => { end(); put(placing ? { placing: undefined } : { placing: 'move', aim: true }) }}>Place {letter(t)} by a press</button>
        {all.length > 1 && <button onClick={() => { end(); removeTarget(c, t) }}>Remove {letter(t)}</button>}
      </div>
      <p className='soft'>{all.length > 1 ? `${letter(t)}: ${whoLooks(t, n)}. On the way from one target to the next the camera turns by itself.` : 'All dots look at A. A new target is for this dot alone, until you give it to others.'}</p>
      {all.length > 1 && t.dots.length < n && allowed(c, pointsOf(c).map((_, k) => k), t.at) && <button onClick={() => { const part = lookAll(c, t); if (part) change(c.id, part) }}>All dots look at {letter(t)}</button>}
    </div>
  )
}

// ---- where I was
/** What lies under the cross, if it is near enough to be meant. */
const under = (c: Ctx) => { const at = amid(); return at && at.distanceTo(c.mid) < c.size * 3 ? at : undefined }
const NOTHING = 'The cross is not on the scan. Turn or move the picture until it is.'
/** What did not work, with a way out: from far away the scan is hard to find again on a phone. */
const Said = ({ text, clear }: { text: string; clear: () => void }) => <p className='said' role='status'>{text}{text === NOTHING && <button onClick={() => { show('sphere'); clear() }}>Show the scan</button>}</p>
function Pin({ c }: { c: Ctx }) {
  const m = me(c)
  const [said, say] = useState('')
  return (<>
    <button className='go' onClick={() => { const at = under(c); say(at ? '' : NOTHING); if (at) change(c.id, setMe(c, at, 0.95)) }}>{m ? 'Put it here' : 'Put a pin here'}</button>
    <p className='soft'>It goes under the cross in the picture. Visitors never see it.</p>
    <Said text={said} clear={() => say('')} />
    {m && <Choice name='How sure' value={sureOf(m.sure)} options={[['sure', 'Sure'], ['about here', 'About here'], ['only a guess', 'A guess']]} onChange={(v) => change(c.id, setMe(c, undefined, v === 'sure' ? 0.95 : v === 'about here' ? 0.7 : 0.3))} />}
  </>)
}

// ---- water
function Ponds({ c }: { c: Ctx }) {
  useHandles((q) => q.pond)
  const l = listOf(c)
  const i = pondOf(c)
  const [said, say] = useState('')
  const add = () => { const p = under(c) && addPond(c); say(p ? '' : NOTHING); if (p) { change(c.id, p); put({ pond: l.length }) } }
  const span = round(Math.max(0.5, Math.min(6, c.size * 0.1)))
  return (<>
    {l.map((w, k) => (
      <div className={`pond${k === i ? ' on' : ''}`} key={k}>
        <button aria-pressed={k === i} onClick={() => put({ pond: k })}>{l.length > 1 ? `${k + 1}. ` : ''}{KINDS[w.kind]}</button>
        <label><input type='checkbox' checked={w.on !== false} onChange={(e) => change(c.id, setPond(c, k, { on: e.target.checked }))} />Shown</label>
        <button onClick={() => { change(c.id, dropPond(c, k)); put({ pond: 0 }) }} aria-label={`Remove ${KINDS[w.kind]}`}>Remove</button>
      </div>
    ))}
    {l[i] && (() => { const v = levelOf(c, i); const mid = levelOf(c, i, c.b) || v; return dial(c, 'Height', round(Math.min(mid - span, v)), round(Math.max(mid + span, v)), 0.01, (c, e) => levelOf(c, i, e), (c, y) => setLevel(c, i, y), (y) => `${y.toFixed(2)} m`) })()}
    {l.length < PONDS && <button className={l.length ? '' : 'go'} onClick={add}>Add water here</button>}
    {l.length < PONDS && <p className='soft'>It goes under the cross in the picture. Then drag it, its height or its edge.</p>}
    <Said text={said} clear={() => say('')} />
  </>)
}

// ---- fog
function Fog({ c }: { c: Ctx }) {
  return (<>
    {dial(c, 'Fog', 0, 1, 0.01, (_, e) => fog(e), (_, v) => setFog(v), (v) => (v ? `${Math.round(v * 100)}%` : 'None'))}
    {airOf(c.e.scene) > 0 && <p className='soft'>Only while the camera is low, and only behind the subject. If you set it here, it counts everywhere at this scan.</p>}
  </>)
}

// ---- which scan next
/** Opens a scan with the first part nobody is sure about. */
export function check(id: string, name: Name) {
  void open(id).then(() => { if (useStudio.getState().id === id) { useStudio.setState({ part: 'look', partOf: id, up: true }); put({ want: name }) } })
}
