import { useEffect, useRef, useState } from 'react'
import { Choice } from '../Look'
import { type Ctx, metres, wind } from '../handles/look'
import { usePeek } from './second'
import { type Shape, highest, lay, least, most, shapeOf, subject } from './whole'

type Kind = 'circle' | 'half' | 'past'
/** Buttons for a whole path at once, and what one can say about it. */
export function Shapes({ c }: { c: Ctx }) {
  const [kind, choose] = useState<Kind>()
  const [s, set] = useState<Shape>()
  // The dots as this made them. Whoever has dragged one since goes on from there.
  const [made, make] = useState<unknown>()
  const path = c.e.scene?.path
  useEffect(() => { if (made && JSON.stringify(path) !== made) { choose(undefined); set(undefined); make(undefined) } }, [path, made])
  const put = (next: Shape, tag?: string) => {
    set(next)
    lay(c, next, tag)
    make(undefined)
  }
  // Remembered once it is in force, as it was written down.
  useEffect(() => { if (kind && s && !made) make(JSON.stringify(path)) }, [path, s])
  const begin = (k: Kind) => {
    const now = shapeOf(c)
    choose(k)
    put(k === 'circle' ? { ...now, round: 360 } : k === 'half' ? { ...now, round: 180 } : { ...now, round: 0 })
    usePeek.setState({ t: 0, playing: true })
    // Once "Save" has taken its place below: what one can say about it comes into sight.
    setTimeout(() => el.current?.scrollIntoView({ block: 'start' }), 60)
  }
  const el = useRef<HTMLDivElement>(null)
  const line = (name: string, short: string, value: number, min: number, max: number, step: number, read: (v: number) => string, key: keyof Shape) => (
    <label className='shape-line' key={key}>
      <span title={name}>{short}</span><output>{read(value)}</output>
      <input type='range' aria-label={name} min={min} max={max} step={step} value={value} aria-valuetext={read(value)} style={{ '--at': `${((value - min) / (max - min || 1)) * 100}%`, '--from': '0%' } as React.CSSProperties} onChange={(e) => put({ ...s!, [key]: +e.target.value }, `shape-${key}`)} />
    </label>
  )
  const m = subject(c)
  const from = (d: number) => { const r = (d * Math.PI) / 180; return wind(Math.sin(r), -Math.cos(r)) }
  return (
    <div className='shapes' ref={el}>
      <div className='three' role='group' aria-label='A whole path at once'>
        {([['circle', 'Circle it'], ['half', 'Half circle'], ['past', 'Pass by']] as const).map(([k, name]) => <button key={k} aria-pressed={kind === k} onClick={() => begin(k)}><Sign kind={k} />{name}</button>)}
      </div>
      {!kind && <p className='soft'>A whole path at once, round what it looks at now. Its dots can be dragged afterwards.</p>}
      {kind && s && (
        <div className='shape-lines' data-at={m.x.toFixed(1)}>
          {kind !== 'past' && line('How far round', 'Round', s.round, 90, 360, 10, (v) => `${v}°`, 'round')}
          {line('Distance', 'Distance', s.far, least(c), Math.max(most(c), s.far), 0.1, metres, 'far')}
          {line('Height above the ground', 'Height', s.high, 0.3, Math.max(highest(c), s.high), 0.1, metres, 'high')}
          {line('Where it begins', 'Start', s.start, 0, 359, 1, from, 'start')}
          <Choice name='Direction, seen from above' value={s.clock ? 'clock' : 'other'} options={[['clock', 'Clockwise'], ['other', 'The other way']]} onChange={(v) => put({ ...s, clock: v === 'clock' })} />
        </div>
      )}
    </div>
  )
}
const Sign = ({ kind }: { kind: Kind }) => (
  <svg viewBox='0 0 24 24' aria-hidden className='arrow'>
    <circle cx='12' cy={kind === 'half' ? 14 : 12} r='1.6' fill='currentColor' stroke='none' />
    <path d={kind === 'circle' ? 'M14.7 4.5a8 8 0 1 0 4.6 4.2M19.8 4.6l-.4 4.3-4.2-.6' : kind === 'half' ? 'M4 15a8 8 0 0 1 16 0M22.4 12.4L20 15.6l-3-2.6' : 'M3 18.5h17M17.2 15.4l3.3 3.1-3.3 3.1'} />
  </svg>
)
