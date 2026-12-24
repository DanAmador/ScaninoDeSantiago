import { useEffect, useMemo, useRef, useState } from 'react'
import { PHONE, timeZoneAt } from '../config'
import { countEvent } from '../count'
import type { PlaceNode, World } from '../journey'
import { set, useStore } from '../store'
import { api, rigRef } from '../world/Scene'

const day = (t: number | string, tz: string, long = true) =>
  new Intl.DateTimeFormat('en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: tz }).format(new Date(t))
const clock = (t: number, tz: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(t))

export function Interface({ world }: { world: World }) {
  const { mode, playing, stage, km, time, lat, active, loading, failed, zoom, brightSky, townCredit, stagesOpen, title, ready, progress, waiting, offline, lost } = useStore()
  const { route, journey } = world
  const rig = () => rigRef.current
  /** The world takes a moment to stand; an early click waits for it. */
  const begin = () => (rig() ? rig()!.begin() : void setTimeout(begin, 50))
  const total = Math.round(route.km[route.km.length - 1])
  const tz = timeZoneAt(lat)
  const st = route.stages[stage]
  const here = route.at(rigRef.current?.s ?? 0)
  const place = active ? world.byId.get(active) : undefined
  const pct = active ? loading[active] : undefined
  const placeTz = timeZoneAt(place?.position[1] ?? lat)
  // Standing in a scan, whether the walk led here or you are looking around.
  const inside = !!place && (mode === 'place' || mode === 'path')

  const step = (d: 1 | -1) => {
    const p = rig()?.neighbour(d)
    if (p) rig()?.visit(p)
  }

  return (
    <div className={`ui ${mode} ${inside ? 'inside' : ''} ${brightSky && !inside ? 'sky' : ''} ${ready ? '' : 'early'}`}>
      <header>
        <h1>{journey.title}</h1>
        <p>{new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(route.stages[0].start))}</p>
      </header>

      {mode === 'overview' && (
        <div className='opening'>
          <button className='primary' onClick={() => { countEvent('camino-start'); begin() }} style={{ '--done': `${progress * 100}%` } as React.CSSProperties}>
            Start walking
          </button>
          <p className='progress' role='status'>{ready ? '' : offline ? 'No connection. Trying again…' : waiting ? `Setting off in a moment… ${Math.round(progress * 100)}%` : `Preparing the land… ${Math.round(progress * 100)}%`}</p>
          <p className='by'>
            <a href='https://drevolan.com/'>By Dan Amador</a>
            <a href='https://drevolan.com/privacy.html'>Privacy</a>
          </p>
        </div>
      )}
      {(lost || (!ready && mode !== 'overview')) && (
        <p className='moment' role='status'>
          {lost === 'ask' ? <button onClick={() => location.reload()}>The picture was lost. Load it again</button> : offline ? 'No connection. Trying again…' : 'One moment…'}
        </p>
      )}

      {inside && (
        <section key={place.id} className='place' aria-live='polite'>
          <h2>{place.name}</h2>
          <p>
            {place.date ? `${day(place.date, placeTz)}, ${clock(Date.parse(place.date), placeTz)}` : ''}
            {place.date && place.dateCertain === false ? ' (date uncertain)' : ''}
          </p>
          {failed[place.id] ? <p>This capture could not be loaded.</p> : pct !== undefined && pct < 1 && <p className='soft'>Gathering the points… {Math.round(pct * 100)}%</p>}
          <Facts items={[
            ['Position', degrees(place.position[1], place.position[0])],
            ['Height', `${Math.round(place.position[2] ?? route.at(place.s).alt)} m`],
            ['On the walk', `${route.at(place.s).km.toFixed(1)} km`],
          ]} />
          <p className='soft'>{place.id.startsWith('drone') ? 'Filmed from the air. Placed by the drone’s GPS.' : 'Scanned by phone. Placed by GPS; size and direction are estimated.'}</p>
          <button onClick={() => rig()?.leave()}>{mode === 'place' ? 'Back to the path' : 'Walk on'}</button>
        </section>
      )}

      {!inside && mode !== 'overview' && (
        <section className='now'>
          <h2>{nearby(world, here.stage, here.index)}</h2>
          <p>
            {day(time || st.start, tz)}, {clock(time || Date.parse(st.start), tz)}
          </p>
          <Facts items={[
            ['Walked', `${km.toFixed(1)} of ${total} km`],
            ['Height', `${Math.round(here.alt)} m`],
            ['Pace', route.pace(rigRef.current?.s ?? 0) > 0.4 ? `${route.pace(rigRef.current?.s ?? 0).toFixed(1)} km/h` : 'resting'],
            ['Position', degrees(here.lat, world.terrain.origin[0] + here.x / world.terrain.mPerLon)],
          ]} />
        </section>
      )}
      {!inside && mode === 'path' && title && <Title key={title.stage} world={world} stage={title.stage} />}

      {mode === 'free' && (
        <button className='return' onClick={() => rig()?.toPath()}>
          Return to the path
        </button>
      )}

      {!inside && (
        <div className='zoom' role='group' aria-label='Zoom'>
          <button aria-label='Zoom in' onClick={() => rig()?.zoom(0.6)}>
            +
          </button>
          <input aria-label='Zoom, from the whole route to the ground' type='range' min={0} max={1} step={0.005} value={zoom} onChange={(e) => rig()?.setZoom(+e.target.value)} />
          <button aria-label='Zoom out' onClick={() => rig()?.zoom(1.66)}>
            −
          </button>
        </div>
      )}

      {(
        <footer>
          {!inside && <p className='hint'>{hint(mode)}</p>}
          <div className='bar'>
            <button className='play' onClick={() => rig()?.togglePlay()} aria-label={playing ? 'Pause' : 'Walk by itself'}>
              <svg viewBox='0 0 20 20' aria-hidden>
                {playing ? <path d='M5 3h3.5v14H5zM11.5 3H15v14h-3.5z' /> : <path d='M5.5 2.5v15l12-7.5z' />}
              </svg>
            </button>
            <button className='step' onClick={() => step(-1)} aria-label='Previous scan'>
              <svg viewBox='0 0 20 20' aria-hidden><path d='M12.5 4l-6 6 6 6' /></svg>
            </button>
            <Timeline world={world} />
            <button className='step' onClick={() => step(1)} aria-label='Next scan'>
              <svg viewBox='0 0 20 20' aria-hidden><path d='M7.5 4l6 6-6 6' /></svg>
            </button>
            <button onClick={() => set({ stagesOpen: !stagesOpen })} aria-expanded={stagesOpen}>
              Days
            </button>
            {mode !== 'overview' && <button onClick={() => rig()?.toOverview()}>Whole route</button>}
          </div>
        </footer>
      )}

      {stagesOpen && <Stages world={world} stage={stage} />}
      <details className='credit'>
        <summary>{townCredit ? '© OpenStreetMap, terrain credits' : 'Terrain credits'}</summary>
        <p>
          {world.terrain.attribution}
          {townCredit && (
            <>
              {' '}
              Towns, woods and water: <a href='https://www.openstreetmap.org/copyright'>{townCredit}</a>.
            </>
          )}
        </p>
      </details>
    </div>
  )
}

