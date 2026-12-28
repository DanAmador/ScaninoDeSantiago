import { type KeyboardEvent as Press, useEffect, useMemo, useRef, useState } from 'react'
import type { PlaceNode, World } from '../journey'
import { useStore } from '../store'
import { rigRef } from '../world/Scene'
import { Choice, Look, keepView, useUpright } from './Look'
import { API, type About, type Comment, type Shot, type Way } from './api'
import { toFree, toVisitor } from './camera'
import { Pick, Versions, useRise } from './Compare'
import { type Item, about, begun, choices, decided, note, openComments, sayOf, unsorted, useChanged, useDesk, useNone, wayLine, wayName } from './desk'
import { enter, everyCamera, hop, leave, nearest, openComment } from './photos'
import { type Part as Tab, now, tell, useStudio } from './state'
import { Mark } from './Mark'
import { Say, useAway } from './review/Review'
import { go, useQueue, walk } from './review/queue'
import { advice } from './move/Views'
import { drop } from './handles/history'
import type { About as Found } from './handles/about'
import { useFront } from './path/front'
import { ctx } from './handles/look'
import { ABOUT, isPart } from './handles/parts'
import { cutTo, offered, onlyIn } from './handles/sphere'
import { aboutOf } from './status/known'
import { ready } from './handles/ready'
import { useHandles } from './handles/store'
import { says } from './handles/table'
import { ONLINE, cuts, editable, open, save, setRaw, show, useWork } from './world'

const ALL: [Tab, string][] = [['versions', 'Versions'], ['look', 'Look'], ['photos', 'Photos'], ['comments', 'Comments'], ['facts', 'Facts']]

