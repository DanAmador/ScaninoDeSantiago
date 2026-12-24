import '@fontsource/alegreya/400.css'
import '@fontsource/alegreya/500.css'
import '@fontsource/alegreya-sans/400.css'
import '@fontsource/alegreya-sans/500.css'
import './style.css'
import { Canvas } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { PHONE } from './config'
import { loadWorld } from './journey'
import { set, useStore } from './store'
import { Interface } from './ui/Interface'
import { Scene, api } from './world/Scene'

const webgl2 = !!document.createElement('canvas').getContext('webgl2')

function App() {
  const { world, error } = useStore()
  const labels = useRef<HTMLDivElement>(null)
  useEffect(() => {
    loadWorld().then(
      (w) => {
        document.title = w.journey.title
        set({ world: w })
      },
      (e) => set({ error: String(e) }),
    )
  }, [])
  if (error) return <p className='notice'>The walk could not be loaded. {error}</p>
  if (!world) return <p className='notice'>…</p>
  if (!webgl2)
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
    <>
      <Canvas flat dpr={[1, PHONE ? 1.4 : 1.5]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 42 }}>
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
