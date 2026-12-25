import { useState } from 'react'
import { useStudio } from '../state'
import { Choice } from '../Look'
import { home } from '../camera'
import { JUMPS, jump } from '../views'
import { SIDES, above, front, last, side, useViews, whole } from './move'
import { wish } from './grip'
import type { Wish } from './wheel'
import './move.css'

const touch = () => matchMedia('(pointer: coarse)').matches
const mac = /mac/i.test(navigator.platform)

/** Buttons beside the picture that bring the camera to a view, and back. */
export function Views() {
  const camera = useStudio((q) => q.camera)
  const { back } = useViews()
  const small = () => matchMedia('(max-width: 800px), (max-height: 560px)').matches
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  if (camera === 'photo') return null
  // There the list goes away again, or it would cover what one wanted to see.
  const go = (f: () => void) => () => {
    f()
    setHelp(false)
    if (small()) setOpen(false)
  }
  return (
    <div className='views'>
      <button aria-expanded={open} onClick={() => { setOpen(!open); setHelp(false) }}>Views</button>
      {open && (
        <div className='all' role='group' aria-label='Go to a view'>
          <button onClick={go(whole)}>Whole place</button>
          <button onClick={go(above)}>From above</button>
          <button onClick={go(front)} title='Where visitors arrive'>Front</button>
          {JUMPS.filter(([j]) => j !== 'whole').map(([j, name]) => <button key={j} onClick={go(() => jump(j))}>{name}</button>)}
          <button onClick={go(home)} title='As when the place was opened'>Reset view</button>
          <button disabled={!back} onClick={go(last)}>Last view</button>
          <div className='sides' role='group' aria-label='From a side'>
            {SIDES.map(([letter, name, az]) => <button key={letter} aria-label={`From the ${name}`} title={`From the ${name}`} onClick={go(() => side(az))}>{letter}</button>)}
          </div>
          <button aria-expanded={help} onClick={() => setHelp(!help)}>How to move</button>
        </div>
      )}
      {help && open && <Help onClose={() => setHelp(false)} />}
    </div>
  )
}

const FINGERS = [['Turn', 'one finger'], ['Move', 'two fingers'], ['Zoom', 'pinch'], ['Turn around a spot', 'tap it twice'], ['Mark a spot', 'tap it once']]
const HAND = [
  ['Turn', 'press and drag'],
  ['Move', 'two fingers on the trackpad, or drag with the right button'],
  ['Zoom', 'pinch, or the mouse wheel'],
  ['Turn around a spot', 'click it twice'],
  ['Mark a spot', 'click it once'],
  ['Keys', 'arrows turn, W A S D move, + and − zoom, F shows the whole place'],
]
function Help({ onClose }: { onClose: () => void }) {
  const [is, set] = useState(wish.get())
  return (
    <div className='help scrolls' role='group' aria-label='How to move'>
      <dl>{(touch() ? FINGERS : HAND).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!touch() && (
        <>
          <p>If two fingers zoom instead of moving, or the wheel moves instead of zooming, say what you use:</p>
          <Choice name='What you use' value={is} options={[['auto', 'Find out'], ['pad', 'Trackpad'], ['wheel', 'Mouse']]} onChange={(v) => { wish.set(v as Wish); set(v as Wish) }} />
        </>
      )}
      <button onClick={onClose}>Close</button>
    </div>
  )
}

/** One line under the picture. */
export function advice(guest: boolean) {
  if (guest) return touch() ? 'This is how visitors move. Drag to turn, pinch to zoom' : 'This is how visitors move. Drag to turn, pinch or Ctrl and wheel to zoom'
  if (touch()) return 'One finger turns, two fingers move and zoom, tap to mark a spot'
  return mac ? 'Drag to turn, two fingers to move, pinch to zoom, click to mark a spot' : 'Drag to turn, right-drag to move, wheel to zoom, click to mark a spot'
}