const degrees = (lat: number, lon: number) => `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'W' : 'E'}`

function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className='facts'>
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

const chapter = (world: World, i: number) => {
  const s = world.route.stages[i]
  const n = world.names[s.id]
  return n?.from && n.to ? (n.from === n.to ? n.to : `${n.from} to ${n.to}`) : s.name
}
/** The town or village you are passing. */
const nearby = (world: World, stage: number, index: number) => {
  const along = world.names[world.route.stages[stage].id]?.along ?? []
  const i = index - world.route.first[stage]
  let name = along[0]?.[1]
  for (const [k, n] of along) if (k <= i) name = n
  return name ?? world.route.stages[stage].name
}

/** Shown for a few seconds as a new day begins. */
function Title({ world, stage }: { world: World; stage: number }) {
  const s = world.route.stages[stage]
  return (
    <div className='title' aria-live='polite'>
      <p>Day {stage + 1}</p>
      <h2>{chapter(world, stage)}</h2>
      <p>
        {(s.distance / 1000).toFixed(1)} km, {Math.round(world.route.climb(stage))} m of climbing
      </p>
    </div>
  )
}

const hint = (mode: string) =>
  PHONE
    ? mode === 'free' ? 'Drag to move, pinch to zoom, twist to turn' : 'Slide along the line to walk, pinch to zoom'
    : mode === 'free' ? 'Drag to move, right-drag to turn, scroll to zoom' : 'Scroll to walk from scan to scan, Shift and scroll to zoom, drag to leave the path'

/** Scans whose marks would touch share one; clicking it goes through them in turn. */
function Marks({ world, width }: { world: World; width: number }) {
  const active = useStore((q) => q.active)
  const [over, setOver] = useState<number>()
  const groups = useMemo(() => {
    const out: { x: number; places: PlaceNode[] }[] = []
    for (const p of [...world.stops].filter((q) => q.splat).sort((a, b) => a.s - b.s)) {
      const x = p.s / world.route.length
      const last = out[out.length - 1]
      if (last && (x - last.x) * width < 13) last.places.push(p)
      else out.push({ x, places: [p] })
    }
    return out
  }, [world, width])
  const rest = useMemo(() => world.places.filter((p) => !p.splat), [world])
  const g = over === undefined ? undefined : groups[over]
  return (
    <div className='marks'>
      {rest.map((p) => (
        <s key={p.id} style={{ left: `${(p.s / world.route.length) * 100}%` }} />
      ))}
      {groups.map(({ x, places }, i) => {
        const at = places.findIndex((p) => p.id === active)
        return (
          <button
            key={places[0].id}
            tabIndex={-1}
            className={`${places.length > 1 ? 'many' : ''} ${places.some((p) => p.id.startsWith('drone')) ? 'air' : ''}`}
            aria-current={at >= 0 || undefined}
            aria-label={places.map((p) => p.name).join(', ')}
            style={{ left: `${x * 100}%` }}
            onPointerEnter={() => setOver(i)}
            onPointerLeave={() => setOver(undefined)}
            onClick={() => api.visit(places[(at + 1) % places.length])}
          />
        )
      })}
      {g && (
        <div className='tip' style={{ left: `clamp(110px, ${g.x * 100}%, calc(100% - 110px))` }}>
          {g.places.slice(0, 7).map((p) => (
            <b key={p.id} aria-current={p.id === active || undefined}>{p.name}</b>
          ))}
          {g.places.length > 7 && <span>and {g.places.length - 7} more</span>}
          <span>{day(g.places[0].when, timeZoneAt(g.places[0].position[1]), false)}</span>
        </div>
      )}
    </div>
  )
}