/** Everything about one place, beside its picture. */
export function Panel({ world, p, item, list, all, compare }: { world: World; p: PlaceNode; item: Item; list: Item[]; all: Item[]; compare?: Item }) {
  const queue = useQueue((q) => q.on)
  const { row } = item
  const from = useStudio((q) => q.from)
  const TABS = row && row.ways.length + +item.live > 1 ? ALL : ALL.slice(1)
  const chosen = useStudio((q) => q.part)
  const up = useStudio((q) => q.up)
  const setTab = (part: Tab) => tell({ part, up: true })
  // Where versions still wait for a decision, they come first.
  const wait = !!row && choices(row).length > 1 && !decided(row)
  useEffect(() => {
    if (now().partOf === p.id) return
    // From "Open comments" one comes for these.
    const talk = now().tab === 'talk' && openComments(row).length > 0
    tell((q) => ({ partOf: p.id, up: false, part: talk ? 'comments' : wait ? 'versions' : q.part === 'versions' ? 'look' : q.part }))
    if (talk) lift()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id])
  const tab = TABS.some(([t]) => t === chosen) ? chosen : 'look'
  const el = useRise()
  const way = useStudio((q) => q.way)
  // Those that were pointed out have a box of their own beside them.
  const mark = useStudio((q) => (q.mark?.box ? undefined : q.mark))
  const moved = useWork((q) => q.moved.includes(p.id))
  const waiting = openComments(row).length
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus({ preventScroll: true }), [p.id])
  // A marked spot is there to be written about.
  useEffect(() => {
    // While versions are compared a press may just have been a slip: then a button at the spot leads there.
    if (!mark || now().part === 'versions') return
    setTab('comments')
    lift(true)
  }, [mark])
  const top = useRef<HTMLDivElement>(null)
  /** On phones the panel is low: what was asked for comes up to its upper edge. always: on wide screens too, for a form that needs the room. */
  const lift = (always = false) => {
    if (always || matchMedia('(max-width: 800px)').matches) requestAnimationFrame(() => top.current?.parentElement?.scrollTo({ top: top.current.offsetHeight }))
  }
  // From "Comment here", with the panel low until then.
  useEffect(() => { if (mark && chosen === 'comments') lift(true) }, [chosen === 'comments'])
  const turnTo = (t: Tab) => {
    setTab(t)
    lift()
  }

  // One without a splat is in no list to go through: from there on along the walk.
  const others = list.some((q) => q.id !== p.id)
  if (!row && !others) list = [...all.filter((q) => q.open && q.id !== p.id), item].sort((a, b) => a.s - b.s)
  const i = list.findIndex((q) => q.id === p.id)
  const step = (d: 1 | -1) => {
    // While all are being reviewed the arrows go the same way as there.
    if (queue && row) return go(walk(all), d)
    const to = list[i < 0 ? 0 : (i + d + list.length) % list.length]
    if (to) void open(to.id)
  }
  const alone = !(queue && row) && !list.some((q) => q.id !== p.id)
  const keys = (e: Press) => {
    const at = TABS.findIndex(([t]) => t === tab)
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    const to = TABS[(at + d + TABS.length) % TABS.length][0]
    turnTo(to)
    document.getElementById('tab-' + to)?.focus()
  }
  return (
    <aside className='panel' aria-label={item.name} ref={el}>
      <div className='top' ref={top}>
        <nav>
          <button className='back' onClick={from === 'board' ? toBoard : toMap} aria-label={from === 'board' ? 'Back to all splats' : 'Back to the map'}><Arrow /><span>{from === 'board' ? 'Back to all splats' : 'Back to the map'}</span></button>
          <button className='turn' disabled={alone} onClick={() => step(-1)} aria-label='Previous splat' title='Previous splat'><Arrow /></button>
          <button className='turn' disabled={alone} onClick={() => step(1)} aria-label='Next splat' title='Next splat'><Arrow right /></button>
          {(queue || tab === 'versions') && <button className='pull' aria-expanded={up} onClick={() => { if (up) el.current?.scrollTo({ top: 0 }); tell({ up: !up }) }}>{up ? 'Less' : 'More'}</button>}
        </nav>
        <h2 ref={title} tabIndex={-1}>{item.name}</h2>
        <p className='why'><Mark group={item.group} live={item.live} phone={item.phone} />{about(item)}</p>
        {moved && <p className='tell'>This splat was placed again after its view was saved. Please look at it once more.</p>}
        {!queue && compare && !unsorted(row) && row && !item.phone && <button className='onward' onClick={() => void open(compare.id)}>Next to compare: {compare.name}</button>}
        {row && !item.phone && <Showing item={item} way={way} />}
      </div>
      <div className='tabs' role='tablist' aria-label='About this splat' onKeyDown={keys}>
        {TABS.map(([t, name]) => (
          <button key={t} id={'tab-' + t} role='tab' aria-selected={t === tab} aria-controls='tab-body' tabIndex={t === tab ? 0 : -1} onClick={() => turnTo(t)}>
            {name}
            {t === 'comments' && waiting > 0 && <b aria-label={`, ${waiting} open`}>{waiting}</b>}
          </button>
        ))}
      </div>
      <div className='body' id='tab-body' role='tabpanel' aria-labelledby={'tab-' + tab} key={p.id + tab}>
        {tab === 'versions' ? <Versions item={item} /> : tab === 'look' ? <Look p={p} /> : tab === 'photos' ? <Photos p={p} /> : tab === 'comments' ? <Comments item={item} /> : <Facts world={world} p={p} item={item} />}
      </div>
      <SaveBar id={p.id} />
    </aside>
  )
}

/** Back to the row one came from, see Status.tsx. */
const toBoard = () => tell({ screen: 'board' })
/** Back to where the map was left. After a link the walk itself stands in this scan: then the whole route is the map. */
function toMap() {
  tell({ screen: 'map' })
  if (rigRef.current?.visiting) rigRef.current.toOverview()
}

/** Which version is on screen, in one plain line. */
function Showing({ item, way }: { item: Item; way?: string }) {
  const row = item.row!
  const w = row.ways.find((x) => x.way === way)
  return (
    <div className='showing'>
      <strong>{wayName(way)}</strong>
      {way !== undefined && way === row.pick?.way && <Pick />}
      {w && <small>{wayLine(row, w)}</small>}
      {row.ways.length === 1 && !item.live && <small>Only one version so far, so there is nothing to compare.</small>}
    </div>
  )
}

