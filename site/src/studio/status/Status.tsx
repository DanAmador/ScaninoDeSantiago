import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DATA_BASE } from '../../config'
import { Choice } from '../Look'
import { Mark } from '../Mark'
import { API } from '../api'
import { type Item, GROUPS, about as aboutItem, begun, decidedLine, differs, named, ofKind, openComments, sayOf, unsorted, useDesk } from '../desk'
import { Whose, check } from '../handles/Five'
import { ABOUT, doubts } from '../handles/parts'
import { Begin } from '../review/Review'
import { type Tab, now, tell, useStudio } from '../state'
import { base, open as visit } from '../world'
import { Word, unsaid } from './Word'
import { aboutOf, found, known, lastWords, plainDoubt, shown, unseen, useFound } from './known'
import './status.css'

const HINT: Partial<Record<Tab, string>> = {
  all: 'Every scan, in the order of the walk.',
  unseen: 'The computer worked out some of its parts, and you have not said yet that they look right. "It all looks right" inside of a scan does it for all five.',
}
const WHY = 'camino-studio-why'
/** Where the board was left: at which row, how many pixels below its upper edge that was, and how far down all of it. */
let left: { id: string; at: number; y: number } | undefined
// Whoever went on from scan to scan comes back to the last one.
useStudio.subscribe((a, b) => { if (left && a.id && a.id !== b.id) left = { ...left, id: a.id } })

