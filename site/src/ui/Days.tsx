import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DATA_BASE, REDUCED_MOTION, timeZoneAt } from '../config'
import { type PlaceNode, type World, chaptersOf, dayOf } from '../journey'
import { get, useStore } from '../store'
import { api, rigRef } from '../world/Scene'
import { closeDays } from './address'
import { chapter, clock, datesOf, day, grouped, houseOf, insideOf, roomsOf } from './words'

/** The whole walk on one page: every day with its height profile and the scans made along it. */
export function Days({ world }: { world: World }) {
  const { route } = world
  const chapters = chaptersOf(world)
  const box = useRef<HTMLDialogElement>(null)
  const active = useStore((q) => q.active)
  /** Where the walk is: a day, or, counted on behind the last one, a chapter after it. */
  const [stage] = useState(() => {
    const { mode, stage, visit } = get()
    return mode === 'overview' && !(rigRef.current && rigRef.current.s > 1) ? -1 : visit?.back ? route.stages.length + chapters.indexOf(visit) : stage
  })
  const list = useMemo(() => {
    const top = Math.max(...route.alt)
    const far = Math.max(...route.stages.map((s) => s.distance))
    return route.stages.map((s, i) => {
      const a = route.stageStart(i)
      const b = route.stageEnd(i)
      // One (square root) scale for all, so that hard days look hard and flat ones still show.
      const w = (s.distance / far) * 300
      let d = 'M0 44'
      for (let k = 0; k <= 90; k++) d += `L${((k / 90) * w).toFixed(1)} ${(42 - Math.sqrt(Math.max(0, route.at(a + ((b - a) * k) / 90).alt) / top) * 40).toFixed(1)}`
      const here = world.places.filter((p) => !p.visit?.back && dayOf(world, p) === i).sort((p, q) => p.s - q.s)
      return {
        s, line: `${d}L${w.toFixed(1)} 44Z`, up: route.climb(i), minutes: Math.round((Date.parse(s.end) - Date.parse(s.start)) / 6e4),
        scans: here.filter((p) => p.splat), later: here.filter((p) => !p.splat),
      }
    })
  }, [world, route])

  useLayoutEffect(() => {
    const d = box.current!
    d.showModal()
    const at = d.querySelector<HTMLElement>('.go[aria-current]') ?? d.querySelector<HTMLElement>('.go')
    at?.focus({ preventScroll: true })
    if (stage > 0) at?.closest('li')?.scrollIntoView()
    d.querySelector('.numbers [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
    return () => d.close()
  }, [stage])

  const scans = world.places.filter((p) => p.splat).length
  return (
    <dialog className='days' ref={box} aria-label='All days' onCancel={(e) => { e.preventDefault(); closeDays() }}>
      <div className='head'>
        <h2>{list.length} days</h2>
        <p>{Math.round(route.km[route.km.length - 1])} km on foot, {scans} scans</p>
        <button className='close' onClick={closeDays}>Close</button>
        <div className='numbers' role='group' aria-label='Go to a day'>
          {list.map(({ s }, i) => (
            <button key={s.id} aria-label={`Day ${i + 1}`} aria-current={i === stage || undefined} onClick={() => {
              const li = box.current!.querySelectorAll('ol > li')[i]
              li.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth' })
              li.querySelector<HTMLElement>('.go')!.focus({ preventScroll: true })
            }}>
              {i + 1}
            </button>
          ))}
        </div>
      </div>
      <ol>
        {list.map(({ s, line, up, minutes, scans, later }, i) => (
          <li key={s.id} className={i === stage ? 'here' : ''}>
            <button className='go' aria-current={i === stage || undefined} onClick={() => rigRef.current?.toDay(i)}>
              <span>Day {i + 1}, {day(s.start, timeZoneAt(s.coordinates[0][1]), false)}</span>
              <b>{chapter(world, i)}</b>
              <svg viewBox='0 0 300 44' preserveAspectRatio='none' aria-hidden>
                <path d={line} />
              </svg>
              <span>{(s.distance / 1000).toFixed(1)} km, {Math.round(up)} m up, {Math.floor(minutes / 60)} h {String(minutes % 60).padStart(2, '0')}</span>
            </button>
            <div>
              {scans.length > 0 && (
                <Cards scans={scans} active={active} date={s.start} />
              )}
              {__STUDIO__ && later.length > 0 && <p>Still to come: {later.map((p) => p.name).join(' · ')}</p>}
            </div>
          </li>
        ))}
        {/* Nobody walked there, so there are no kilometres and no heights. */}
        {chapters.map((v, i) => (
          <li key={v.id} className={list.length + i === stage ? 'here' : ''}>
            <button className='go' aria-current={list.length + i === stage || undefined} onClick={() => rigRef.current?.toVisit(v)}>
              <span>{datesOf(v, false)}</span>
              <b>{v.name}</b>
            </button>
            <div><Cards scans={v.places} active={active} date={new Date(v.places[0].when).toISOString()} /></div>
          </li>
        ))}
      </ol>
    </dialog>
  )
}

/** A row of scans, the rooms of one building in a frame. date: the one that the row stands for, which the cards need not say again. */
function Cards({ scans, active, date }: { scans: PlaceNode[]; active?: string; date: string }) {
  return (
    <ul>
      {grouped(scans).map(({ house, places }) => house ? (
        <li key={house.id} className='house' role='group' aria-label={`${houseOf(house)}, ${roomsOf(house)}`}>
          <h3>{houseOf(house)}</h3>
          <p>{roomsOf(house)}</p>
          <ul style={{ '--rooms': places.length } as React.CSSProperties}>
            {places.map((p) => <li key={p.id}><Card p={p} here={p.id === active} date={new Date(house.rooms[0].when).toISOString()} /></li>)}
          </ul>
        </li>
      ) : (
        <li key={places[0].id}><Card p={places[0]} here={places[0].id === active} date={date} line={insideOf(places[0])?.line} /></li>
      ))}
    </ul>
  )
}

/** Without its picture a scan keeps its name on a plain evening sky. line: where it was, for the only room of a building. */
function Card({ p, here, date, line }: { p: PlaceNode; here: boolean; date: string; line?: string }) {
  const tz = timeZoneAt(p.position[1])
  const on = day(p.when, tz, false)
  const [none, setNone] = useState(false)
  return (
    <button className='card' aria-current={here || undefined} onClick={() => api.visit(p)}>
      <i>{!none && <img src={`${DATA_BASE}stills/${encodeURIComponent(p.id)}.webp`} alt='' width={400} height={300} loading='lazy' decoding='async' onError={() => setNone(true)} />}</i>
      <b>{p.name}</b>
      {line && <span>{line}</span>}
      <span>{on !== day(date, tz, false) && `${on}, `}{clock(p.when, tz)}{p.id.startsWith('drone') ? ', from the air' : ''}</span>
    </button>
  )
}
