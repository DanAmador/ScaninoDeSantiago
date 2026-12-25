import { useEffect, useRef } from 'react'
import { useStudio } from '../state'
import { Choice } from '../Look'
import { change } from '../handles/history'
import type { Ctx } from '../handles/look'
import { choose, useHandles } from '../handles/store'
import type { Item } from '../handles/table'
import type { Shape as Cut } from '../../world/setup'
import { numberOf, seeking, useClean } from './live'
import { NAMES, arm, copy, does, free, points, remove, swap } from './shapes'
import './clean.css'

const DRAWN: Record<Cut['kind'], string> = {
  ball: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15M2.5 10c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8',
  box: 'M10 2.5l6.5 3.6v7.8L10 17.5l-6.5-3.6V6.1zM3.5 6.1L10 9.7l6.5-3.6M10 9.7v7.8',
  cylinder: 'M4 5c0-1.4 2.7-2.5 6-2.5S16 3.6 16 5v10c0 1.4-2.7 2.5-6 2.5S4 16.4 4 15zM4 5c0 1.4 2.7 2.5 6 2.5S16 6.4 16 5',
  plane: 'M2 9.5L10 5.5l8 4-8 4zM10 14v4M10 18l-2-2M10 18l2-2',
}
const Icon = ({ kind }: { kind: Cut['kind'] }) => <svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d={DRAWN[kind]} /></svg>

/** Begins the group "Clean up": what may be placed, and how much goes in all. */
export function Clean({ c }: { c: Ctx }) {
  const { arming, count, said } = useClean()
  const wait = seeking(c.p)
  const { shapes, loose } = c.e.scene?.clean ?? {}
  if (!c.p.transform) return <p className='soft'>This scan has no known size yet, so nothing can be placed in it.</p>
  return (
    <div className='cleaning'>
      <p>Choose a shape, then press on what should go.</p>
      <div className='forms'>
        {(Object.keys(NAMES) as Cut['kind'][]).map((k) => (
          <button key={k} aria-pressed={arming === k} disabled={!free(c)} onClick={() => { choose(); arm(arming === k ? undefined : k) }}><Icon kind={k} />{NAMES[k]}</button>
        ))}
      </div>
      <p className='said' role='status'>{arming ? '' : said}</p>
      {!!(shapes?.length || loose) && (
        <p className='sum'>{wait ? 'Still looking for floaters…' : count ? <><b>{points(count.all)}</b> of {count.n.toLocaleString('en')} go, {percent(count.all / count.n)}</> : 'Counting the points…'}</p>
      )}
    </div>
  )
}
const percent = (v: number) => (v && v < 0.001 ? 'less than 0.1%' : `${(v * 100).toFixed(1)}%`)

/** What one can do with the chosen line of this group. */
export function Shape({ i, c }: { i: Item; c: Ctx }) {
  const { show, count } = useClean()
  const n = numberOf(i.key)
  const s = c.e.scene?.clean?.shapes?.[n]
  const set = (part: Partial<Cut>) => change(c.id, swap(c, n, part), '')
  // Whoever comes to a shape first sees what it takes.
  useEffect(() => { useClean.setState({ show: 'red' }) }, [i.key])
  // Chosen in the scene: its line comes into the panel.
  const top = useRef<HTMLSpanElement>(null)
  useEffect(() => { top.current?.closest('.line')?.scrollIntoView({ block: 'nearest' }) }, [i.key])
  const seen = <div className='seen'><span>What goes is shown</span><Choice name='What it takes is shown' value={show} options={[['red', 'Red'], ['gone', 'Gone']]} onChange={(v) => useClean.setState({ show: v as 'red' })} /></div>
  if (!s) {
    if (!c.e.scene?.clean?.loose) return null
    const [lonely, large, far] = count?.why ?? [0, 0, 0]
    return (
      <>
        {seen}
        {count && !seeking(c.p) && <p className='soft'>Alone in the air: {lonely.toLocaleString('en')}. Large and see-through: {large.toLocaleString('en')}. Far outside: {far.toLocaleString('en')}.{count.backdrop ? ' The sky and land far behind stay.' : ''}</p>}
      </>
    )
  }
  const level = s.kind === 'plane'
  return (
    <>
      <span ref={top} />
      <div className='stack'><Choice name='What goes' value={s.keep ? 'keep' : 'take'} options={level ? [['take', 'Remove what is below'], ['keep', 'Remove what is above']] : [['take', 'Remove what is inside'], ['keep', 'Keep only what is inside']]} onChange={(v) => set({ keep: v === 'keep' })} /></div>
      {!s.off && seen}
      <div className='pair three'>
        <button aria-pressed={!s.off} onClick={() => set({ off: !s.off })}>{s.off ? 'Off' : 'On'}</button>
        <button disabled={!free(c)} onClick={() => copy(c, n)}>Copy</button>
        <button onClick={() => remove(c, n)} aria-label={`Remove this shape, which ${does(s)}`}>Remove</button>
      </div>
    </>
  )
}

/** Over the picture, while it waits for a press. */
export function Arming() {
  const { arming, said } = useClean()
  const id = useStudio((q) => q.id)
  const group = useHandles((q) => q.group)
  useEffect(() => arm(), [id])
  useEffect(() => { if (group !== 'clear') arm() }, [group])
  useEffect(() => {
    document.body.classList.toggle('pressing', !!arming)
    return () => document.body.classList.remove('pressing')
  }, [arming])
  if (!arming) return null
  return (
    <div className='arming' role='status'>
      <Icon kind={arming} />
      <span>{said || 'Press on what should go'}</span>
      <button onClick={() => arm()}>Cancel</button>
    </div>
  )
}
