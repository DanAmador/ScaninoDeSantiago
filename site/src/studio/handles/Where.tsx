import { useEffect, useState } from 'react'
import { DATA_BASE } from '../../config'
import type { BuildingNode, PlaceNode, World } from '../../journey'
import { houseOf, insideOf } from '../../ui/words'
import { Choice } from '../Look'
import { API, type Answer, type Near, type Tell } from '../api'
import { now } from '../state'
import { answer, answers, useAnswers } from '../world'
import { Whose } from './Five'
import { change } from './history'
import type { Ctx } from './look'
import { back, changed, find } from './table'

/** "Where was this?": outside, inside or under a roof, and in which building. A name is only ever a suggestion until somebody has said Yes to
 *  it; until then visitors read "Indoors, <village>". Answers about a building are saved at once, and "Undo" takes them back. */

/** What could be said about the building of this scan: a new name for its own one, or that it was made in one that is known already. */
interface Idea {
  name: string
  the: boolean
  osm?: string
  at?: [number, number]
  /** A building that is there already. */
  id?: string
  why?: string
}
/** The answers of this window, the last one last. */
const past: { of: string; back: Tell }[] = []
const slug = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
const alone = (id: string) => `house-${id}`

/** The same again as it was, for "Undo". */
function before(t: Tell, all: Record<string, Answer>): Tell {
  const was = all[t.id] ?? {}
  return {
    id: t.id,
    ...(t.set && { set: Object.fromEntries(Object.keys(t.set).map((k) => [k, was[k as keyof Answer] ?? null])) }),
    ...(t.homes && { homes: Object.fromEntries(Object.keys(t.homes).map((id) => [id, now().saved[id]?.scene?.inside ?? null])) }),
  }
}