/** The timeline is the walk's own height profile. */
function Timeline({ world }: { world: World }) {
  const { route } = world
  const s = useStore((q) => q.s)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(900)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  const { line, ticks } = useMemo(() => {
    const n = 500
    const max = Math.max(...route.alt)
    let d = 'M0 40'
    for (let i = 0; i <= n; i++) {
      const a = route.alt[route.index((i / n) * route.length)]
      d += `L${(i * 1000) / n} ${(37 - (Math.max(0, a) / max) * 31).toFixed(1)}`
    }
    return { line: d + 'L1000 40Z', ticks: route.first.slice(1).map((i) => (route.s[i] / route.length) * 1000) }
  }, [route])
  const at = (s / route.length) * 1000
  const stage = useStore((q) => q.stage)
  const [day0, day1] = [route.stageStart(stage), route.first[stage + 1] === undefined ? route.length : route.stageStart(stage + 1)]
  return (
    <div className='timeline' ref={box}>
      <u style={{ left: `${(day0 / route.length) * 100}%`, width: `${((day1 - day0) / route.length) * 100}%` }} />
      <svg viewBox='0 0 1000 40' preserveAspectRatio='none' aria-hidden>
        <clipPath id='walked'>
          <rect x='0' y='0' width={at} height='40' />
        </clipPath>
        <path d={line} className='ahead' />
        <path d={line} className='walked' clipPath='url(#walked)' />
        {ticks.map((t) => (
          <line key={t} x1={t} x2={t} y1='36' y2='40' />
        ))}
      </svg>
      <i style={{ left: `${at / 10}%` }} />
      <input
        type='range'
        aria-label='Position along the walk'
        min={0}
        max={Math.round(route.length)}
        step={100}
        value={Math.round(s)}
        onChange={(e) => {
          set({ playing: false })
          rigRef.current?.scrub(+e.target.value)
        }}
      />
      <Marks world={world} width={width} />
    </div>
  )
}

/** Every day with its own height profile, drawn to one (square root) scale so that hard days look hard and flat ones still show. */
function Stages({ world, stage }: { world: World; stage: number }) {
  const { route } = world
  const ref = useRef<HTMLElement>(null)
  const active = useStore((q) => q.active)
  useEffect(() => ref.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus(), [])
  const days = useMemo(() => {
    const top = Math.max(...route.alt)
    const far = Math.max(...route.stages.map((s) => s.distance))
    return route.stages.map((s, i) => {
      const a = route.stageStart(i)
      const b = route.s[(route.first[i + 1] ?? route.s.length) - 1]
      const w = (s.distance / far) * 300
      let d = 'M0 44'
      for (let k = 0; k <= 90; k++) d += `L${((k / 90) * w).toFixed(1)} ${(42 - Math.sqrt(Math.max(0, route.at(a + ((b - a) * k) / 90).alt) / top) * 40).toFixed(1)}`
      return {
        s, a, line: `${d}L${w.toFixed(1)} 44Z`, up: route.climb(i),
        hours: (Date.parse(s.end) - Date.parse(s.start)) / 36e5,
        scans: world.stops.filter((p) => p.splat && p.s >= a && p.s <= b + 1),
      }
    })
  }, [world, route])
  return (
    <nav className='stages' ref={ref} aria-label='Days'>
      <div className='head'>
        <h2>{route.stages.length} days</h2>
        <button className='close' onClick={() => set({ stagesOpen: false })}>
          Close
        </button>
      </div>
      <ol>
        {days.map(({ s, a, line, up, hours, scans }, i) => (
          <li key={s.id} className={i === stage ? 'here' : ''}>
            <button className='go' aria-current={i === stage || undefined} onClick={() => rigRef.current?.jump(a)}>
              <b>{chapter(world, i)}</b>
              <span>{day(s.start, 'Europe/Madrid', false)}</span>
              <svg viewBox='0 0 300 44' preserveAspectRatio='none' aria-hidden>
                <path d={line} />
              </svg>
              <em>
                {(s.distance / 1000).toFixed(1)} km, {Math.round(up)} m up, {Math.floor(hours)} h {String(Math.round((hours % 1) * 60) % 60).padStart(2, '0')}
              </em>
            </button>
            {scans.length > 0 && (
              <p className='scans'>
                {scans.map((p) => (
                  <button key={p.id} className={p.id.startsWith('drone') ? 'air' : ''} aria-current={p.id === active || undefined} onClick={() => { set({ stagesOpen: false }); api.visit(p) }}>
                    {p.name}
                  </button>
                ))}
              </p>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
