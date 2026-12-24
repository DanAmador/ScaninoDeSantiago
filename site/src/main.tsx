import '@fontsource/alegreya/400.css'
import '@fontsource/alegreya/500.css'
import '@fontsource/alegreya-sans/400.css'
import '@fontsource/alegreya-sans/500.css'
import './style.css'
import './count'
import { Canvas } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { PHONE, PIXELS } from './config'
import { loadWorld } from './journey'
import { final, later } from './net'
import { set, useStore } from './store'
import { Interface } from './ui/Interface'
import { Scene, api } from './world/Scene'

/** The same sentence as in index.html, so it stays in place until the walk has loaded. */
const ABOUT = document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content
const webgl2 = !!document.createElement('canvas').getContext('webgl2')

function App() {
  const { world, error, ready, mode, lost } = useStore()
  // The still picture from index.html stays until the world behind it is in place. It shows the whole route.
  const covered = !ready && !lost && !error
  useEffect(() => {
    const still = document.getElementById('still')
    if (still) still.className = (world && !ready && mode !== 'overview' ? 'plain ' : '') + (lost ? 'lost' : covered ? '' : 'gone')
  }, [covered, ready, lost, mode, world])
  const labels = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const load = async () => {
      for (;;)
        try {
          return set({ world: await loadWorld(), error: undefined })
        } catch (e) {
          // A lost connection comes back; a file that is missing or broken does not.
          set({ error: String(e) })
          if (final(e) || e instanceof SyntaxError || e instanceof TypeError) return
          await later(5000)
        }
    }
    void load()
  }, [])
  if (error) return <p className='notice'>The walk could not be loaded. {error}</p>
  if (!world)
    return (
      <main className='overview'>
        <header>
          <h1>Camino de Santiago</h1>
          <p className='about'>{ABOUT}</p>
        </header>
      </main>
    )
  if (!webgl2) {
    document.getElementById('still')?.remove()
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
  }
  return (
    <>
      <Canvas flat dpr={[1, PIXELS]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 42 }}>
        <Scene world={world} labels={labels} />
      </Canvas>
      <div className='labels' ref={labels}>
        {Array.from({ length: PHONE ? 3 : 6 }, (_, i) => (
          <button
            key={i}
            onClick={(e) => {
              const p = world.byId.get(e.currentTarget.dataset.id ?? '')
              if (p) api.visit(p)
            }}
          >
            <b />
            <small />
          </button>
        ))}
      </div>
      <Interface world={world} />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
