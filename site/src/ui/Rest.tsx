import { useEffect, useState } from 'react'
import { DATA_BASE, timeZoneAt } from '../config'
import { type PlaceNode, type World, chaptersOf, dayOf, locate } from '../journey'
import { FELL, REST, afresh, drawable, rest, resumeAt } from '../recover'
import { chapter, clock, datesOf, day, grouped, houseOf, insideOf, roomsOf } from './words'

/** A still picture instead of the walk: after it fell three times in a row, or while the browser gives no picture.
 *  Goes on by a press, or by itself as soon as the browser gives one again. */
export function Rest({ world, wake }: { world: World; wake: () => void }) {
  const [can, setCan] = useState(drawable)
  // In the studio it is the place that is open, not where the walk behind it happens to be.
  const id = __STUDIO__ ? location.hash.slice(1) : resumeAt?.id
  const place = id ? world.byId.get(id) : undefined
  useEffect(() => void rest(), [])
  // A link to one scan leads to its picture in the list.
  useEffect(() => {
    if (can || FELL) return
    const at = locate(world, location.hash)
    const id = at?.visit?.id ?? at?.place?.id ?? (at && location.hash.slice(1))
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'center' })
  }, [])
  useEffect(() => {
    if (can) return REST ? undefined : wake()
    const timer = setInterval(() => !document.hidden && drawable() && setCan(true), 5000)
    return () => clearInterval(timer)
  }, [can, wake])

  if (!can && !FELL)
    return (
      <main className='plain'>
        <h1>{world.journey.title}</h1>
        <p>This browser cannot draw the landscape (it needs WebGL 2). These are the stages, with pictures of the scans.</p>
        <ol>
          {world.route.stages.map((s, i) => (
            <li key={s.id} id={s.id}>
              <h2>{chapter(world, i)}</h2>
              <p>{new Date(s.start).toLocaleDateString('en-GB')}, {(s.distance / 1000).toFixed(1)} km</p>
              <Stills scans={world.stops.filter((p) => p.splat && !p.visit?.back && dayOf(world, p) === i)} />
            </li>
          ))}
          {chaptersOf(world).map((v) => (
            <li key={v.id} id={v.id}>
              <h2>{v.name}</h2>
              <p>{datesOf(v)}</p>
              <Stills scans={v.places} />
            </li>
          ))}
        </ol>
      </main>
    )
  return (
    <main className='rest'>
      {place && <img src={`${DATA_BASE}stills/${encodeURIComponent(place.id)}.webp`} alt='' width={400} height={300} onError={(e) => e.currentTarget.remove()} />}
      <h1>{place?.name ?? world.journey.title}</h1>
      {place && insideOf(place) && <p>{insideOf(place)!.line}</p>}
      {can ? (
        <>
          <p>The picture stopped a few times. {__STUDIO__ ? 'Everything you changed is still here.' : 'Your place on the walk is kept.'}</p>
          <button className='primary' onClick={wake}>Go on from here</button>
          {place && !__STUDIO__ && <button onClick={afresh}>Start from the beginning</button>}
        </>
      ) : (
        <p role='status'>Your browser needs a short break from 3D. {__STUDIO__ ? 'This' : 'The walk'} goes on by itself in a minute or two, or at once if you reload the page.</p>
      )}
    </main>
  )
}

function Stills({ scans }: { scans: PlaceNode[] }) {
  return (
    <ul>
      {grouped(scans).map(({ house, places }) => house ? (
        <li key={house.id} id={house.id} className='house'>
          <h3>{houseOf(house)}</h3>
          <p>{roomsOf(house)}</p>
          <ul>{places.map((p) => <Still key={p.id} p={p} />)}</ul>
        </li>
      ) : <Still key={places[0].id} p={places[0]} line={insideOf(places[0])?.line} />)}
    </ul>
  )
}
/** One scan as a picture. It is loaded only once it comes into view: there are a hundred of them. */
function Still({ p, line }: { p: PlaceNode; line?: string }) {
  const tz = timeZoneAt(p.position[1])
  return (
    <li id={p.id} className='still'>
      <img src={`${DATA_BASE}stills/${encodeURIComponent(p.id)}.webp`} alt='' width={400} height={300} loading='lazy' decoding='async' onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
      <b>{p.name}</b>
      {line && <span>{line}</span>}
      <span>{day(p.when, tz, false)}, {clock(p.when, tz)}</span>
    </li>
  )
}