export function Where({ c }: { c: Ctx }) {
  const [on, open] = useState(false)
  const { all } = useAnswers()
  const [near, found] = useState<Near>()
  const [idea, ask] = useState<Idea>()
  const [free, type] = useState(false)
  const [again, change_] = useState(false)
  const [said, say] = useState('')
  const [busy, work] = useState(false)
  const item = find('setting')!
  const p = c.p
  const setting = c.e.scene?.setting ?? 'outdoor'
  const b = setting === 'indoor' ? p.of : undefined
  const own = b && all[b.id]
  // Said by somebody: a name, or that nobody knows.
  const answered = !!own && own.named !== undefined
  useEffect(() => {
    void answers().catch(() => {})
    if (setting === 'indoor') fetch(`${API}houses?id=${p.id}`).then((r) => r.json()).then((n: Near) => found(n), () => {})
  }, [p.id, setting])

  const tell = async (...list: Tell[]) => {
    work(true)
    say('')
    let wrong = ''
    for (const t of list) {
      const undo = before(t, useAnswers.getState().all)
      wrong = await answer(t)
      if (wrong) break
      past.push({ of: p.id, back: undo })
    }
    say(wrong || 'Saved. Visitors see it once the site is built and put online again.')
    ask(undefined)
    type(false)
    change_(!!wrong)
    work(false)
  }
  const undo = async () => {
    const last = past.at(-1)
    if (!last) return
    work(true)
    const wrong = await answer(last.back)
    if (!wrong) past.pop()
    say(wrong || 'Taken back.')
    work(false)
  }
  /** Yes to one of them. */
  const take = (q: Idea) => {
    if (q.id) return void tell({ id: q.id, homes: { [p.id]: q.id } })
    const set = { name: q.name, the: q.the, named: true, osm: q.osm ?? null, at: q.at ?? null }
    // The only room there is: its building gets the name. Else it moves into another one.
    if (b && b.rooms.length === 1) return void tell({ id: b.id, set })
    const id = slug(q.name) || alone(p.id)
    void tell({ id, set, homes: { [p.id]: id } })
  }
  // A building whose id was made from the name that is taken back is left behind with it.
  const unknown = () => b && void (b.rooms.length > 1 || (own?.name && slug(own.name) === b.id) ? tell({ id: alone(p.id), set: { named: false }, homes: { [p.id]: alone(p.id) } }) : tell({ id: b.id, set: { name: null, the: null, named: false, osm: null, at: null } }))

  const state = changed(item, c) || answered ? 'yours' : b && !b.name ? 'unsure' : 'auto'
  const together = b && b.rooms.length > 1 && !answered
  const reading = b ? [insideOf(p)!.line, insideOf(p)!.room].filter(Boolean).join(', ') : setting === 'indoor' ? 'Inside' : setting === 'covered' ? 'Under a roof' : 'Outside'
  return (
    <div className='five where'>
      <section className={on ? 'open' : ''} data-part='where'>
        <h3><button aria-expanded={on} onClick={() => { open(!on); ask(undefined) }}>
          <b>Where was this?</b><Whose state={state} />
          <span>Outside, inside, and in which building.</span>
          <em>{reading}</em>
        </button></h3>
        {on && (
          <div className='within'>
            <Choice name='Where was this?' value={setting} options={item.choice!.options} onChange={(v) => { change(p.id, item.choice!.put(v, c)); say(''); ask(undefined) }} />
            {changed(item, c) && <p className='usual'><span>Automatic: {item.read(c, c.b)}.</span><button onClick={() => change(p.id, back(item, c))}>Reset</button></p>}
            {setting === 'indoor' && !b && <p>Save this first. Then you can say which building it was.</p>}
            {b && <>
              {together && <Together b={b} world={c.world} busy={busy} yes={() => void tell({ id: b.id, set: { named: true } })} no={() => void tell({ id: b.id, homes: Object.fromEntries(b.rooms.map((q) => [q.id, alone(q.id)])) })} />}
              {!together && <>
                <h4>Which building?</h4>
                {answered && !again
                  ? <p className='usual'><span>{b.name ? `You said: ${b.name}.` : 'You said that you do not know. Visitors read:'} {!b.name && houseOf(b)}</span><button onClick={() => change_(true)}>Change</button></p>
                  : idea ? <Sure key={idea.name} idea={idea} busy={busy} yes={take} no={() => ask(undefined)} />
                  : free ? <Free p={p} near={near} no={() => type(false)} next={(q) => { type(false); ask(q) }} />
                  : <List b={b} world={c.world} near={near} busy={busy} pick={ask} other={() => type(true)} unknown={unknown} />}
              </>}
              {!b.name && !answered && <p className='soft'>Visitors read “{houseOf(b)}” until you say Yes to a name.</p>}
            </>}
            {past.length > 0 && past.at(-1)!.of === p.id && <button disabled={busy} onClick={() => void undo()}>Undo the last answer</button>}
            {own && !busy && <button className='quiet' onClick={() => void tell({ id: b.id, set: { name: null, the: null, named: null, osm: null, at: null, order: null }, homes: Object.fromEntries(b.rooms.map((q) => [q.id, null])) })}>Reset all answers about this building</button>}
            <p className='said' role='status'>{said}</p>
          </div>
        )}
      </section>
    </div>
  )
}

/** One question for all rooms of a building. */
function Together({ b, busy, yes, no }: { b: BuildingNode; world: World; busy: boolean; yes: () => void; no: () => void }) {
  return (
    <div className='together'>
      <h4>All in {b.the ? 'the ' : ''}{b.name ?? 'one building'}?</h4>
      <ul>{b.rooms.map((q) => <li key={q.id}><img src={`${DATA_BASE}stills/${q.id}.webp`} alt='' width={400} height={300} /><span>{q.name}</span></li>)}</ul>
      <div className='pair'>
        <button disabled={busy} onClick={no}>Each on its own</button>
        <button disabled={busy} className='go' onClick={yes}>Yes</button>
      </div>
    </div>
  )
}