/** Stays in sight while something is not saved, whatever tab is open. */
function SaveBar({ id }: { id: string }) {
  const changed = useChanged(id)
  const [state, setState] = useState<{ busy?: boolean; text?: string; fine?: boolean }>({})
  useEffect(() => setState({}), [id])
  useEffect(() => { if (changed) setState((s) => (s.busy ? s : {})) }, [changed])
  // Good news goes away by itself, bad news stays.
  useEffect(() => {
    if (!state.fine) return
    const t = setTimeout(() => setState({}), 6000)
    return () => clearTimeout(t)
  }, [state])
  if (!changed && !state.text) return null
  const keep = async () => {
    setState({ busy: true })
    const wrong = await save(id)
    setState({ text: says(wrong) || 'Saved. It goes online the next time the site is published.', fine: !wrong })
  }
  return (
    <div className='savebar' role='status'>
      <p>{state.text ?? (state.busy ? 'Saving…' : 'Changed, not saved')}</p>
      {changed && (
        <div className='pair'>
          <button onClick={() => { drop(id); setState({}) }} disabled={state.busy}><span className='long'>Back to what was saved</span><span className='short'>Back to saved</span></button>
          <button className='go' onClick={() => void keep()} disabled={state.busy}>Save</button>
        </div>
      )}
    </div>
  )
}

// ---- photos
function Photos({ p }: { p: PlaceNode }) {
  const shots = useStudio((q) => q.shots)
  const frames = useStudio((q) => q.frames)
  const shot = useStudio((q) => q.shot)
  useStudio((q) => q.way)
  const tall = useUpright()
  const [said, say] = useState('')
  useEffect(() => { if (shot >= 0) say('') }, [shot])
  if (!shots.length) return <p className='soft'>{p.id.startsWith('drone') ? 'The photos of this place are not here yet.' : 'Phone scans have no single photos to compare with.'}</p>
  return (
    <div className='stack'>
      <p>{shots.length} photos, standing where the drone took them.</p>
      <button className='go' disabled={shot >= 0} onClick={() => enter(nearest())}>Photo of this view</button>
      {shot >= 0 && editable(p.id) && <button onClick={() => say(keepView(p.id, tall))}>{tall ? 'Phones arrive with this view' : 'Arrive with this view'}</button>}
      <p className='said' role='status'>{said}</p>
      <button aria-pressed={frames} onClick={() => tell({ frames: !frames })}>{frames ? 'Hide cameras' : 'Show cameras'}</button>
      <button onClick={() => everyCamera()}>See all cameras</button>
      <p className='soft'>{shot >= 0 ? 'Fade between the splat and the photo below the picture. Scroll or pinch to zoom, press to mark a spot. "Raw splat" is the fairest comparison.' : 'Press a yellow frame in the picture to look through that camera.'}</p>
    </div>
  )
}

/** Over the picture, while looking through a camera. */
export function PhotoBar() {
  const { shot, shots, fade, blank } = useStudio()
  if (shot < 0) return null
  return (
    <div className='photobar'>
      <button onClick={() => hop(-1)} aria-label='Previous photo'><Arrow /></button>
      <span role='status'>{blank ? 'Photo missing' : `${shot + 1} of ${shots.length}`}</span>
      <button onClick={() => hop(1)} aria-label='Next photo'><Arrow right /></button>
      <label>
        Splat
        <input type='range' min={0} max={1} step={0.01} value={fade} style={{ '--at': `${fade * 100}%`, '--from': '0%' } as React.CSSProperties} aria-label='Fade between the splat and the real photo' onChange={(e) => tell({ fade: +e.target.value })} />
        Photo
      </label>
      <button className='leave' onClick={() => leave()} aria-label='Leave photo'><span>Leave photo</span><i aria-hidden>✕</i></button>
    </div>
  )
}

