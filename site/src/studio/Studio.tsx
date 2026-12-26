import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { DATA_BASE } from '../config'
import type { World } from '../journey'
import { useStore } from '../store'
import { Blind, Strip } from './Compare'
import { Loading, Panel, PhotoBar, Tools, usePins } from './Place'
import { API, type Group } from './api'
import { glass } from './camera'
import { GROUPS, type Item, about as aboutItem, begun, differs, items, nextOf, ofKind, openComments, refresh, unsorted, useDesk, within, wrongs } from './desk'
import { Choice } from './Look'
import { Mark } from './Mark'
import { Box, Pointing, Review, useQuiet } from './review/Review'
import { Hands } from './handles/Hands'
import { Whose, check } from './handles/Five'
import { ABOUT, NAMES, doubts, stateOf } from './handles/parts'
import { useHandles } from './handles/store'
import { Views } from './move/Views'
import { pins } from './photos'
import { comparing, now, tell, useStudio } from './state'
import { base, dots, open, open as visit } from './world'

export default function Studio({ world }: { world: World }) {
  const { rows, later, screen, id, bare, shape, tab, kind, camera, blind, part, up, pointing, mark } = useStudio()
  const quiet = useQuiet()
  const all = useMemo(() => items(world, rows, later), [world, rows, later])
  const preview = useHandles((q) => q.preview)
  const item = screen === 'place' ? all.find((q) => q.id === id) : undefined
  const p = id ? world.byId.get(id) : undefined

  useEffect(() => {
    const ask = () => document.visibilityState === 'visible' && void refresh()
    const t = setInterval(ask, 15000)
    document.addEventListener('visibilitychange', ask)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [])
  const on = useStudio((s) => comparing(s))
  // The page around the studio is arranged by css.
  useEffect(() => {
    // On phones: the panel is low while versions are compared.
    Object.assign(document.body.dataset, { screen, bare: String(bare), shape, low: String(!!blind || (part === 'versions' && !up)), comparing: String(on), pointing: String(pointing) })
  }, [screen, bare, shape, blind, part, up, on, pointing])
  // Opened from the map or by a link: Previous and Next go through its own group.
  const group = item?.group
  useEffect(() => {
    const { tab: at } = useStudio.getState()
    if (group && !all.some((q) => within(q, at) && q.id === id)) tell({ tab: group })
    if (item && !ofKind(item, useStudio.getState().kind)) tell({ kind: 'all' })
    // Not when the verdict changes the group: the next one of the old group should follow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  // A pinch belongs to the picture, never to the page, wherever it begins. Safari asks in its own way.
  useEffect(() => {
    const no = (e: Event) => e.preventDefault()
    // Two fingers on two different things are a pinch as well.
    const two = (e: TouchEvent) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault() }
    for (const g of ['gesturestart', 'gesturechange']) addEventListener(g, no, { passive: false })
    addEventListener('touchmove', two, { passive: false })
    return () => {
      for (const g of ['gesturestart', 'gesturechange']) removeEventListener(g, no)
      removeEventListener('touchmove', two)
    }
  }, [])
  // Escape brings the panel back, before the site hears it.
  useEffect(() => {
    if (!bare) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || now().pointing) return
      e.stopImmediatePropagation()
      tell({ bare: false })
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [bare])

  const list = all.filter((q) => within(q, tab) && ofKind(q, kind) && q.open)
  const compare = all.find((q) => q.id !== id && unsorted(q.row) > 0)
  // On the map the wheel and the keys belong to the walk, also over the bar.
  const own = screen === 'map' ? {} : { onWheel: hush, onKeyDown: hush }
  return (
    <div className='studio' {...own}>
      {screen !== 'place' && <Bar world={world} all={all} />}
      {screen === 'map' && <Dots all={all} world={world} />}
      {screen === 'board' && <Board all={all} />}
      {item && p && (
        <>
          <Picture item={item} />
          {!bare && <Tools item={item} />}
          <Strip item={item}>{!bare && camera === 'photo' && <PhotoBar />}</Strip>
          {bare ? !preview && <button className='unhide' onClick={() => tell({ bare: false })}>Show panel</button> : blind ? <Blind item={item} next={compare} /> : <Panel world={world} p={p} item={item} list={list} compare={compare} />}
          {item.row && !quiet && <Review item={item} next={nextOf(all, id)} />}
          {item.row && !quiet && mark?.box && <Box key={item.id} item={item} />}
        </>
      )}
      <Silent />
    </div>
  )
}
const hush = (e: { stopPropagation: () => void }) => e.stopPropagation()

function Silent() {
  const silent = useDesk((q) => q.silent)
  return silent ? <p className='silent' role='status'>The laptop does not answer. Showing what is online.</p> : null
}

/** What lies over the picture of a place: the glass that takes the hand while the studio holds the camera, and the pins. */
function Picture({ item }: { item: Item }) {
  const pane = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const { camera, guest, bare, pointing } = useStudio()
  const box = useStudio((q) => !!q.mark?.box)
  const quiet = useQuiet()
  const marks = usePins(item)
  useEffect(() => {
    glass(pane.current)
    pins(root.current)
    return () => {
      glass(null)
      pins(null)
    }
  }, [])
  return (
    <div className='picture'>
      <div className={`glass ${camera}${guest && camera !== 'photo' ? ' guest' : ''}`} ref={pane} />
      <div className='pins' ref={root} hidden={bare && !box}>{marks}</div>
      <Hands />
      {!bare && <Loading item={item} />}
      {!bare && <Views />}
      {pointing && !quiet && <Pointing />}
    </div>
  )
}

// ---- the bar over the map and the board
const hidden = new Set<Group>()
function Bar({ world, all }: { world: World; all: Item[] }) {
  const screen = useStudio((q) => q.screen)
  const { active, mode } = useStore()
  const [, again] = useState(0)
  const count = (g: Group) => all.filter((q) => (g === 'phone' ? q.phone : q.group === g)).length
  const at = active && (mode === 'place' || mode === 'path') ? world.byId.get(active) : undefined
  const flip = (g: Group) => {
    if (!hidden.delete(g)) hidden.add(g)
    document.body.dataset.off = [...hidden].join(' ')
    again((n) => n + 1)
  }
  return (
    <div className='top-bar'>
      <div className='choice' role='group' aria-label='Screen'>
        <button aria-pressed={screen === 'map'} onClick={() => tell({ screen: 'map' })}>Map</button>
        <button aria-pressed={screen === 'board'} onClick={() => tell({ screen: 'board' })}>All splats{count('look') > 0 && <small>{count('look')} to look at</small>}</button>
      </div>
      {screen === 'map' && (
        <div className='states' role='group' aria-label='Show on the map'>
          {GROUPS.map(([g, name]) => (
            <button key={g} aria-pressed={!hidden.has(g)} disabled={!count(g)} onClick={() => flip(g)} title={hidden.has(g) ? `Show "${name}" on the map` : `Hide "${name}" on the map`}>
              <Mark group={g} phone={g === 'phone'} />{name}<b>{count(g)}</b>
            </button>
          ))}
          {!at && <span className='key'><svg className='mark' viewBox='0 0 24 24' aria-hidden><circle className='live' cx='12' cy='12' r='9' /></svg>On the site now</span>}
        </div>
      )}
      {screen === 'map' && at && <button className='go' onClick={() => void open(at.id)}>Open {at.name}</button>}
    </div>
  )
}

/** One dot for each place. world.ts moves them; the ones to look at lie on top. */
function Dots({ all, world }: { all: Item[]; world: World }) {
  const root = useRef<HTMLDivElement>(null)
  // Standing in a scan there is nothing to choose from.
  const inside = useStore((q) => !!q.active && (q.mode === 'place' || q.mode === 'path'))
  useEffect(() => {
    dots(root.current)
    return () => dots(null)
  }, [])
  return (
    <div className='dots' ref={root} style={{ visibility: inside ? 'hidden' : undefined }}>
      {all.filter((q) => world.byId.has(q.id)).map((q) => (
        <button key={q.id} hidden data-id={q.id} className={q.group + (q.phone ? ' phone' : '')} aria-disabled={!q.open || undefined} aria-label={`${q.name}, ${nameFor(q)}`} onClick={() => q.open && void open(q.id)}>
          {/* All phone scans are on the site: a ring around each would say nothing. */}
          <Mark group={q.group} live={q.live} phone={q.phone} />
          <span><strong>{q.name}</strong>{nameFor(q)}</span>
        </button>
      ))}
    </div>
  )
}
const nameFor = (q: Item) => (q.group === 'later' ? q.why : GROUPS.find(([g]) => g === q.group)![1]) + (q.live && !q.phone && q.group !== 'later' ? ', on the site' : '')

// ---- all splats
function Board({ all: every }: { all: Item[] }) {
  const { tab, kind, saved, drafts } = useStudio()
  const all = every.filter((q) => ofKind(q, kind))
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus({ preventScroll: true }), [])
  const own = all.filter((q) => within(q, tab))
  // Nothing new: then everything that was trained so far, or the page would be empty.
  const rest = tab === 'look' && !own.length
  const list = rest ? all.filter((q) => q.row) : own
  const next = all.find((q) => q.group === 'look' && q.open)
  const talk = all.filter((q) => within(q, 'talk'))
  const wait = all.filter((q) => unsorted(q.row) > 0)
  const open = talk.reduce((n, q) => n + openComments(q.row).length, 0)
  // What the scan is set to: the first along the way where something was only guessed.
  const guess = all.filter((q) => q.open && q.group !== 'out').map((q) => ({ q, l: doubts(drafts[q.id] ?? saved[q.id], base(q.id)) })).filter((x) => x.l.length)
  const about = tab === 'talk' ? `${open} comment${open > 1 ? 's are' : ' is'} not solved yet.` : GROUPS.find(([g]) => g === tab)![2]
  return (
    <main className='board'>
      <header><h1 ref={title} tabIndex={-1}>Your splats</h1><a href={API}>How the training is going</a></header>
      <Choice name='Which ones' value={kind} options={([['all', 'All'], ['drone', 'Drone'], ['phone', 'Phone']] as const).map(([k, name]) => [k, `${name} ${every.filter((q) => ofKind(q, k)).length}`])} onChange={(v) => tell({ kind: v as 'all' })} />
      <div className='groups' role='group' aria-label='Show'>
        {/* Phone scans stand among the others, by what was decided. Only without the laptop nothing is known about that. */}
        {GROUPS.filter(([g]) => g !== 'phone' || all.some((q) => q.group === 'phone')).map(([g, name]) => (
          <button key={g} aria-pressed={g === tab} onClick={() => tell({ tab: g })}><Mark group={g} />{name}<b>{all.filter((q) => q.group === g).length}</b></button>
        ))}
        <button aria-pressed={tab === 'talk'} onClick={() => tell({ tab: 'talk' })}><svg className='mark' viewBox='0 0 24 24' aria-hidden><path d='M5 5h14v10h-8l-4 4v-4H5z' /></svg>Open comments<b>{talk.length}</b></button>
      </div>
      {wait.length > 0 && <button className='compare-next go' onClick={() => void visit(wait[0].id)}>Compare versions: {wait[0].name}{wait.length > 1 && <small>{wait.length} splats wait</small>}</button>}
      {next && tab !== 'look' && <button className='onward' onClick={() => void visit(next.id)}>Next to look at: {next.name}</button>}
      {guess.length > 0 && <button className='onward' onClick={() => check(guess[0].q.id, guess[0].l[0])}>Next to check: {guess[0].q.name}, {ABOUT[guess[0].l[0]].name}<small> {guess.length} splat{guess.length > 1 ? 's have' : ' has'} something only guessed</small></button>}
      <p className='soft'>{own.length ? about : tab === 'look' ? `No new splats to look at. They appear here by themselves.${open ? ` ${open} open comment${open > 1 ? 's' : ''} on ${talk.length} splat${talk.length > 1 ? 's' : ''}.` : ''}${list.length ? ' These are all the others:' : ''}` : 'Nothing here.'}</p>
      <p className='legend'><Whose state='yours' /><Whose state='auto' /><Whose state='unsure' /></p>
      <ul className='cards'>
        {list.map((q, i) => <Card key={q.id} item={q} i={i} changed={differs(saved[q.id], drafts[q.id])} />)}
      </ul>
    </main>
  )
}
/** The five parts of a scan, and whose each of them is. */
function Parts({ id }: { id: string }) {
  const own = useStudio((q) => q.drafts[id] ?? q.saved[id])
  const b = base(id)
  return <small className='parts'>{NAMES.map((n) => { const { state } = stateOf(n, own, b); return <span key={n}><Whose state={state} bare />{ABOUT[n].name}</span> })}</small>
}
function Card({ item, i, changed }: { item: Item; i: number; changed: boolean }) {
  const [none, setNone] = useState(false)
  const waiting = openComments(item.row).length
  const what = wrongs(item.row)
  const words = useDesk((q) => begun(q, item.id))
  const lost = useDesk((q) => q.lost[item.id])
  const wait = unsorted(item.row)
  const src = item.id.startsWith('drone') ? `${API}pic?id=${item.id}&plain` : `${DATA_BASE}stills/${encodeURIComponent(item.id)}.webp`
  return (
    <li style={{ '--i': i } as CSSProperties}>
      <button disabled={!item.open} onClick={() => { if (now().tab === 'talk') tell({ partOf: undefined }); void open(item.id) }}>
        <i>{!none && <img src={src} alt='' loading='lazy' decoding='async' onError={() => setNone(true)} />}</i>
        <strong>{item.name}</strong>
        <small><Mark group={item.group} live={item.live && !item.phone} phone={item.phone} />{aboutItem(item)}</small>
        {item.open && <Parts id={item.id} />}
        {wait > 0 && <small className='talk'>{wait} versions to compare</small>}
        {waiting > 0 && <small className='talk'>{waiting} open comment{waiting > 1 ? 's' : ''}{what.length > 0 && `: ${what.join(', ').toLowerCase()}`}</small>}
        {lost && <small className='talk'>{lost.text}</small>}
        {words && <small className='talk'>A comment is not finished</small>}
        {changed && <small className='talk'>Changed, not saved</small>}
      </button>
    </li>
  )
}