/** Suggestions first, then what is known already, then what the map has nearby. */
function List({ b, world, near, busy, pick, other, unknown }: { b: BuildingNode; world: World; near?: Near; busy: boolean; pick: (q: Idea) => void; other: () => void; unknown: () => void }) {
  const [more, all] = useState(false)
  const known = world.buildings.filter((q) => q.name && q !== b && Math.hypot(q.rooms[0].x - b.rooms[0].x, q.rooms[0].z - b.rooms[0].z) < 3000)
  const names = new Set([...(near?.suggested ?? []).map((s) => s.name), ...known.map((q) => q.name)])
  const said = new Set(near?.suggested.map((s) => s.osm))
  const houses = (near?.houses ?? []).filter((h) => h.name && !said.has(h.osm) && !names.has(h.name) && names.add(h.name))
  const kind = (k: string) => k.replaceAll('_', ' ')
  return (
    <div className='choose'>
      {near?.suggested.map((s) => <button key={s.name} onClick={() => pick(s)}><b>{s.name}</b><small>Suggestion</small></button>)}
      {known.map((q) => <button key={q.id} onClick={() => pick({ id: q.id, name: q.name!, the: !!q.the, why: 'You have used this one already.' })}><b>{q.name}</b><small>used already</small></button>)}
      {houses.slice(0, more ? 40 : 4).map((h) => <button key={h.osm + h.name} onClick={() => pick({ name: h.name!, the: false, osm: h.osm, at: h.at, why: `On the map, ${h.off} m from where the scan lies.` })}><b>{h.name}</b><small>{[kind(h.kind), `${h.off} m`].filter(Boolean).join(', ')}</small></button>)}
      {houses.length > 4 && !more && <button className='quiet' onClick={() => all(true)}>{houses.length - 4} more nearby</button>}
      <button onClick={other}><b>Another one</b><small>type its name, or press a house</small></button>
      <button disabled={busy} onClick={unknown}><b>I don’t know</b></button>
    </div>
  )
}

/** Nothing is saved before this Yes. */
function Sure({ idea, busy, yes, no }: { idea: Idea; busy: boolean; yes: (q: Idea) => void; no: () => void }) {
  const [the, say] = useState(idea.the)
  return (
    <div className='tell' role='group' aria-label='Is this right?'>
      <p><b>Is this right?</b></p>
      <p>Visitors will read: “Inside {the ? 'the ' : ''}{idea.name}”.</p>
      {idea.why && <p className='soft'>{idea.why}</p>}
      {!idea.id && <label className='article'><input type='checkbox' checked={the} onChange={(e) => say(e.target.checked)} /> with “the” before it</label>}
      <div className='pair'>
        <button disabled={busy} onClick={no}>No</button>
        <button disabled={busy} className='go' onClick={() => yes({ ...idea, the })}>Yes</button>
      </div>
    </div>
  )
}

/** Any other name, and the house on a small plan. */
function Free({ p, near, next, no }: { p: PlaceNode; near?: Near; next: (q: Idea) => void; no: () => void }) {
  const [name, write] = useState('')
  const [house, choose] = useState<Near['houses'][number]>()
  const R = 60
  const k = 111320 * Math.cos((p.position[1] * Math.PI) / 180)
  const flat = (r: [number, number][]) => r.map(([lon, lat]) => `${((lon - p.position[0]) * k).toFixed(1)},${(-(lat - p.position[1]) * 111132).toFixed(1)}`).join(' ')
  const plan = [...new Map((near?.houses ?? []).filter((h) => h.outline && h.off < R).map((h) => [h.osm, h])).values()]
  return (
    <div className='another'>
      <label>Its name<input className='words' value={name} maxLength={80} onChange={(e) => write(e.target.value)} /></label>
      {plan.length > 0 && <>
        <p className='soft'>Press the house, if you know it. The dot is where the phone thought it was.</p>
        <svg viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`} role='group' aria-label='Houses on the map, north is up'>
          {plan.map((h) => <polygon key={h.osm} points={flat(h.outline!)} className={h === house ? 'on' : ''} tabIndex={0} role='button' aria-pressed={h === house} aria-label={h.name ?? `House, ${h.off} m away`}
            onClick={() => { choose(h === house ? undefined : h); if (h.name && !name) write(h.name) }} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose(h === house ? undefined : h))} />)}
          <circle r={1.8} />
        </svg>
      </>}
      <div className='pair'>
        <button onClick={no}>Back</button>
        <button className='go' disabled={!name.trim()} onClick={() => next({ name: name.trim(), the: false, osm: house?.osm, at: house?.at })}>Next</button>
      </div>
    </div>
  )
}
