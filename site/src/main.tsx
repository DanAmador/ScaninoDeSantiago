import '@fontsource/alegreya/400.css'
import '@fontsource/alegreya/500.css'
import '@fontsource/alegreya-sans/400.css'
import '@fontsource/alegreya-sans/500.css'
import './style.css'
import './ui/ui.css'
import './ui/today.css'
import './count'
import { Canvas } from '@react-three/fiber'
import { Component, type ReactNode, Suspense, lazy, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { DATA_BASE, PHONE, PIXELS } from './config'
import { loadWorld, locate } from './journey'
import { early, final, later } from './net'
import { REST, drawable, fall, resumeAt } from './recover'
import { set, useStore } from './store'
import { Interface } from './ui/Interface'
import { Rest } from './ui/Rest'
import { Scene, api } from './world/Scene'

/** The same sentence as in index.html, so it stays in place until the walk has loaded. */
const ABOUT = document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content
/** The review screens. In the public build all of this is cut out (scripts/check-public.mjs makes sure). */
const studio = __STUDIO__ ? import('./studio') : undefined
const Studio = __STUDIO__ ? lazy(() => studio!) : undefined
const webgl2 = drawable()
// The whole land and its colours are the same for every address: they are on their way before the page has worked out where it begins.
if (webgl2 && !REST) for (const f of ['terrain/coarse.bin', 'landcover.json', 'landcover.bin']) early(DATA_BASE + f)

/** Something in the picture broke, or the browser refused one after all. Without this the whole page would be empty. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  componentDidCatch = () => fall()
  render = () => !this.state.broken && this.props.children
}

function App() {
  const world = useStore((q) => q.world)
  const error = useStore((q) => q.error)
  const offline = useStore((q) => q.offline)
  const ready = useStore((q) => q.ready)
  const lost = useStore((q) => q.lost)
  const mode = useStore((q) => q.mode)
  const days = useStore((q) => q.stagesOpen)
  const [resting, wake] = useState(REST || !webgl2)
  // The still picture from index.html stays until the world behind it is in place. It shows the whole route,
  // so it is left plain for whoever comes by a link to one stop.
  const covered = !ready && !lost
  const along = resting ? false : world ? mode !== 'overview' : location.hash.length > 1
  useEffect(() => {
    const still = document.getElementById('still')
    if (still) still.className = (!ready && along ? 'plain ' : '') + (lost ? 'lost' : covered ? '' : 'gone')
  }, [covered, ready, lost, along])
  const labels = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const load = async () => {
      for (;;)
        try {
          const w = await loadWorld()
          if (studio) await (await studio).prepare(w)
          // A link to one stop goes there without showing the whole route first.
          const at = locate(w, location.hash)
          const stage = at?.place ? Math.max(0, w.route.stages.findIndex((s) => s.id === at.place!.stage)) : w.route.at(at?.s ?? 0).stage
          return set({ world: w, error: undefined, offline: false, mode: at || resumeAt !== undefined ? 'path' : 'overview', stage, active: at?.place?.splat && at.place.id })
        } catch (e) {
          // A lost connection comes back; a file that is missing or broken does not.
          const over = final(e) || e instanceof SyntaxError || e instanceof TypeError
          set({ error: String(e), offline: !over })
          if (over) return
          await later(5000)
        }
    }
    void load()
  }, [])
  if (!world)
    return (
      <main className='overview'>
        <header>
          <h1>Camino de Santiago</h1>
          <p className='about'>{ABOUT}</p>
          {error && (
            <>
              <p role='status'>{__STUDIO__ ? `The places could not be loaded. ${error}` : offline ? 'The connection is weak. The walk begins by itself as soon as it is back.' : 'The walk could not be loaded.'}</p>
              <nav><button className='solid' onClick={() => location.reload()}>Try now</button></nav>
            </>
          )}
        </header>
      </main>
    )
  if (resting) return <Rest world={world} wake={() => wake(false)} />
  return (
    <>
      {/* Nothing is drawn while the days cover it, or once the picture is lost. */}
      <Guard>
        <Canvas frameloop={(days && ready) || lost ? 'never' : 'always'} flat dpr={[1, PIXELS]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 42 }}>
          <Scene world={world} labels={labels} />
        </Canvas>
      </Guard>
      <div className='labels' ref={labels}>
        {Array.from({ length: PHONE ? 3 : 6 }, (_, i) => (
          <button
            key={i}
            onClick={(e) => {
              const p = world.byId.get(e.currentTarget.dataset.id ?? '')
              if (p) api.press(p)
            }}
          >
            <b />
            <small />
          </button>
        ))}
      </div>
      <Interface world={world} />
      {Studio && <Suspense><Studio world={world} /></Suspense>}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
