import { useMemo, useRef, useState } from 'react'
import { timeZoneAt } from '../config'
import type { World } from '../journey'
import { get, set, useStore } from '../store'
import { rigRef } from '../world/Scene'
import { Slide, slack } from '../world/slide'
import { openDays } from './address'
import { type Strip as Row } from './strip'
import { chapter, chapterAt, datesOf, day, whereOf } from './words'

/** The date of a day, short. */
const date = (world: World, i: number) => {
  const s = world.route.stages[i]
  return day(s.start, timeZoneAt(s.coordinates[0][1]), false)
}

/** Which day of the walk this is, and the way to the ones beside it. */
export function Today({ world }: { world: World }) {
  const { route } = world
  const stage = useStore((q) => q.stage)
  const km = useStore((q) => q.km)
  const visit = useStore((q) => q.visit)
  const p = useStore((q) => (q.active ? world.byId.get(q.active) : undefined))
  const { title, date, leads, walked, back, on } = whereOf(world, stage, km, visit, p)
  const [last, next] = [back, on].map((i) => (i === undefined ? undefined : chapterAt(world, i)))
  const long = route.stages[stage].distance / 1000
  const done = Math.min(long, Math.max(0, km - route.km[route.first[stage]]))
  const go = (d: 1 | -1) => rigRef.current?.day(d)
  return (
    <div className='today' role='group' aria-label='Days'>
      <button disabled={!last} onClick={() => go(-1)} aria-label={last && `${last.name}, the day before`} title='The day before (P)'>
        <svg viewBox='0 0 20 20' aria-hidden><path d='M12.5 4l-6 6 6 6' /></svg><span>{last?.day ? 'Day ' : last?.name}</span>{last?.day}
      </button>
      <button className='which' onClick={openDays} aria-haspopup='dialog' title='All days'>
        <span><b>{title}</b>{date && <span className='date'>{date}</span>}{walked && <span className='far'>{done.toFixed(1)} of {long.toFixed(1)} km</span>}</span>
        <span className='leads'>{leads}</span>
        {walked && <i style={{ '--far': done / long } as React.CSSProperties} />}
      </button>
      <button disabled={!next} onClick={() => go(1)} aria-label={next && (next.day ? `${next.name}, the next day` : next.name)} title={next?.day ? 'The next day (N)' : `${next?.name} (N)`}>
        <span>{next?.day ? 'Day ' : next?.name}</span>{next?.day}<svg viewBox='0 0 20 20' aria-hidden><path d='M7.5 4l6 6-6 6' /></svg>
      </button>
    </div>
  )
}

/** Pixels around the start of a day in which a press means exactly that start. */
const CATCH = 7

/** The days on the height strip: their borders, the day under the pointer, and going there. A mouse goes to the spot it presses. A finger
 *  is wider than most days, so a tap goes to the start of its day; it can also slide sideways, and up or down it walks as everywhere. */
export function Strip({ world, width, row }: { world: World; width: number; row: Row }) {
  const { route } = world
  const now = useStore((q) => (q.visit?.back ? -1 : q.stage))
  const there = useStore((q) => !!q.visit?.back)
  const [over, setOver] = useState<{ x: number; i: number }>()
  const starts = useMemo(() => route.stages.map((_, i) => row.at(route.stageStart(i))), [route, row])
  // The piece behind the path counts as one more, for a press and for the words over it.
  const heads = row.visit ? [...starts, row.piece] : starts
  const hand = useRef<{ id: number; x: number; y: number; how: '' | 'walk' | 'along' }>(undefined)
  const slide = useRef<Slide>(undefined)
  slide.current ??= new Slide(() => rigRef.current)
  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    let i = heads.filter((v) => v <= x).length - 1
    const near = heads.findIndex((v) => Math.abs(v - x) * r.width < CATCH)
    if (near >= 0) i = near
    return { x, i, near: near >= 0 }
  }
  const to = (e: React.PointerEvent, whole = false) => {
    const { x, i, near } = at(e)
    setOver({ x, i })
    set({ playing: false })
    if (near || whole) rigRef.current?.toChapter(i)
    else rigRef.current?.scrub(row.from(x))
  }
  const end = () => {
    hand.current = undefined
    slide.current!.end(false)
    setOver(undefined)
  }
  return (
    <div className='profile'
      onPointerDown={(e) => {
        if (e.button || hand.current || !get().ready) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const touch = e.pointerType === 'touch'
        hand.current = { id: e.pointerId, x: e.clientX, y: e.clientY, how: touch ? '' : 'along' }
        rigRef.current?.grip(true)
        if (touch) setOver(at(e))
        else to(e)
      }}
      onPointerMove={(e) => {
        const h = hand.current
        if (!h) return void (e.pointerType !== 'touch' && setOver(at(e)))
        if (e.pointerId !== h.id) return
        if (!h.how) {
          const [dx, dy] = [Math.abs(e.clientX - h.x), Math.abs(e.clientY - h.y)]
          if (Math.max(dx, dy) < slack(e.nativeEvent)) return
          h.how = dy >= dx ? 'walk' : 'along'
          if (h.how === 'walk') {
            setOver(undefined)
            slide.current!.start(e.nativeEvent)
          }
        }
        if (h.how === 'walk') slide.current!.move(e.nativeEvent)
        else if (e.pointerType === 'touch' || Math.abs(e.clientX - h.x) > 3) to(e)
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== hand.current?.id) return
        if (!hand.current.how) to(e, true)
        slide.current!.end()
        end()
      }}
      onPointerCancel={end}
      onPointerLeave={() => !hand.current && setOver(undefined)}
    >
      {starts.map((x, i) => (
        <span key={i} className={i === now ? 'now' : i === over?.i ? 'over' : ''} style={{ left: `${x * 100}%`, width: `${((starts[i + 1] ?? row.path) - x) * 100}%` }}>{i === now || ((starts[i + 1] ?? row.path) - x) * width > 20 ? i + 1 : ''}</span>
      ))}
      {row.visit && <span className={`back ${there ? 'now' : over?.i === starts.length ? 'over' : ''}`} style={{ left: `${row.piece * 100}%`, width: `${(1 - row.piece) * 100}%` }} />}
      {over && (over.i < starts.length ? (
        <div className='tip' style={{ left: `clamp(120px, ${over.x * 100}%, calc(100% - 120px))` }}>
          <b>Day {over.i + 1}, {date(world, over.i)}</b>
          <span>{chapter(world, over.i)}, {(route.stages[over.i].distance / 1000).toFixed(1)} km</span>
        </div>
      ) : (
        <div className='tip' style={{ left: `clamp(120px, ${over.x * 100}%, calc(100% - 120px))` }}>
          <b>{datesOf(row.visit!, false)}</b>
          <span>{row.visit!.name}</span>
        </div>
      ))}
    </div>
  )
}
