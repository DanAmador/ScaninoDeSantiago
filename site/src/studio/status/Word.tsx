import { useEffect, useRef, useState } from 'react'
import type { Item } from '../desk'
import { comment, useDesk, write } from '../desk'
import { ABOUT, NAMES, type Name } from '../handles/parts'
import { ONLINE } from '../world'
import { useStudio } from '../state'
import './status.css'

/** Words about the whole scan or one part of it: no spot is needed. The same unfinished words on the board and in the scan. */
const key = (id: string) => `${id}#`
const abouts = new Map<string, Name | 'all'>()
export const unsaid = (id: string) => !!useDesk.getState().words[key(id)]?.trim()
export function Word({ item, about, onDone }: { item: Item; about?: Name; onDone: () => void }) {
  const { id } = item
  const way = useStudio((q) => (q.screen === 'place' && q.id === id ? q.way : undefined))
  const text = useDesk((q) => q.words[key(id)] ?? '')
  const sending = useDesk((q) => !!q.sending[id])
  const [part, set] = useState<Name | 'all'>(about ?? abouts.get(id) ?? 'all')
  const [said, say] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (about) set(about) }, [about])
  useEffect(() => void abouts.set(id, part), [id, part])
  useEffect(() => area.current?.focus({ preventScroll: true }), [])
  const add = async () => {
    const words = text.trim()
    if (!words) return area.current?.focus()
    if (sending) return
    say('Saving…')
    // On the board it is about the version that was decided about, or the recommended one.
    const about_ = way ?? (item.phone || useStudio.getState().screen === 'place' ? ONLINE : item.row!.judged?.way ?? item.row!.way)
    const got = await comment({ id, way: about_, text: words, ...(part !== 'all' && { part }) })
    if (!got) return
    if (got.wrong) return say(got.wrong)
    if ((useDesk.getState().words[key(id)] ?? '') === text) write(key(id), '')
    abouts.delete(id)
    onDone()
  }
  return (
    <form className='saying' onSubmit={(e) => { e.preventDefault(); void add() }} onKeyDown={(e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void add() }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone() }
    }}>
      <div className='about' role='group' aria-label='What it is about'>
        {(['all', ...NAMES] as const).map((n) => <button key={n} type='button' aria-pressed={part === n} onClick={() => { set(n); area.current?.focus({ preventScroll: true }) }}>{n === 'all' ? 'Whole scan' : ABOUT[n].name}</button>)}
      </div>
      <textarea ref={area} rows={2} maxLength={2000} value={text} onChange={(e) => write(key(id), e.target.value)} aria-label={`Comment on ${item.name}`} placeholder={part === 'all' ? 'What should be known about this scan?' : `What about ${part === 'me' ? 'where you were' : `the ${part}`}?`} />
      <div className='pair'>
        <button type='button' onClick={onDone}>Close</button>
        <button className='go' disabled={!text.trim() || sending}>Save comment</button>
      </div>
      {said && <p className='said' role='status'>{said}</p>}
    </form>
  )
}
