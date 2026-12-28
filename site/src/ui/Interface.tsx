import { useEffect, useMemo, useRef, useState } from 'react'
import { PHONE, timeZoneAt } from '../config'
import { countEvent } from '../count'
import type { PlaceNode, VisitNode, World } from '../journey'
import { type Quality, choose, useQuality } from '../quality'
import { get, set, useStore } from '../store'
import { foundAt, plays, tally } from '../world/hidden'
import { api, rigRef } from '../world/Scene'
import { Days } from './Days'
import { Arrival, End } from './End'
import { Strip, Today } from './Today'
import { closeDays, followAddress, openDays, say, share } from './address'
import { type Strip as Row, STEP, stripOf } from './strip'
import { chapter, clock, datesOf, day, grouped, houseOf, insideOf, nearby, titled, whereOf } from './words'

export function Interface({ world }: { world: World }) {
  const { mode, playing, stage, km, time, lat, active, loading, failed, zoom, brightSky, townCredit, stagesOpen, title, notice, missed, ready, progress, waiting, offline, lost, met, ending, unseen, visit, rests } = useStore()
  const { route, journey } = world
  const rig = () => rigRef.current
  /** The world takes a moment to stand; an early click waits for it. */
  const begin = () => (rig() ? rig()!.begin() : void setTimeout(begin, 50))
  const watch = () => (rig() ? rig()!.togglePlay() : void setTimeout(watch, 50))
  const total = Math.round(route.km[route.km.length - 1])
  const tz = timeZoneAt(lat)
  const st = route.stages[stage]
  const here = route.at(rigRef.current?.s ?? 0)
  const place = active ? world.byId.get(active) : undefined
  const pct = active ? loading[active] : undefined
  const placeTz = timeZoneAt(place?.position[1] ?? lat)
  // Beside a scan, or looking at it closely.
  const inside = !!place && (mode === 'place' || mode === 'path')
  const within = place && insideOf(place)
  const known = useKnown(km, mode === 'path')
  /** When exploring began: a double click on its button must not end it at once. */
  const since = useRef(0)

  useEffect(() => followAddress(world), [world])
  useTakeOver()
  useAwake(playing)
  // The sign comes once the reward has had its moment.
  useEffect(() => {
    if (!met) return
    const { found, of } = tally(world.places)
    const timer = setTimeout(() => say(found < of ? `You found me, ${found} of ${of}` : of > 1 ? `You found me, ${found} of ${of}. That is all of them!` : 'You found me!'), 900)
    return () => clearTimeout(timer)
  }, [met, world])

  const step = (d: 1 | -1) => {
    const p = rig()?.neighbour(d)
    if (p) rig()?.visit(p)
    else if (d > 0) rig()?.finish()
  }

  return (
    <div className={`ui ${mode} ${inside ? 'inside' : ''} ${brightSky && !inside ? 'sky' : ''} ${playing ? 'playing' : ''} ${ending ? 'ending' : ''} ${ready ? '' : 'early'} ${mode === 'place' && !__STUDIO__ ? 'exploring' : ''}`}>
      <p className='sr' role='status'>{notice ?? (title?.arrival ? `${world.words.arrival!.title}, ${world.words.arrival!.place}` : inside ? `${place.name}, ${within ? `${within.said}, ` : ''}${day(place.when, placeTz)}` : title?.visit && mode === 'path' ? `${title.visit.name}, ${datesOf(title.visit)}` : title && mode === 'path' ? `Day ${title.stage + 1}, ${chapter(world, title.stage)}` : '')}</p>
      <header>
        <h1>{journey.title}</h1>
        <p>{new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(route.stages[0].start))}</p>
      </header>

      {mode === 'overview' && (
        <div className='opening'>
          <button className='primary' onClick={() => { countEvent('camino-start'); begin() }} style={{ '--done': `${progress * 100}%` } as React.CSSProperties}>
            Start walking
          </button>
          <button className='watch' onClick={() => { countEvent('camino-start'); watch() }}>
            or sit back and watch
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
        <section key={place.id} className={unseen ? 'place unseen' : 'place'}>
          {within && <p className='within'>{within.line}</p>}
          <h2>{place.name}</h2>
          <p className='when'>
            {within?.room && <span>{within.room}</span>}
            {place.date ? `${place.visit ? '' : otherDay(place, (route.stages.find((q) => q.id === place.stage) ?? st).start, placeTz)}${day(place.date, placeTz)}, ${clock(Date.parse(place.date), placeTz)}` : ''}
            {place.date && place.dateCertain === false ? ' (date uncertain)' : ''}
          </p>
          {within?.brief && <p className='brief'>{within.brief}</p>}
          {failed[place.id] ? <p>This scan could not be loaded.</p> : pct !== undefined && pct < 1 && <p className='soft wait'>Gathering the points… {Math.round(pct * 100)}%</p>}
          <Facts items={[
            ['Position', degrees(...((place.of?.spot ? [place.of.position[1], place.of.position[0]] : [place.position[1], place.position[0]]) as [number, number]))],
            ['Height', `${Math.round(place.position[2] ?? route.at(place.pass).alt)} m`],
            // Where the path had ended nobody walked to it.
            ...(place.visit?.back ? [] : [['On the walk', `${route.at(place.s).km.toFixed(1)} km`] as [string, string]]),
          ]} />
          <p className='soft'>{place.id.startsWith('drone') ? `Filmed from the air. ${place.fitted?.by === 'map' ? 'Fitted to the map.' : 'Placed by the drone’s GPS.'}` : place.fitted?.by === 'map' ? 'Scanned by phone. Fitted to the map.' : within?.note ?? 'Scanned by phone. Placed by GPS; size and direction are estimated.'}</p>
          {plays(place) && foundAt(place.id) && <p className='met'><svg viewBox='0 0 20 20' aria-hidden><path d='M10 16 3 9M10 16 5.5 5M10 16V3M10 16l4.5-11M10 16l7-7M7 17.5h6' /></svg>You found me here</p>}
          <div className='acts'>
            {mode === 'place' ? (
              <>
                {/* Not while a double click on "Explore freely" is still going on. */}
                <button className='explore on' onClick={() => performance.now() - since.current > 600 && rig()?.walkOn()}>Walk on</button>
                <button onClick={() => performance.now() - since.current > 600 && rig()?.leave()}>Back to the walk</button>
              </>
            ) : !failed[place.id] && <button className='explore' disabled={!ready || loading[place.id] !== 1} onClick={(e) => {
              since.current = performance.now()
              // After a mouse the keys belong to the picture again.
              if (e.detail) e.currentTarget.blur()
              rig()?.explore(place)
            }}>Explore freely</button>}
            {mode !== 'place' && <button onClick={() => void share(`${titled(place)}, ${journey.title}`, place.id)}>Share</button>}
            {mode !== 'place' && place.of && place.nth! < place.of.rooms.length - 1 && <button onClick={() => rig()?.behind(place.of!.rooms[place.of!.rooms.length - 1])}>Walk past the other rooms</button>}
            {/* For whoever cannot point at things: seen only when the keyboard comes to it, and the same at every scan. */}
            {!failed[place.id] && <button className='ask' onClick={() => { if (!api.ask(place.id)) say('Not here.') }}>Is Dan here?</button>}
          </div>
        </section>
      )}

      {ending === 2 && <End world={world} />}
      {!inside && mode !== 'overview' && !ending && visit?.back && (
        <section className='now'>
          <h2>{visit.name}</h2>
          <p>{datesOf(visit)}</p>
          {missed && mode === 'path' && <p>The scan here could not be loaded.</p>}
          <Facts items={[['Walked', `${km.toFixed(1)} of ${total} km`]]} />
        </section>
      )}
      {!inside && mode !== 'overview' && !ending && !visit?.back && (
        <section className='now'>
          <h2>{nearby(world, here.stage, here.index)}</h2>
          {!rests && <p>{clock(time || Date.parse(st.start), tz)}</p>}
          {missed && mode === 'path' && <p>The scan here could not be loaded.</p>}
          <Facts items={[
            ['Walked', `${km.toFixed(1)} of ${total} km`],
            // Between two scans in a town nobody has walked: only what stays true is said.
            ...(rests ? [] : [
              ['Height', `${Math.round(here.alt)} m`],
              ['Pace', route.pace(rigRef.current?.s ?? 0) > 0.4 ? `${route.pace(rigRef.current?.s ?? 0).toFixed(1)} km/h` : 'resting'],
              ['Position', degrees(here.lat, world.terrain.origin[0] + here.x / world.terrain.mPerLon)],
            ] as [string, string][]),
          ]} />
        </section>
      )}
      {(!inside || title?.asked) && mode === 'path' && title && (title.arrival ? <Arrival key={title.asked} world={world} /> : title.visit ? <Back key={title.asked} visit={title.visit} brief={title.brief} /> : <Title key={`${title.stage} ${title.asked}`} world={world} stage={title.stage} brief={title.brief} />)}

      {notice && <p className='notice-line' aria-hidden>{notice}</p>}

      {mode === 'place' && place && !__STUDIO__ && <p className='sign'>Exploring <b>{place.name}</b></p>}

      {mode === 'free' && (
        <button className='return' onClick={() => rig()?.toPath()}>
          Back to the path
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

      <footer>
        {(mode === 'place' || (!inside && !ending && !(mode === 'path' && known))) && <p className='hint'>{hint(mode)}</p>}
        {mode !== 'overview' && <Today world={world} />}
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
          <button onClick={stagesOpen ? closeDays : openDays} aria-haspopup='dialog'>
            Days
          </button>
          {mode !== 'overview' && <button onClick={() => rig()?.toOverview()}>Whole route</button>}
        </div>
      </footer>

      {stagesOpen && <Days world={world} />}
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
        <Detail />
      </details>
    </div>
  )
}

/** How much grows along the path. Less of it is easier on an older phone. */
function Detail() {
  const { quality } = useQuality()
  const names: Record<Quality, string> = { full: 'Full', light: 'Light' }
  return (
    <p className='detail' role='group' aria-label='Detail along the path'>
      Detail along the path:{' '}
      {(['full', 'light'] as const).map((q) => (
        <button key={q} aria-pressed={q === quality} onClick={() => choose(q)}>{names[q]}</button>
      ))}
    </p>
  )
}

/** While it walks by itself, any touch, wheel or key hands the walk back at once. Only the play button is left alone. */
function useTakeOver() {
  useEffect(() => {
    const take = (e: Event) => {
      if (!get().playing) return
      const on = e.target as HTMLElement
      if (on.closest?.('.play')) return
      if (e instanceof KeyboardEvent && (['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || (e.key === ' ' && !on.closest?.('button')))) return
      rigRef.current?.stop()
    }
    const on = ['pointerdown', 'wheel', 'keydown']
    for (const k of on) addEventListener(k, take, { capture: true, passive: true })
    return () => on.forEach((k) => removeEventListener(k, take, true))
  }, [])
}

/** Whoever has walked a few kilometres knows how. */
function useKnown(km: number, on: boolean) {
  const from = useRef<number>(undefined)
  const [known, know] = useState(false)
  useEffect(() => {
    if (known || !on) return
    from.current ??= km
    if (Math.abs(km - from.current) > 3) know(true)
  }, [km, on, known])
  return known
}

/** Keeps the screen on while watching. */
function useAwake(playing: boolean) {
  useEffect(() => {
    if (!playing) return
    let lock: WakeLockSentinel | undefined
    let over = false
    const ask = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => (over ? void l.release() : (lock = l)), () => {})
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      over = true
      void lock?.release()
      document.removeEventListener('visibilitychange', ask)
    }
  }, [playing])
}

/** The day line below names the day of the walk. A scan made on another one says so, or there would be two dates and no reason. */
const otherDay = (p: PlaceNode, start: string, tz: string) => {
  const [a, b] = [p.date!, start].map((t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t)))
  return a === b ? '' : a > b ? 'Scanned later, on ' : 'Scanned earlier, on '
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

/** Shown for a few seconds as a new day begins. */
function Title({ world, stage, brief }: { world: World; stage: number; brief?: boolean }) {
  const s = world.route.stages[stage]
  return (
    <div className={brief ? 'title brief' : 'title'}>
      <p>Day {stage + 1}</p>
      <h2>{chapter(world, stage)}</h2>
      <p>
        {(s.distance / 1000).toFixed(1)} km, {Math.round(world.route.climb(stage))} m of climbing
      </p>
    </div>
  )
}

/** The same for the town the walk has come back to. */
function Back({ visit, brief }: { visit: VisitNode; brief?: boolean }) {
  const year = new Date(visit.places[0].when).getFullYear()
  return (
    <div className={brief ? 'title brief' : 'title'}>
      <h2>{visit.name}</h2>
      <p>{datesOf(visit)} {year}</p>
    </div>
  )
}

const hint = (mode: string) =>
  mode === 'place'
    ? PHONE ? 'One finger turns, two move and zoom, tap twice to go nearer' : 'Drag to turn, right-drag to move, scroll to zoom, double-click to go nearer, Esc for the walk'
    : PHONE
      ? mode === 'path' ? 'Slide up to walk, sideways to look around' : 'Slide up to walk, two fingers move the map'
      : mode === 'path' ? 'Scroll to walk from scan to scan, drag to look around' : 'Scroll to walk, drag to move the map, right-drag to turn it'

/** Scans whose marks would touch share one; clicking it goes through them in turn. The rooms of one building always do, however wide the screen is. */
function Marks({ world, width, row }: { world: World; width: number; row: Row }) {
  const active = useStore((q) => q.active)
  const [over, setOver] = useState<number>()
  const groups = useMemo(() => {
    const out: { x: number; places: PlaceNode[] }[] = []
    for (const p of [...world.stops].filter((q) => q.splat).sort((a, b) => a.s - b.s)) {
      const x = row.at(p.s)
      const last = out[out.length - 1]
      // What lies behind the path never goes together with what is still on it.
      if (last && !p.visit?.back === !last.places[0].visit?.back && ((x - last.x) * width < 13 || (p.nth && last.places.some((q) => q.of === p.of)))) last.places.push(p)
      else out.push({ x, places: [p] })
    }
    return out
  }, [world, width, row])
  const rest = useMemo(() => world.places.filter((p) => !p.splat), [world])
  const g = over === undefined ? undefined : groups[over]
  // Seven names at the most, and the present one is among them.
  const from = g ? Math.max(0, Math.min(g.places.findIndex((p) => p.id === active) - 6, g.places.length - 7)) : 0
  return (
    <div className='marks'>
      {rest.map((p) => (
        <s key={p.id} style={{ left: `${row.at(p.s) * 100}%` }} />
      ))}
      {groups.map(({ x, places }, i) => {
        const at = places.findIndex((p) => p.id === active)
        return (
          <button
            key={places[0].id}
            tabIndex={-1}
            className={`${places.length > 1 ? 'many' : ''} ${places.some((p) => p.id.startsWith('drone')) ? 'air' : ''}`}
            aria-current={at >= 0 || undefined}
            aria-label={grouped(places).map((q) => (q.house ? `${houseOf(q.house)}: ` : '') + q.places.map((p) => p.name).join(', ')).join('; ')}
            style={{ left: `${x * 100}%` }}
            onPointerEnter={() => setOver(i)}
            onPointerLeave={() => setOver(undefined)}
            onClick={() => api.visit(places[(at + 1) % places.length])}
          />
        )
      })}
      {g && (
        <div className='tip' style={{ left: `clamp(110px, ${g.x * 100}%, calc(100% - 110px))` }}>
          {grouped(g.places.slice(from, from + 7)).map(({ house, places }) => {
            const names = places.map((p) => <b key={p.id} aria-current={p.id === active || undefined}>{p.name}</b>)
            return house ? <div key={house.id} className='house'><em>{houseOf(house)}</em>{names}</div> : names
          })}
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
  const visit = useStore((q) => q.visit)
  const stage = useStore((q) => q.stage)
  const near = useStore((q) => (q.active ? world.byId.get(q.active) : undefined))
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
  const row = useMemo(() => stripOf(world, width), [world, width])
  const at = Math.min(1, s / route.length) * 1000
  const here = route.at(s)
  return (
    <div className='timeline' ref={box}>
      <svg viewBox='0 0 1000 40' preserveAspectRatio='none' aria-hidden style={{ width: `${row.path * 100}%` }}>
        <clipPath id='walked'>
          <rect x='0' y='0' width={Math.max(0, at)} height='40' />
        </clipPath>
        <path d={line} className='ahead' />
        <path d={line} className='walked' clipPath='url(#walked)' />
        {ticks.map((t) => (
          <line key={t} x1={t} x2={t} y1='4' y2='40' />
        ))}
      </svg>
      {row.visit && <u className={s > route.length ? 'met' : ''} style={{ left: `${row.piece * 100}%`, right: 0 }} />}
      <i style={{ left: `${row.at(s) * 100}%` }} />
      {/* For the keyboard and for screen readers. Pointers and fingers are the business of Strip. */}
      <input
        type='range'
        aria-label='Position along the walk'
        aria-valuetext={whereOf(world, stage, here.km, visit, near).said}
        min={0}
        max={row.most}
        step={STEP}
        value={row.step(s)}
        onChange={(e) => {
          set({ playing: false })
          rigRef.current?.scrub(row.back(+e.target.value))
        }}
      />
      <Strip world={world} width={width} row={row} />
      <Marks world={world} width={width} row={row} />
    </div>
  )
}
