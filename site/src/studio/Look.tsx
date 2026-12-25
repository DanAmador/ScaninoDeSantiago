import { useEffect, useState } from 'react'
import type { PlaceNode } from '../journey'
import { arrival } from './arrive'
import { capture, home, toVisitor } from './camera'
import { Settings } from './handles/Settings'
import { change } from './handles/history'
import { ctx } from './handles/look'
import { fit, join, room } from './handles/table'
import { useStudio } from './state'
import { base as baseOf, editable, entry as entryOf, setRaw, show } from './world'

export function Look({ p }: { p: PlaceNode }) {
  const raw = useStudio((q) => q.raw)
  const row = useStudio((q) => q.rows.find((r) => r.id === p.id))
  useStudio((q) => q.way)
  if (row && !editable(p.id))
    return (
      <div className='stack'>
        <p>This is what visitors see now. Choose a version to change how it looks.</p>
        <button onClick={() => void show(row.way)}>Show the recommended version</button>
      </div>
    )
  return (
    <div className='stack'>
      {raw && (
        <div className='tell'>
          <p>The raw splat is shown without these settings.</p>
          <button onClick={() => setRaw(false)}>As on the site</button>
        </div>
      )}
      <Settings key={p.id} p={p} />
      {row && !row.phone && <p className='soft'>The online version will have fewer points.</p>}
    </div>
  )
}

/** What is on screen becomes the arrival view, and the picture flies there. Gives back what to say about it. */
export function keepView(id: string, tall: boolean): string {
  const seen = capture()
  if (!seen) return 'Wait a moment, the splat is still coming.'
  const { scene, view } = entryOf(id)
  const c = ctx()
  const { view: next, off } = arrival(seen, c ? room(c, false, tall) : scene?.limits?.pitch, tall, view, baseOf(id).view)
  change(id, c ? join({ view: next }, fit(c, tall ? next.portrait! : next)) : { view: next })
  toVisitor()
  home()
  const who = tall
    ? `Phones will arrive like this. Computers keep ${view?.fixed ? 'the view you chose for them' : 'their own view'}.`
    : view?.portrait?.fixed
      ? 'Computers will arrive like this. Phones keep the view you chose for them.'
      : 'Visitors will arrive like this. Look at it in "Phone shape" too.'
  return off ? `${who} The site keeps the camera a little higher here.` : who
}

/** The picture is higher than wide, so the site arranges it for phones: the same measure as in rig.ts. */
export function useUpright() {
  const [tall, setTall] = useState(false)
  useEffect(() => {
    const el = document.querySelector('canvas')
    if (!el) return
    const o = new ResizeObserver(([e]) => setTall(e.contentRect.width / e.contentRect.height < 0.8))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return tall
}

export function Choice({ name, value, options, onChange }: { name: string; value: string; options: [value: string, label: string, short?: string][]; onChange: (v: string) => void }) {
  return (
    <div className='choice' role='group' aria-label={name}>
      {options.map(([v, label, short]) => (
        <button key={v} aria-pressed={v === value} aria-label={label} onClick={() => v !== value && onChange(v)}>{short ? <><span className='long'>{label}</span><span className='short'>{short}</span></> : label}</button>
      ))}
    </div>
  )
}
