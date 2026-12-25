import { useEffect, useState } from 'react'
import { DATA_BASE } from '../config'
import type { World } from '../journey'
import { FELL, REST, afresh, drawable, rest, resumeAt } from '../recover'

/** A still picture instead of the walk: after it fell three times in a row, or while the browser gives no picture.
 *  Goes on by a press, or by itself as soon as the browser gives one again. */
export function Rest({ world, wake }: { world: World; wake: () => void }) {
  const [can, setCan] = useState(drawable)
  // In the studio it is the place that is open, not where the walk behind it happens to be.
  const id = __STUDIO__ ? location.hash.slice(1) : resumeAt?.id
  const place = id ? world.byId.get(id) : undefined
  useEffect(() => void rest(), [])
  useEffect(() => {
    if (can) return REST ? undefined : wake()
    const timer = setInterval(() => !document.hidden && drawable() && setCan(true), 5000)
    return () => clearInterval(timer)
  }, [can, wake])

  if (!can && !FELL)
    return (
      <main className='plain'>
        <h1>{world.journey.title}</h1>
        <p>This browser cannot draw the landscape (it needs WebGL 2). These are the stages.</p>
        <ol>
          {world.route.stages.map((s) => (
            <li key={s.id}>
              {s.name}, {new Date(s.start).toLocaleDateString('en-GB')}, {(s.distance / 1000).toFixed(1)} km
            </li>
          ))}
        </ol>
      </main>
    )
  return (
    <main className='rest'>
      {place && <img src={`${DATA_BASE}stills/${encodeURIComponent(place.id)}.webp`} alt='' width={400} height={300} onError={(e) => e.currentTarget.remove()} />}
      <h1>{place?.name ?? world.journey.title}</h1>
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
