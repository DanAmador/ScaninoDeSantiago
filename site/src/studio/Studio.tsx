import { useEffect, useMemo, useRef, useState } from 'react'
import type { World } from '../journey'
import { useStore } from '../store'
import { Blind, Strip } from './Compare'
import { Loading, Panel, PhotoBar, Tools, usePins } from './Place'
import { type Group } from './api'
import { glass } from './camera'
import { GROUPS, type Item, items, lone, nextOf, ofKind, refresh, unsorted, useDesk } from './desk'
import { Mark } from './Mark'
import { Begin, Box, Decisions, Pointing, Review, useQuiet } from './review/Review'
import { useQueue, walk } from './review/queue'
import { Peek } from './path/Peek'
import { Watch, useWatch } from './path/Watch'
import { Board } from './status/Status'
import { own, shown } from './status/known'
import { Hands } from './handles/Hands'
import { useHandles } from './handles/store'
import { Views } from './move/Views'
import { pins } from './photos'
import { comparing, now, tell, useStudio } from './state'
import { dots, open } from './world'

export default function Studio({ world }: { world: World }) {
  const { rows, later, screen, id, bare, shape, tab, kind, camera, blind, part, up, pointing, mark } = useStudio()
  const quiet = useQuiet()
  const all = useMemo(() => items(world, rows, later), [world, rows, later])
  const preview = useHandles((q) => q.preview)
  const line = useMemo(() => walk(all), [all])
  const watching = useWatch((q) => q.on)
  const queue = useQueue((q) => q.on)
  const decisions = useQueue((q) => q.list)
  const p = id ? world.byId.get(id) : undefined
  const item = screen === 'place' ? all.find((q) => q.id === id) ?? (p && rows.length ? lone(p) : undefined) : undefined

  useEffect(() => {
    const ask = () => document.visibilityState === 'visible' && void refresh()
    // Gone, it is asked more often: what waits on this device should be sent as soon as it is back.
    let n = 0
    const t = setInterval(() => (n++ % 3 === 0 || useDesk.getState().silent) && ask(), 5000)
    addEventListener('online', ask)
    document.addEventListener('visibilitychange', ask)
    return () => {
      clearInterval(t)
      removeEventListener('online', ask)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [])
  const on = useStudio((s) => comparing(s))
  // The page around the studio is arranged by css.
  useEffect(() => {
    // On phones: the panel is low while versions are compared.
    Object.assign(document.body.dataset, { screen, bare: String(bare), shape, low: String(!!blind || ((queue || part === 'versions') && !up)), comparing: String(on), pointing: String(pointing), queue: String(queue) })
  }, [screen, bare, shape, blind, part, up, on, pointing, queue])
  // Opened from the map or by a link: Previous and Next go through its own group.
  const group = item?.group
  useEffect(() => {
    const { tab: at } = useStudio.getState()
    if (group && !all.some((q) => shown(q, at, own(q.id)) && q.id === id)) tell({ tab: group })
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

  const list = all.filter((q) => shown(q, tab, own(q.id)) && ofKind(q, kind) && q.open)
  const compare = all.find((q) => q.id !== id && unsorted(q.row) > 0)
  // On the map the wheel and the keys belong to the walk, also over the bar.
  const heard = screen === 'map' ? {} : { onWheel: hush, onKeyDown: hush }
  return (
    <div className='studio' {...heard}>
      {screen !== 'place' && <Bar world={world} all={all} />}
      {screen === 'map' && <Dots all={all} world={world} />}
      {screen === 'board' && <Board all={all} />}
      {item && p && (
        <>
          <Picture item={item} />
          {!bare && <Tools item={item} />}
          <Strip item={item}>{!bare && camera === 'photo' && <PhotoBar />}</Strip>
          {bare ? !preview && !watching && <button className='unhide' onClick={() => tell({ bare: false })}>Show panel</button> : blind ? <Blind item={item} next={compare} /> : <Panel world={world} p={p} item={item} list={list} all={all} compare={compare} />}
          {item.row && !quiet && <Review item={item} next={nextOf(all, id)} all={line} />}
          {item.row && !quiet && mark?.box && <Box key={item.id} item={item} />}
        </>
      )}
      {decisions && <Decisions all={line} />}
      <Silent />
    </div>
  )
}
const hush = (e: { stopPropagation: () => void }) => e.stopPropagation()

function Silent() {
  const silent = useDesk((q) => q.silent)
  const n = useDesk((q) => q.waiting.length)
  // On its way it waits for a moment only, and that is not worth a word.
  const [late, wait] = useState(false)
  useEffect(() => {
    if (!n) return wait(false)
    const t = setTimeout(() => wait(true), 4000)
    return () => clearTimeout(t)
  }, [n > 0])
  if (!silent && !late) return null
  return <p className='silent' role='status'>{silent ? 'The server does not answer. You can go on: ' : ''}{n ? `${n} thing${n > 1 ? 's' : ''} you said ${n > 1 ? 'wait' : 'waits'} on this device and will be sent by ${n > 1 ? 'themselves' : 'itself'}.` : 'what you say is kept here and sent when it is back.'}</p>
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
      <Peek />
      <Watch />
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
        <button aria-pressed={screen === 'board'} onClick={() => tell({ screen: 'board' })}>All splats{count('look') > 0 && <small>{count('look')} wait for you</small>}</button>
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
      {screen === 'map' && !at && <Begin all={all} small />}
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