// ---- comments
function Comments({ item }: { item: Item }) {
  const { id, row } = item
  const way = useStudio((q) => q.way)
  const mark = useStudio((q) => q.mark)
  // What was said comes first. The form is there once something is begun, or when it is asked for.
  const words = useDesk((q) => begun(q, id))
  const [asked, ask] = useState(false)
  const [said, say] = useState('')
  if (!row) return <p className='soft'>{item.phone ? 'What was said about it is on the laptop, which does not answer now.' : 'This one is not trained yet, so there is nothing to say about it.'}</p>
  const send = async (work: () => Promise<string>) => {
    say('Saving…')
    say(await work())
  }
  const part = (title: string, l: [Comment, number][]) => !!l.length && (
    <>
      <h3>{title}</h3>
      <ul className='said-list'>
        {l.map(([c, i]) => (
          <li key={c.n} className={c.solved ? 'done' : ''}>
            <button className='see' onClick={() => void openComment(c)}>
              <span>{i}. {!!c.reasons?.length && <em>{sayOf({ text: '', reasons: c.reasons })}{c.text && '. '}</em>}{c.text}</span>
              <small>{c.way !== (way ?? ONLINE) ? `About "${wayName(c.way)}"` : c.photo ? 'On a photo' : c.spot ? 'On the splat' : aboutOf(c) ? `About ${c.part ? ABOUT[c.part].name.toLowerCase() : 'the whole scan'}` : 'About this view'}{(c.view || c.part || c.spot || c.photo) && ', press to see it'}</small>
            </button>
            <button className='tick' aria-pressed={!!c.solved} aria-label={c.solved ? 'Solved, press to open it again' : 'Mark as solved'} title={c.solved ? 'Solved, press to open it again' : 'Mark as solved'} onClick={() => void send(() => note({ id, way: c.way, solve: c.n, on: !c.solved }))}>✓</button>
            <Remove onRemove={() => void send(() => note({ id, way: c.way, remove: c.n }))} />
          </li>
        ))}
      </ul>
    </>
  )
  const all = row.comments.map((c, i): [Comment, number] => [c, i + 1])
  return (
    <div className='stack'>
      {mark?.box ? <p className='soft'>You are writing beside the picture.</p> : (mark || words || asked) && <Say item={item} asked={asked} onSaved={() => ask(false)} />}
      <p className='said' role='status'>{said}</p>
      {part('Open', all.filter(([c]) => !c.solved))}
      {part('Solved', all.filter(([c]) => c.solved))}
      {!all.length && <p className='soft'>No comments yet. Press a spot in the picture to say something about it.</p>}
      {!mark && !words && !asked && <button onClick={() => ask(true)}>Write a comment</button>}
    </div>
  )
}

/** Deleting cannot be undone, so it asks once in the same place. */
function Remove({ onRemove }: { onRemove: () => void }) {
  const [sure, setSure] = useState(false)
  useEffect(() => {
    if (!sure) return
    const t = setTimeout(() => setSure(false), 4000)
    return () => clearTimeout(t)
  }, [sure])
  return <button className={sure ? 'sure' : 'x'} aria-label={sure ? 'Yes, delete this comment' : 'Delete this comment'} title='Delete this comment' onClick={() => (sure ? onRemove() : setSure(true))}>{sure ? 'Delete?' : '✕'}</button>
}

// ---- facts
const logs = new Map<string, Promise<About | undefined>>()
const log = (id: string) => {
  if (!logs.has(id)) logs.set(id, fetch(`${API}about?id=${id}`).then((r) => (r.ok ? r.json() : undefined)).catch(() => void logs.delete(id)))
  return logs.get(id)!
}
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)
const time = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`)
const WIND = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
type Line = [string, React.ReactNode]
const spot = (at?: [number, number] | null) =>
  at ? <a target='_blank' rel='noreferrer' href={`https://www.openstreetmap.org/?mlat=${at[0]}&mlon=${at[1]}#map=17/${at[0]}/${at[1]}`}>{at[0].toFixed(5)}, {at[1].toFixed(5)}</a> : 'not recorded'

