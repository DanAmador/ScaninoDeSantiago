import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DATA_BASE, REDUCED_MOTION, timeZoneAt } from '../config'
import type { PlaceNode, World } from '../journey'
import { get, useStore } from '../store'
import { api, rigRef } from '../world/Scene'
import { closeDays } from './address'
import { chapter, clock, day } from './words'

/** The whole walk on one page: every day with its height profile and the scans made along it. */
export function Days({ world }: { world: World }) {
  const { route } = world
  const box = useRef<HTMLDialogElement>(null)
  const active = useStore((q) => q.active)
  const [stage] = useState(() => (get().mode === 'overview' && !(rigRef.current && rigRef.current.s > 1) ? -1 : get().stage))
  const list = useMemo(() => {
    const top = Math.max(...route.alt)
    const far = Math.max(...route.stages.map((s) => s.distance))
    return route.stages.map((s, i) => {
      const a = route.stageStart(i)
      const b = route.s[(route.first[i + 1] ?? route.s.length) - 1]
      // One (square root) scale for all, so that hard days look hard and flat ones still show.
      const w = (s.distance / far) * 300
      let d = 'M0 44'
      for (let k = 0; k <= 90; k++) d += `L${((k / 90) * w).toFixed(1)} ${(42 - Math.sqrt(Math.max(0, route.at(a + ((b - a) * k) / 90).alt) / top) * 40).toFixed(1)}`
      const here = world.places.filter((p) => p.s >= a && p.s <= b + 1).sort((p, q) => p.s - q.s)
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

  const scans = list.reduce((n, d) => n + d.scans.length, 0)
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
                <ul>
                  {scans.map((p) => (
                    <li key={p.id}><Card p={p} here={p.id === active} date={s.start} /></li>
                  ))}
                </ul>
              )}
              {__STUDIO__ && later.length > 0 && <p>Still to come: {later.map((p) => p.name).join(' · ')}</p>}
            </div>
          </li>
        ))}
      </ol>
    </dialog>
  )
}

/** Without its picture a scan keeps its name on a plain evening sky. */
function Card({ p, here, date }: { p: PlaceNode; here: boolean; date: string }) {
  const tz = timeZoneAt(p.position[1])
  const on = day(p.when, tz, false)
  const [none, setNone] = useState(false)
  return (
    <button className='card' aria-current={here || undefined} onClick={() => api.visit(p)}>
      <i>{!none && <img src={`${DATA_BASE}stills/${encodeURIComponent(p.id)}.webp`} alt='' width={400} height={300} loading='lazy' decoding='async' onError={() => setNone(true)} />}</i>
      <b>{p.name}</b>
      <span>{on !== day(date, tz, false) && `${on}, `}{clock(p.when, tz)}{p.id.startsWith('drone') ? ', from the air' : ''}</span>
    </button>
  )
}