/** Every scan in one line: what the computer worked out, what you changed and looked at, what you decided and said. */
export function Board({ all: every }: { all: Item[] }) {
  const { tab, kind, saved, drafts } = useStudio()
  const all = useMemo(() => every.filter((q) => ofKind(q, kind)).sort((a, b) => a.s - b.s), [every, kind])
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (!left) title.current?.focus({ preventScroll: true }); void found() }, [])
  const el = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const board = el.current!
    const was = left
    let n = 0
    let frame = 0
    const above = (row: Element) => row.getBoundingClientRect().top - board.getBoundingClientRect().top
    // Rows that were never in sight have only a guessed height, so once more when those around it are drawn.
    const back = () => {
      const row = board.querySelector<HTMLElement>(`li[data-id="${was!.id}"]`)
      // Decided meanwhile, it stands in another group.
      if (!row) return void (board.scrollTop = was!.y)
      board.scrollTop += above(row) - was!.at
      if (!n) row.querySelector<HTMLElement>('.to')?.focus({ preventScroll: true })
      frame = ++n < 12 ? requestAnimationFrame(back) : 0
    }
    // At its very top it begins there again.
    if (was) back()
    // Whoever scrolls meanwhile is left alone.
    const mine = () => cancelAnimationFrame(frame)
    const note = (row?: HTMLElement | null) => { if (row) left = board.scrollTop > 2 ? { id: row.dataset.id!, at: above(row), y: board.scrollTop } : undefined }
    const seen = (row: Element) => above(row) > -40 && above(row) < board.clientHeight
    let pressed: HTMLElement | null = null
    const press = (e: Event) => { pressed = (e.target as HTMLElement).closest<HTMLElement>('li[data-id]') }
    for (const w of ['wheel', 'pointerdown', 'keydown']) board.addEventListener(w, mine, { passive: true })
    board.addEventListener('click', press, true)
    return () => { mine(); note(pressed && seen(pressed) ? pressed : [...board.querySelectorAll<HTMLElement>('li[data-id]')].find(seen)) }
  }, [])
  const [why, setWhy] = useState(() => localStorage.getItem(WHY) === 'true')
  useEffect(() => { try { localStorage.setItem(WHY, String(why)) } catch { /* Closed again next time. */ } }, [why])
  const of = (t: Tab) => all.filter((q) => shown(q, t, drafts[q.id] ?? saved[q.id]))
  const mine = of(tab)
  // Nothing new: then everything, or the page would be empty.
  const rest = tab === 'look' && !mine.length
  const list = rest ? of('all') : mine
  const all_ = useFound((q) => q.all)
  const talk = of('talk')
  const wait = all.filter((q) => unsorted(q.row) > 0)
  const dirty = all.filter((q) => differs(saved[q.id], drafts[q.id]))
  const open = talk.reduce((n, q) => n + openComments(q.row).length, 0)
  const guess = all.filter((q) => q.open && q.group !== 'out').map((q) => ({ q, l: doubts(drafts[q.id] ?? saved[q.id], base(q.id), all_[q.id]?.sure) })).filter((x) => x.l.length)
  const about = tab === 'talk' ? `${open} comment${open === 1 ? ' is' : 's are'} not solved yet.` : HINT[tab] ?? GROUPS.find(([g]) => g === tab)?.[2]
  const button = (t: Tab, name: string, sign: React.ReactNode) => <button key={t} aria-pressed={t === tab} onClick={() => tell({ tab: t })}>{sign}{name}<b>{of(t).length}</b></button>
  const group = (g: Tab & (typeof GROUPS)[number][0]) => button(g, GROUPS.find(([k]) => k === g)![1], <Mark group={g} />)
  return (
    <main className='board' ref={el}>
      <header><h1 ref={title} tabIndex={-1}>Your splats</h1><a href={API}>How the training is going</a></header>
      <Begin all={every} />
      <div className='which'>
        <Choice name='Which ones' value={kind} options={([['all', 'All'], ['drone', 'Drone'], ['phone', 'Phone']] as const).map(([k, name]) => [k, `${name} ${every.filter((q) => ofKind(q, k)).length}`])} onChange={(v) => tell({ kind: v as 'all' })} />
        <label className='whys'><input type='checkbox' checked={why} onChange={(e) => setWhy(e.target.checked)} />Say why for every part</label>
      </div>
      <div className='groups' role='group' aria-label='Show'>
        {button('all', 'All', <svg className='mark' viewBox='0 0 24 24' aria-hidden><path d='M5 6h14v2.4H5zM5 10.8h14v2.4H5zM5 15.6h14V18H5z' /></svg>)}
        {group('look')}{group('redo')}{group('keep')}{group('out')}
        {button('unseen', 'Worked out, not looked at', <b className='whose auto' aria-hidden>○</b>)}
        {/* Only without the laptop nothing is known about what was decided. */}
        {all.some((q) => q.group === 'later') && group('later')}
        {all.some((q) => q.group === 'phone') && group('phone')}
        {button('talk', 'Open comments', <svg className='mark' viewBox='0 0 24 24' aria-hidden><path d='M5 5h14v10h-8l-4 4v-4H5z' /></svg>)}
      </div>
      {wait.length > 0 && <button className='compare-next go' onClick={() => void visit(wait[0].id)}>Compare versions: {wait[0].name}{wait.length > 1 && <small>{wait.length} splats wait</small>}</button>}
      {guess.length > 0 && <button className='onward' onClick={() => check(guess[0].q.id, guess[0].l[0])}>Next to check: {guess[0].q.name}, {ABOUT[guess[0].l[0]].name}<small> {guess.length} splat{guess.length > 1 ? 's have' : ' has'} something only guessed</small></button>}
      {dirty.length > 0 && <p className='tell'>Changed and not saved yet: {dirty.map((q, i) => <span key={q.id}>{i > 0 && ', '}<button className='plain' onClick={() => void visit(q.id)}>{q.name}</button></span>)}</p>}
      <p className='soft'>{mine.length ? about : tab === 'look' ? `No new splats to look at. They appear here by themselves.${open ? ` ${open} open comment${open > 1 ? 's' : ''} on ${talk.length} splat${talk.length > 1 ? 's' : ''}.` : ''}${list.length ? ' These are all of them:' : ''}` : 'Nothing here.'}</p>
      <p className='legend'><Whose state='yours' /><Seen /><Whose state='auto' /><Whose state='unsure' /></p>
      <ul className='cards rows'>
        {list.map((q, i) => <Line key={q.id} item={q} i={i} why={why} changed={differs(saved[q.id], drafts[q.id])} />)}
      </ul>
    </main>
  )
}
const day = (at: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at * 1000)
const Seen = ({ bare }: { bare?: boolean }) => <span className='whose seen'><b aria-hidden>✓</b>{!bare && 'You looked at it'}</span>