function Facts({ world, p, item }: { world: World; p: PlaceNode; item: Item }) {
  const [about, setAbout] = useState<About>()
  const { shot, shots, way } = useStudio()
  useEffect(() => {
    let over = false
    if (p.id.startsWith('drone')) void log(p.id).then((a) => !over && setAbout(a))
    return () => void (over = true)
  }, [p.id])
  const s = shot >= 0 ? shots[shot] : undefined
  const taken = s && about?.photos[s.name]
  const [known, setKnown] = useState<Found>()
  useEffect(() => {
    let over = false
    setKnown(undefined)
    void ready(p.id, p.transform, p.pass).then((r) => !over && setKnown(r.about))
    return () => void (over = true)
  }, [p])
  return (
    <div className='stack'>
      {s && <Lines title='This photo' lines={taken ? ofPhoto(s, taken) : [['Name', s.name]]} />}
      {known?.sheets.map(([title, lines]) => <Lines key={title} title={title} lines={lines} />)}
      <Lines title={way === undefined ? 'This splat, on the site now' : 'This splat'} lines={ofSplat(world, p, item.row?.ways.find((w) => w.way === way), item)} />
      {about && !!about.clips.length && <Lines title='The flight' lines={ofFlight(about).filter(([k]) => !known?.count || !['Filmed', 'Time', 'From your route'].includes(k as string))} />}
    </div>
  )
}
function Lines({ title, lines }: { title: string; lines: Line[] }) {
  return (
    <section className='lines'>
      <h3>{title}</h3>
      <dl>{lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  )
}
function ofPhoto(s: Shot, a: About['photos'][string]): Line[] {
  // The way the photo looks: (0, 0, -1), turned. The splat's axes are east, north, up.
  const [x, y, z, w] = s.turn
  const d = [-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y))]
  const face = ((Math.atan2(d[0], d[1]) * 180) / Math.PI + 360) % 360
  const up = Math.round((Math.asin(Math.max(-1, Math.min(1, d[2]))) * 180) / Math.PI)
  return [
    ['Time', a.time],
    ['Position', spot(a.at)],
    ['Above take-off', `${a.high.toFixed(1)} m`],
    ['Facing', `${WIND[Math.round(face / 45) % 8]}, ${Math.round(face) % 360}°`],
    ['Camera tilt', up < 0 ? `${-up}° down` : up ? `${up}° up` : 'level'],
    ['Exposure', [`${a.shutter} s`, a.f && `f/${a.f}`, a.iso && `ISO ${a.iso}`].filter(Boolean).join(', ')],
  ]
}
function ofSplat(world: World, p: PlaceNode, w: Way | undefined, item: Item): Line[] {
  const info = p.splat && world.info[p.splat.url]
  const out: Line[] = []
  const count = (n: number) => n.toLocaleString('en-GB')
  if (w?.cut) out.push(['Points on the site', count(w.cut.points)], ['Points trained', count(w.cut.all)], ['Size on the site', `${(w.cut.bytes / 1e6).toFixed(1)} MB`])
  else if (info) out.push(['Points', count(info.points)])
  if (w) out.push(['Photos', String(w.frames)], ['Size as trained', `${w.megabytes.toFixed(1)} MB`], ['Training', `${Math.round(w.minutes)} min`], ['Finished', new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(w.at * 1000)])
  else if (info) out.push(['Size', `${(info.bytes / 1e6).toFixed(1)} MB`])
  const by = p.fitted
  out.push(['Placed', by ? (by.by === 'map' ? `Fitted to the map, within ${by.within} m` : `By GPS, within ${by.within} m`) : p.id.startsWith('drone') ? 'By the drone’s GPS' : 'By GPS, size and direction estimated'])
  out.push(['On the site', item.live ? 'yes' : 'not yet'])
  return out
}
function ofFlight(a: About): Line[] {
  const c = a.clips
  const once = (l: string[]) => [...new Set(l)]
  return [
    ['Stage', `${a.day}${a.from ? `, ${a.from} to ${a.to}` : ''}`],
    ['Filmed', once(c.map((x) => x.day)).join(', ')],
    ['Time', once(c.map((x) => x.start + (x.sure ? '' : ' (estimated)'))).join(', ')],
    ['Position', spot(a.at)],
    ['From your route', km(a.off)],
    ['Flights', `${c.length}, ${time(c.reduce((n, x) => n + x.seconds, 0))}`],
    ['Flown', km(c.reduce((n, x) => n + x.flown, 0))],
    ['Highest', `${Math.round(Math.max(...c.map((x) => x.top)))} m above take-off`],
  ]
}

