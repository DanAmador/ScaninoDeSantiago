import { type CSSProperties, type PointerEvent as Point, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { REDUCED_MOTION } from '../config'
import { API, type Row, type Way } from './api'
import { type Item, choices, decided, favourites, fresh, judge, order, rank, reference, retired, wayLine, wayName, wayNumber } from './desk'
import { type Ask, moved } from './order'
import { useQueue } from './review/queue'
import { comparing, now, tell, useStudio } from './state'
import { again, blink, divide, hold, peek, useVersions } from './versions'
import { ONLINE, blind, early, open as visit, pair, showWay, sighted } from './world'

const nameOf = (w: string) => wayName(w === ONLINE ? undefined : w)
export const Pick = () => <em className='pick'>Claude&rsquo;s pick</em>

/** The versions in the order of the strip: as ranked so far, then the others, then those only there to compare with. */
function useStrip(item: Item): string[] {
  const every = useStudio((q) => q.every)
  const row = item.row
  if (!row) return []
  const { tiers, open } = order(row)
  const rest = row.ways.filter((w) => !retired(w.way) && reference(row, w)).map((w) => w.way)
  return [...tiers.flat(), ...open, ...rest, ...(every ? row.ways.filter((w) => retired(w.way)).map((w) => w.way) : []), ...(item.live ? [ONLINE] : [])]
}
/** Its number, as in the strip, on the slider and in the list. */
const Number_ = ({ row, way }: { row?: Row; way: string }) => {
  const n = wayNumber(row, way)
  return n ? <b className='number'>{n}</b> : null
}
/** Is a version on screen, so that others can come beside it? */
const useStands = () => useVersions((q) => Object.keys(q.held).length > 0)
const typing = (e: Event) => !!(e.target as HTMLElement).closest?.('input:not([type=range]), textarea, select, dialog')

// ---- over the picture
export function Strip({ item, children }: { item: Item; children: ReactNode }) {
  const ways = useStrip(item)
  const { blind: two, bare, camera, shot, shots, fade } = useStudio()
  const way = useStudio((q) => q.way) ?? ONLINE
  const { held, a, b, at, line, blink: blinks, coming, pictures, view } = useVersions()
  const row = item.row
  const has = ways.length > 1
  const list = two ? [two.a, two.b] : ways
  const key = list.join()

  // Those that are likely to be wanted next are fetched while nobody waits, as far as there is room.
  const busy = Object.values(held).some((h) => h.state === 'loading')
  const count = Object.keys(held).length
  useEffect(() => {
    if (!has || !count || busy || coming || two || !row) return
    const small = new Set(choices(row).map((w) => w.way))
    const i = ways.indexOf(way)
    const near = [row.pick?.way, ways[i + 1], ways[i - 1], ...ways].find((w) => w && small.has(w) && !held[w])
    if (!near) return
    const t = setTimeout(() => early(near), 1200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has, count, busy, coming, way, key, !!two])

  // Before the site hears them: there the arrows walk on, and space starts the walk.
  useEffect(() => {
    if (!has) return
    const down = (e: KeyboardEvent) => {
      if (typing(e) || now().pointing || e.altKey || e.ctrlKey || e.metaKey || !comparing()) return
      const on = e.target as HTMLElement
      const range = on.matches?.('input[type=range]')
      // The slider between two versions moves with Shift and the arrows; without Shift they choose a version, as everywhere.
      const own = range && (!on.closest('.mix') || e.shiftKey)
      // While all splats are gone through the numbers say what is wrong, see review/Review.tsx.
      const n = (two || !useQueue.getState().on) && e.key >= '1' && e.key <= '9' ? +e.key : 0
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      const by = n ? (two ? list[n - 1] : list.find((w) => wayNumber(row, w) === n)) : undefined
      if (by) pickWay(by)
      else if (d && !own && now().camera !== 'photo' && !on.closest?.('[role=tab]')) {
        const from = useVersions.getState().coming ?? now().way ?? ONLINE
        pickWay(list[(list.indexOf(from) + d + list.length) % list.length])
      } else if (e.key === ' ' && (on.closest?.('.strip') || !on.closest?.('button, a, summary'))) {
        if (!e.repeat) peek(true)
      } else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const up = (e: KeyboardEvent) => e.key === ' ' && peek(false)
    const off = () => peek(false)
    addEventListener('keydown', down, true)
    addEventListener('keyup', up, true)
    addEventListener('blur', off)
    return () => {
      removeEventListener('keydown', down, true)
      removeEventListener('keyup', up, true)
      removeEventListener('blur', off)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [has, key])

  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    el?.scrollIntoView({ block: 'nearest', inline: 'center' })
    // Only one looks chosen: the focus follows.
    if (root.current?.contains(document.activeElement)) el?.focus({ preventScroll: true })
  }, [way])
  const [more, setMore] = useState(false)
  const mixed = a && b ? [a, b] : undefined
  // Without the panel the slider and the strip stay, and the site's own words go: the whole picture to compare in.
  const paired = has && !!mixed
  useEffect(() => {
    document.body.dataset.paired = String(paired)
    return () => void delete document.body.dataset.paired
  }, [paired])
  if (bare && !mixed) return null
  const label = (w: string) => (two ? (w === two.a ? 'A' : 'B') : nameOf(w))
  const side = (w: string) => <span className='side'>{!two && <Number_ row={row} way={w} />}<span className={two ? '' : 'long'}>{label(w)}</span>{!two && !wayNumber(row, w) && <span className='short'>Site</span>}</span>
  return (
    <>
      {line && <Line />}
      <div className='compare'>
        {children}
        {has && mixed && camera !== 'photo' && (
          <div className='mix' data-more={more}>
            {side(mixed[0])}
            <input type='range' min={0} max={1} step={0.01} value={at} style={{ '--at': `${at * 100}%` } as CSSProperties} aria-label={line ? 'Move the line' : `From ${label(mixed[0])} to ${label(mixed[1])}`} onChange={(e) => hold(+e.target.value)} onPointerUp={(e) => e.currentTarget.blur()} />
            {side(mixed[1])}
            <button className='dots-more' aria-label='More ways to compare' aria-expanded={more} onClick={() => setMore(!more)}>⋯</button>
            <div className='ways'>
              <Other />
              <button aria-pressed={line} onClick={() => divide(!line)}>Line</button>
              <button aria-pressed={blinks} onClick={() => blink(!blinks)}>Blink</button>
            </div>
          </div>
        )}
        {has && !two && (
          <Reel el={root} count={ways.length}>
            {camera === 'photo' && shots[shot] && (
              <button aria-pressed={fade > 0.5} onClick={() => tell({ fade: 1 })}>
                <i><img src={`${API}photo?id=${item.id}&name=${encodeURIComponent(shots[shot].name)}&w=256`} alt='' /></i>
                <span>Real photo</span>
              </button>
            )}
            {ways.map((w) => {
              const h = held[w]
              const p = pictures[w]
              return (
                <button key={w} aria-pressed={w === way && !(camera === 'photo' && fade > 0.5)} aria-busy={coming === w || undefined} title={nameOf(w)} onClick={() => pickWay(w)}>
                  <i className={!p ? 'none' : p.view !== view ? 'old' : ''}>
                    {p && <img src={p.url} alt='' />}
                    <Number_ row={row} way={w} />
                    {w === row?.pick?.way && <em aria-label='Claude’s pick'>★</em>}
                    {h?.state === 'loading' && <progress max={1} value={h.share} aria-label='Loaded' />}
                  </i>
                  <span>{nameOf(w)}</span>
                  {h?.state === 'failed' ? <small>did not load, press again</small> : coming === w ? <small>{h && h.share < 0.9 ? `loading ${Math.round(h.share * 100)}%` : 'getting ready'}</small> : null}
                </button>
              )
            })}
          </Reel>
        )}
      </div>
    </>
  )
}
/** The strip, with an arrow at each end where it goes on. */
function Reel({ el, count, children }: { el: RefObject<HTMLDivElement | null>; count: number; children: ReactNode }) {
  const [ends, setEnds] = useState([false, false])
  const look = () => {
    const q = el.current
    if (q) setEnds([q.scrollLeft > 4, q.scrollLeft + q.clientWidth < q.scrollWidth - 4])
  }
  useEffect(() => {
    look()
    const o = new ResizeObserver(look)
    o.observe(el.current!)
    return () => o.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])
  const go = (d: number) => el.current?.scrollBy({ left: d * el.current.clientWidth * 0.7, behavior: REDUCED_MOTION ? 'auto' : 'smooth' })
  return (
    <div className='reel'>
      <div className={`strip${ends[0] ? ' before' : ''}${ends[1] ? ' after' : ''}`} ref={el} role='group' aria-label='Versions' onScroll={look}>{children}</div>
      {ends[0] && <button className='far left' tabIndex={-1} aria-label='Earlier versions' onClick={() => go(-1)}>‹</button>}
      {ends[1] && <button className='far right' tabIndex={-1} aria-label='More versions' onClick={() => go(1)}>›</button>}
    </div>
  )
}
/** In a photo the version is shown instead of it. */
function pickWay(w: string) {
  if (now().camera === 'photo') tell({ fade: 0 })
  showWay(w)
}
/** Shows the other one as long as it is held down. */
function Other() {
  const down = (e: Point<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    peek(true)
  }
  return <button className='hold' onPointerDown={down} onPointerUp={() => peek(false)} onPointerCancel={() => peek(false)} onContextMenu={(e) => e.preventDefault()} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && peek(true)} onKeyUp={() => peek(false)}>Hold for the other</button>
}
/** The line between two versions, to be dragged across the picture. */
function Line() {
  const at = useVersions((q) => q.at)
  const move = (e: Point<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.parentElement!.getBoundingClientRect()
    hold(Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)))
  }
  return (
    <div className='picture divide'>
      <div style={{ left: `${at * 100}%` }} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={move}><i aria-hidden>‹ ›</i></div>
    </div>
  )
}