function Line({ item, i, changed, why }: { item: Item; i: number; changed: boolean; why: boolean }) {
  const { id, row } = item
  const [none, setNone] = useState(false)
  const [open_, unfold] = useState(false)
  const [writing, write] = useState(false)
  const mine = useStudio((q) => q.drafts[id] ?? q.saved[id])
  const all = useFound((q) => q.all)
  const parts = useMemo(() => (item.open ? known(id, mine, all) : []), [id, mine, all, item.open])
  const comments = openComments(row).length
  const last = lastWords(item)
  const words = useDesk((q) => begun(q, id) || begun(q, `${id}#`))
  const lost = useDesk((q) => q.lost[id])
  const wait = unsorted(row)
  const src = id.startsWith('drone') ? `${API}pic?id=${id}&plain` : `${DATA_BASE}stills/${encodeURIComponent(id)}.webp`
  const go = () => { if (now().tab === 'talk') tell({ partOf: undefined }); void visit(id) }
  const folded = !(why || open_)
  const left = unseen(mine).length
  const reasons = named(row?.judged?.reasons).join(', ').toLowerCase()
  const doubt = all[id]?.doubts?.[0]
  return (
    <li style={{ '--i': i } as CSSProperties} data-id={id}>
      <button className='to' disabled={!item.open} onClick={go}>
        <i>{!none && <img src={src} alt='' loading='lazy' decoding='async' onError={() => setNone(true)} />}</i>
        <span>
          <strong>{item.name}</strong>
          {/* What was decided, and what has happened since. */}
          <small className={`state ${item.group}`}><Mark group={item.group} live={item.live && !item.phone} phone={item.phone} />{row && row.group !== 'look' ? decidedLine(row) : aboutItem(item)}{row && row.group !== 'look' && row.judged?.when && <em> on {day(row.judged.at)}</em>}</small>
          {row?.group !== 'look' && reasons && <small>{reasons}</small>}
          {/* In its group it is said already. */}
          {row?.stale && row.verdict && row.group !== 'look' && <small className='talk'>New version since you decided</small>}
          {wait > 0 && <small className='talk'>{wait} versions to compare</small>}
          {changed && <small className='talk'>Changed, not saved</small>}
          {lost && <small className='talk'>{lost.text}</small>}
        </span>
      </button>
      {item.open && (
        <div className={`five-of${folded ? '' : ' told'}`}>
          <div className='chips'>
            {parts.map((k) => (
              <button key={k.name} className={k.state === 'yours' ? 'yours' : k.seen ? 'seen' : k.state} title={`${ABOUT[k.name].name}: ${[k.state === 'yours' ? '' : k.sure, k.why].filter(Boolean).join('. ')}`} onClick={() => check(id, k.name)}>
                <b>{k.seen && k.state !== 'yours' ? <Seen bare /> : <Whose state={k.state} bare />}{ABOUT[k.name].name}</b>
                <small>{k.state === 'yours' ? 'yours' : k.sure || (k.state === 'unsure' ? 'a guess' : 'worked out')}</small>
                {!folded && <em>{k.why}</em>}
              </button>
            ))}
          </div>
          {!folded && doubt && <p className='soft'>{plainDoubt(doubt)}</p>}
          {!why && <button className='plain' aria-expanded={open_} onClick={() => unfold(!open_)}>{open_ ? 'Less' : `Why${left ? `, ${left} of 5 not looked at` : ''}`}</button>}
        </div>
      )}
      {row && (
        <div className='talked'>
          {last && !writing && <p title={sayOf(last)}><b>{comments} open comment{comments > 1 ? 's' : ''}</b>{aboutOf(last) && <i>{aboutOf(last)}</i>}<q>{sayOf(last)}</q></p>}
          {writing ? <Word item={item} onDone={() => write(false)} /> : <button className={words ? 'talk' : ''} onClick={() => write(true)}>{words || unsaid(id) ? 'Go on with your comment' : 'Comment'}</button>}
        </div>
      )}
    </li>
  )
}