// ---- on the picture
export function Tools({ item }: { item: Item }) {
  const { raw, camera, guest, shape } = useStudio()
  const inside = cuts(item.id)
  const own = !!item.row && !item.phone
  const [open_, fold] = useState(false)
  return (
    <div className='tools'>
      <div className='menu'>
        {/* What is not as usual stands on the button itself. */}
        <button aria-expanded={open_} aria-pressed={raw || guest} onClick={() => fold(!open_)}>{[raw && 'Raw splat', guest && camera !== 'photo' && 'Limits of a visitor'].filter(Boolean).join(', ') || 'Picture'}</button>
        {open_ && (
          <div role='group' aria-label='Picture'>
            <Choice name='Picture' value={raw ? 'raw' : 'site'} options={[['site', 'As on the site'], ['raw', 'Raw splat']]} onChange={(v) => setRaw(v === 'raw')} />
            {camera !== 'photo' && <Choice name='Camera' value={guest ? 'visitor' : 'free'} options={[['free', 'Move freely'], ['visitor', 'Limits of a visitor']]} onChange={(v) => (v === 'free' ? toFree() : toVisitor(true))} />}
          </div>
        )}
      </div>
      <div className='only'>
        <Choice name='How much of the splat' value={inside ? 'in' : 'all'} options={[['in', 'Only inside the sphere', 'Sphere'], ['all', 'Everything', 'All']]} onChange={(v) => onlyIn(v === 'in')} />
        <kbd aria-hidden>B</kbd>
        {offered(item.id) && <button className='go' onClick={() => { const c = ctx(); if (c) cutTo(c) }}>Cut to this sphere</button>}
      </div>
      <span className='gap' />
      <button className='shape' aria-pressed={shape === 'phone'} onClick={() => tell({ shape: shape === 'phone' ? 'wide' : 'phone' })}>Phone shape</button>
      <button className='hide' aria-label='Hide panel' onClick={() => tell({ bare: true })}><span className='long'>Hide panel</span><svg className='arrow short' viewBox='0 0 20 20' aria-hidden><path d='M4 7.5l6 6 6-6' /></svg></button>
      {raw && !own && <p className='remark'>Phone scans have no raw file. This is the published one, without land and settings.</p>}
    </div>
  )
}

/** What is going on in the picture: loading, or a splat that does not come. */
export function Loading({ item }: { item: Item }) {
  const part = useHandles((q) => q.key)
  const { id } = item
  const share = useStore((q) => q.loading[id])
  const away = useAway(id)
  const none = useNone(id)
  const front = useFront((q) => q.on?.id === id)
  const failed = useStore((q) => q.failed[id])
  const ready = useStore((q) => q.ready)
  const { line, trouble } = useWork()
  const { way, camera, guest, blind } = useStudio()
  if (failed || trouble)
    return (
      <div className='loading' role='alert'>
        <p>{trouble || 'This splat could not be loaded.'}</p>
        <button className='go' onClick={() => void show(way)}>Try again</button>
      </div>
    )
  // It would be waited for in vain. All else can be looked at and set.
  if (none) return camera === 'photo' ? null : <p className='advice none' role='status'><strong>No splat yet.</strong> {item.why}</p>
  if (away)
    return (
      <div className='loading' role='status'>
        <p>{line ? `${line}…` : !ready ? 'Preparing the land…' : share ? `Loading the splat, ${Math.round(share * 100)}%` : 'Getting the splat ready…'}</p>
        <progress max={1} value={share ?? 0} aria-label='Loaded' />
      </div>
    )
  if (camera === 'photo' || blind) return null
  // With one of the five parts open a press in the picture belongs to it.
  return <p className='advice'>{front && 'What stands before the path is left out until you go nearer. '}{part === 'path' ? advice(guest).replace('to mark a spot', 'the line to go there') : isPart(part) ? advice(guest).replace(/, (click|tap) to mark a spot/, '') : advice(guest)}</p>
}

/** Numbers on the picture, one for each open comment. photos.ts puts them in their places. */
export function usePins(item?: Item) {
  const mark = useStudio((q) => q.mark)
  const way = useStudio((q) => q.way) ?? ONLINE
  const slip = useStudio((q) => q.part === 'versions' && !q.bare && !q.mark?.box)
  return useMemo(() => {
    const own = item?.row?.comments.map((c, i) => ({ c, i: i + 1 })).filter(({ c }) => !c.solved && (c.spot || c.photo)) ?? []
    return [
      ...own.map(({ c, i }) => <button key={c.n} hidden data-n={c.n} className={c.way === way ? undefined : 'other'} title={(c.way === way ? '' : `About "${wayName(c.way)}", not this version. `) + sayOf(c)} aria-label={`Comment ${i}${c.way === way ? '' : `, about "${wayName(c.way)}"`}: ${sayOf(c)}`} onClick={() => void openComment(c)}>{i}</button>),
      ...(mark ? [slip ? <button key='say' hidden data-n='new' className='new say' onClick={() => { tell({ part: 'comments', up: true }) }}>Comment here</button> : <span key='new' hidden data-n='new' className='new'>+</span>] : []),
    ]
  }, [item?.row, mark, slip, way])
}

export const Arrow = ({ right }: { right?: boolean }) => (
  <svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d={right ? 'M7.5 4l6 6-6 6' : 'M12.5 4l-6 6 6 6'} /></svg>
)