// ---- the tab in the panel
const ORDINAL = ['1st', '2nd', '3rd']
/** What the next questions would settle, in words. */
function offer(ask: Ask, begun: boolean): [string, string] {
  const n = ask.left === 1 ? 'One question' : `${ask.left} questions`
  if (ask.stage === 'favourite') return [begun ? 'Go on comparing' : 'Help me decide', `${n} to find your favourite: two at a time, without names. Stop whenever you like.`]
  if (ask.stage === 'others') return [ask.left === 1 ? 'Compare the other one too' : `Compare the other ${ask.left} too`, `${n}: is one of them better than your favourite?`]
  return ['Sort out second and third place', `At most ${n.toLowerCase()}, only if you want to.`]
}
function Offer({ ask, begun, quiet }: { ask: Ask; begun: boolean; quiet?: boolean }) {
  const stands = useStands()
  const [name, line] = offer(ask, begun)
  return <><button className={ask.stage === 'favourite' && !quiet ? 'go' : 'quiet'} disabled={!stands} onClick={() => blind(ask)}>{name}</button><p className='soft'>{stands ? line : 'As soon as the splat is here.'}</p></>
}
export function Versions({ item }: { item: Item }) {
  const row = item.row!
  const every = useStudio((q) => q.every)
  const seek = useStudio((q) => q.seek)
  const way = useStudio((q) => q.way) ?? ONLINE
  const coming = useVersions((q) => q.coming)
  const [wrong, setWrong] = useState('')
  const [busy, setBusy] = useState(false)
  const { tiers, open, ask } = order(row)
  const list = tiers.flat()
  const log = row.trial?.log ?? []
  const put = async (w: string, to: number) => setWrong(await rank(row, { order: moved(tiers, w, to) }))
  const others = row.ways.filter((w) => !retired(w.way) && reference(row, w))
  const old = row.ways.filter((w) => retired(w.way))
  const best = row.pick && row.ways.some((w) => w.way === row.pick!.way) ? row.pick : undefined
  const [mine] = favourites(row)
  const kept = row.verdict === 'keep' && decided(row) && row.judged?.way === mine
  const head = useRef<HTMLDivElement & HTMLHeadingElement>(null)
  useEffect(() => {
    if (!seek) return
    tell({ seek: false })
    requestAnimationFrame(() => head.current?.scrollIntoView({ block: 'start' }))
  }, [seek])
  const card = (w: string, at?: number) => <Version key={w} row={row} way={w} facts={row.ways.find((x) => x.way === w)} on={(coming ?? way) === w} at={at} count={list.length} put={put} />
  return (
    <div className='stack'>
      {mine && (
        <div className='advised' ref={head}>
          <p>Your favourite: <strong>{wayName(mine)}</strong></p>
          {mine !== way && <button onClick={() => showWay(mine)}>Show it</button>}
          {kept ? <p className='soft'>You kept it.</p> : <button className='go' disabled={busy} onClick={() => { setBusy(true); void judge(row, 'keep', mine).then((w) => { setWrong(w); setBusy(false) }) }}>Keep it</button>}
        </div>
      )}
      {best && best.way !== mine && <div className='advised'><p><Pick /> <strong>{wayName(best.way)}</strong></p><p>{best.why}</p>{best.way !== way && <button onClick={() => showWay(best.way)}>Show it</button>}</div>}
      {best && best.way === mine && <p className='soft'>It is also Claude&rsquo;s pick. {best.why}</p>}
      {ask && <Offer ask={ask} begun={!!list.length} quiet={!!mine} />}
      {!!list.length && <><h3 ref={mine ? undefined : head}>Your order</h3><ol className='ranked'>{list.map((w, i) => card(w, i))}</ol></>}
      {!!open.length && <><h3>{list.length ? 'Not in your order yet' : 'Versions'}</h3><ol className='ranked'>{open.map((w) => card(w))}</ol></>}
      {!!log.length && <button className='quiet' onClick={() => void rank(row, { undo: log.at(-1)!.key }).then(setWrong)}>Undo the last answer</button>}
      {wrong && <p className='tell' role='alert'>{wrong}</p>}
      {(!!others.length || item.live) && <><h3>Only to compare with</h3><ol className='ranked'>{others.map((w) => card(w.way))}{item.live && card(ONLINE)}</ol></>}
      {!!old.length && <button className='quiet' onClick={() => tell({ every: !every })}>{every ? 'Hide old copies' : `Show all, ${old.length} old copies too`}</button>}
      {every && <ol className='ranked'>{old.map((w) => card(w.way))}</ol>}
    </div>
  )
}
function Version({ row, way, facts, on, at, count, put }: { row: Row; way: string; facts?: Way; on: boolean; at?: number; count: number; put: (w: string, to: number) => void }) {
  const el = useRef<HTMLLIElement>(null)
  const [drag, setDrag] = useState<{ y: number; by: number }>()
  const choice = facts && !retired(way) && !reference(row, facts)
  /** Between which rows it was let go. */
  const target = () => {
    const mine = el.current!.getBoundingClientRect()
    const y = mine.top + mine.height / 2
    return [...el.current!.closest('.stack')!.querySelectorAll<HTMLElement>('li[data-at]')].filter((q) => q !== el.current && q.getBoundingClientRect().top + q.offsetHeight / 2 < y).length
  }
  const words = row.trial?.words?.[way] ?? ''
  const judged = row.verdict === 'keep' && row.judged?.way === way
  return (
    <li ref={el} data-at={at} className={`${on ? 'on' : ''}${drag ? ' drag' : ''}`} style={drag && { transform: `translateY(${drag.by}px)` }}>
      <div className='row'>
        {choice && (
          <span className='grip' aria-hidden title='Drag to change the order'
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ y: e.clientY, by: 0 }) }}
            onPointerMove={(e) => drag && setDrag({ ...drag, by: e.clientY - drag.y })}
            onPointerUp={() => { if (drag && Math.abs(drag.by) > 12) { const to = target(); if (to !== at) put(way, to) } setDrag(undefined) }}
            onPointerCancel={() => setDrag(undefined)}>{at === undefined ? '≡' : ORDINAL[at] ?? `${at + 1}th`}</span>
        )}
        <button className='see' aria-pressed={on} onClick={() => showWay(way)}>
          <strong><Number_ row={row} way={way} />{nameOf(way)}</strong>
          <small>{judged && <b>Kept. </b>}{facts ? wayLine(row, facts) : 'What visitors see today'}</small>
        </button>
        {choice && <span className='steps'>
          <button aria-label={`${nameOf(way)}: better`} disabled={at === 0} onClick={() => put(way, at === undefined ? count : at - 1)}>▲</button>
          <button aria-label={`${nameOf(way)}: worse`} disabled={at === undefined || at === count - 1} onClick={() => put(way, at! + 1)}>▼</button>
        </span>}
      </div>
      {on && facts && <Words key={way} row={row} way={way} words={words} />}
      {!on && words && <p className='soft'>&ldquo;{words}&rdquo;</p>}
    </li>
  )
}
/** A short remark. Saved when the field is left, and only if it was changed here: it may be written on another device too. */
function Words({ row, way, words }: { row: Row; way: string; words: string }) {
  const [text, setText] = useState<string>()
  const [said, say] = useState('')
  const live = useRef({ text, words, row })
  live.current = { text, words, row }
  const save = async () => {
    const { text, words, row } = live.current
    if (text === undefined) return
    const wrong = text.trim() === words ? '' : await rank(row, { way, words: text.trim() })
    say(wrong || (text.trim() === words ? '' : 'Saved'))
    if (!wrong && live.current.text === text) setText(undefined)
  }
  // Also when another version is chosen while the field is still open.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => void save(), [])
  return <><input className='words' value={text ?? words} maxLength={500} placeholder='Short remark, if you like' aria-label={`Remark about ${nameOf(way)}`} onChange={(e) => { setText(e.target.value); say('') }} onBlur={() => void save()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />{said && <p className='said' role='status'>{said}</p>}</>
}

// ---- two without names
/** Takes the place of the panel. Nothing tells which is which until the favourite is found, or until it is stopped. */
export function Blind({ item, next }: { item: Item; next?: Item }) {
  const row = item.row!
  const two = useStudio((q) => q.blind)!
  const { held, coming } = useVersions()
  const way = useStudio((q) => q.way) ?? ONLINE
  const [told, setTold] = useState<{ win: 'a' | 'b' | 'same'; key: string; sure?: boolean }>()
  const [wrong, setWrong] = useState('')
  const [ready, setReady] = useState(false)
  const el = useRise()
  // Asked again and again: the place itself may still be on its way, and the second is fetched as soon as there is room.
  useEffect(() => {
    setReady(false)
    const t = setInterval(() => {
      if (!pair()) return
      setReady(true)
      clearInterval(t)
    }, 250)
    return () => clearInterval(t)
  }, [two])
  const { ask, tiers } = order(row)
  const answer = async (win: 'a' | 'b' | 'same') => {
    const key = fresh()
    setTold({ win, key })
    setWrong('')
    const said = await rank(row, { a: two.a, b: two.b, win, blind: true }, key)
    setWrong(said)
    // By then the next question may be on screen already.
    setTold((t) => (t?.key !== key ? t : said ? undefined : { ...t, sure: true }))
  }
  // These questions are over: here is the result.
  const done = !!told && (!ask || ask.stage !== two.stage)
  const mine = done ? tiers[0]?.[0] : undefined
  const equal = tiers[0]?.slice(1) ?? []
  useEffect(() => {
    if (mine) showWay(mine)
  }, [mine])
  const kept = row.verdict === 'keep' && decided(row) && row.judged?.way === mine
  const on = way === two.a ? 'a' : way === two.b ? 'b' : undefined
  const failed = [two.a, two.b].some((w) => held[w]?.state === 'failed')
  const share = [two.a, two.b].reduce((n, w) => n + (held[w]?.share ?? 0) / 2, 0)
  const go = (next: Ask) => { setTold(undefined); setWrong(''); blind(next, done ? mine : undefined) }
  const back = told?.sure && <button className='quiet' onClick={() => void rank(row, { undo: told.key }).then((wrong) => { setWrong(wrong); if (!wrong) setTold(undefined) })}>Take this answer back</button>
  return (
    <aside className='panel blind' aria-label='Compare two versions' ref={el}>
      <div className='top'>
        <div className='asks'>
          <h2>{done ? 'Your favourite' : told ? 'Saved' : 'Which is better?'}</h2>
          <button className='quiet stop' onClick={() => sighted(done)}>{done ? 'Close' : 'Stop'}</button>
        </div>
        {done && mine ? (
          <>
            <p className='won'><strong>{wayName(mine)}</strong>{row.pick?.way === mine && <Pick />}</p>
            {!!equal.length && <p className='soft'>You found {equal.map(wayName).join(' and ')} just as good.</p>}
            {kept ? <p className='said' role='status'>Kept. You can change it at any time.</p> : <button className='go' onClick={() => void judge(row, 'keep', mine).then(setWrong)}>Keep it</button>}
            {kept && next && <button className='onward' onClick={() => { sighted(true); void visit(next.id) }}>Next to compare: {next.name}</button>}
            <button onClick={() => sighted(true)}>See your order</button>
            {ask && !kept && <button className='quiet' onClick={() => go(ask)}>{offer(ask, true)[0]}</button>}
            {!kept && back}
          </>
        ) : (
          <>
            <div className='sides' role='group' aria-label='Show'>
              {(['a', 'b'] as const).map((s) => <button key={s} aria-pressed={on === s} disabled={!ready} onClick={() => showWay(two[s])}><strong>{s.toUpperCase()}</strong></button>)}
            </div>
            {!told ? (
              <>
                {!ready && <div className='waits' role='status'><p>{failed ? 'One of them did not load.' : 'Getting both ready…'}</p>{failed ? <button onClick={again}>Try again</button> : <progress max={1} value={share} aria-label='Loaded' />}</div>}
                <div className='answers' role='group' aria-label='Your answer'>
                  <button disabled={!ready || !!coming} onClick={() => void answer('a')}>A is better</button>
                  <button disabled={!ready || !!coming} onClick={() => void answer('same')}>Same</button>
                  <button disabled={!ready || !!coming} onClick={() => void answer('b')}>B is better</button>
                </div>
                <p className='soft'>{matchMedia('(pointer: coarse)').matches ? 'Tap the picture left or right for A or B.' : 'Keys 1 and 2, or a press on the left or right half of the picture, show A and B.'}{ask && ` ${ask.left === 1 ? 'Last question.' : `${ask.stage === 'three' ? 'At most ' : ''}${ask.left} questions left.`}`} To point out a problem, press Stop first.</p>
              </>
            ) : (
              <>
                {ask && <button className='go' disabled={!told.sure} onClick={() => go(ask)}>Next two</button>}
                {back}
              </>
            )}
          </>
        )}
        {wrong && <p className='tell' role='alert'>{wrong}</p>}
      </div>
    </aside>
  )
}
/** How high the panel stands on a phone: what lies over the picture sits on it. */
export function useRise() {
  const el = useRef<HTMLElement>(null)
  useEffect(() => {
    const o = new ResizeObserver(() => el.current && document.body.style.setProperty('--rise', `${el.current.offsetHeight}px`))
    o.observe(el.current!)
    return () => o.disconnect()
  }, [])
  return el
}
