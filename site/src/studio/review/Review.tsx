import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Reason, Row } from '../api'
import { arm } from '../clean/shapes'
import { useClean } from '../clean/live'
import { type Item, REASONS, choices, choose, comment, decidedLine, lose, named, note, openComments, sayOf, unmark, useChanged, useDesk, wayName, write } from '../desk'
import { Choice } from '../Look'
import { Arrow } from '../Place'
import * as run from '../handles/run'
import { isPart } from '../handles/parts'
import { useHandles } from '../handles/store'
import { beside, here, whole } from '../photos'
import { type Mark, comparing, now, tell, useStudio } from '../state'
import { useStore } from '../../store'
import { useVersions } from '../versions'
import { ONLINE, open, soon, useWork } from '../world'
import { WHAT, type What, type Which, after, begin, decide, go, opinions, pause, peek, reason, row as line, say, settings, undo, useOpinions, useQueue, walk } from './queue'
import { useWatch } from '../path/Watch'
import { Word, unsaid } from '../status/Word'
import './review.css'

// Saying what one thinks of a scan: the bar that is always there, pointing at a spot, and the box where the words are written.

const Pin = () => <svg viewBox='0 0 20 20' aria-hidden className='arrow'><path d='M10 18s-5.6-5.4-5.6-9.8a5.6 5.6 0 0 1 11.2 0C15.6 12.6 10 18 10 18zM10 5.6v3.2M10 11.2v.1' /></svg>

/** The splat is still on its way. One that does not come at all can be complained about. */
export function useAway(id: string) {
  const share = useStore((q) => q.loading[id])
  const failed = useStore((q) => q.failed[id])
  const ready = useStore((q) => q.ready)
  const { line, trouble } = useWork()
  return !failed && !trouble && (!ready || !!line || share === undefined || share < 1)
}
/** Where a box was closed with words in it. */
const shut = new Map<string, Mark>()
const close = () => {
  const { id, mark } = now()
  if (id && mark) shut.set(id, mark)
  tell({ mark: undefined })
}
/** A mouse leaves the focus where it is, so that one can go on typing. */
const stay = (e: { preventDefault: () => void }) => e.preventDefault()

/** What was typed belongs to the field, and a letter held down is not many decisions. */
const typing = (e: KeyboardEvent) => e.repeat || e.altKey || e.ctrlKey || e.metaKey || !!(e.target as HTMLElement).closest?.('input:not([type=range]):not([type=checkbox]), textarea, select, dialog, [contenteditable]') || !!document.querySelector('dialog[open]')
/** On a phone there are no keys to show. */
const Key = ({ k }: { k: string }) => <kbd aria-hidden>{k}</kbd>
/** The reasons in one word, for the row of buttons. In full they are in the box, see REASONS. */
const SHORT: Partial<Record<Reason, string>> = { 'wrong-size': 'Size', 'wrong-place': 'Place', 'wrong-colour': 'Colours', 'cut-off': 'Cut off', surroundings: 'Around it', 'trained-wrong': 'Training' }

/** What should happen with it, why, and "Point out a problem": in the same corner for every scan, also when the panel is hidden or scrolled. */
export function Review({ item, next, all }: { item: Item; next?: Item; all: Item[] }) {
  const { id } = item
  const row = item.row!
  const way = useStudio((q) => q.way) ?? (item.phone ? ONLINE : undefined)
  const pointing = useStudio((q) => q.pointing)
  const failed = useStore((q) => !!q.failed[id])
  const trouble = useWork((q) => !!q.trouble)
  const last = useDesk((q) => (q.last?.id === id ? q.last : undefined))
  // A decision is about what is on screen. While another version is on its way that would be the wrong one.
  const coming = useVersions((q) => q.coming)
  const wait = !way || (!!coming && coming !== way)
  const many = choices(row).length > 1
  const lost = useDesk((q) => q.lost)
  const away = useAway(id)
  // Words without a box or a form around them would look as if they were gone.
  const unfinished = useDesk((q) => !!(q.words[id]?.trim() || q.picked[id])) && !pointing
  const written = useStudio((q) => !!q.mark || (q.part === 'comments' && !q.bare))
  const queue = useQueue()
  // Going through all of them the numbers always are the reasons, or their meaning would change in the middle of the row.
  const digits = !useStudio((q) => comparing(q)) || queue.on
  const why = useDesk((q) => q.why[id])
  const changed = useChanged(id)
  const key_ = useHandles((q) => q.key)
  const [writing, talk] = useState(false)
  // While a part of the scan is being set, its sliders need the room.
  const [spread, unfold] = useState(false)
  const setting = isPart(key_)
  const fold = setting && !spread
  useEffect(() => talk(false), [id])
  /** Sent at once, or after the one before. If it fails, that is said about this scan, whichever is on screen by then. */
  const send = (what: string, work: () => Promise<string>) => {
    useDesk.setState({ last: undefined })
    lose(row)
    return work().then((wrong) => { lose(row, wrong && `${what}: ${wrong}`); return wrong })
  }
  useEffect(() => () => useDesk.setState({ last: undefined }), [id])
  // The newest message counts.
  useEffect(() => { if (last) useQueue.setState({ said: undefined }) }, [last])
  // The next one is fetched while this one is looked at.
  const then = queue.on ? after(all, id)?.id : undefined
  useEffect(() => { soon(then) }, [then])
  useEffect(() => () => soon(undefined), [])
  useEffect(() => { if (queue.opinion) void opinions() }, [queue.opinion, id])
  // "Undo" for the one before is there for a moment only; the key still does it later.
  useEffect(() => {
    if (!queue.last) return
    const t = setTimeout(() => useQueue.setState({ last: undefined }), 12000)
    return () => clearTimeout(t)
  }, [queue.last])

  // The panel ends where the bar begins.
  const el = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const say = () => el.current && document.body.style.setProperty('--review', `${el.current.offsetHeight}px`)
    const o = new ResizeObserver(say)
    say()
    o.observe(el.current!)
    return () => {
      o.disconnect()
      document.body.style.removeProperty('--review')
    }
  }, [])

  const now_: What | undefined = row.group === 'keep' ? (!row.judged?.way || row.judged.way === way ? 'keep' : undefined) : row.group === 'out' ? 'out' : row.group === 'redo' ? row.judged?.how : undefined
  const reasons = (row.group === 'look' ? why : row.judged?.reasons) ?? []
  const decided = row.group !== 'look'
  const never = row.again === false
  const point = () => {
    if (pointing) return tell({ pointing: false })
    run.stop()
    if (useClean.getState().arming) arm()
    close()
    tell({ pointing: true })
  }
  const goOn = () => {
    const mark = shut.get(id)
    if (mark?.box) tell({ mark })
    else point()
  }
  const forth = () => (queue.on ? go(all, 1) : next && void open(next.id))
  // Heard first, or the site would take some of them. The latest state is asked when a key comes.
  const keys = useRef<(e: KeyboardEvent) => void>(undefined)
  keys.current = (e) => {
    const { mark, pointing } = now()
    if (typing(e) || pointing || mark?.box) return
    const k = e.key.toUpperCase()
    const what = (Object.keys(WHAT) as What[]).find((w) => WHAT[w].key === k)
    const n = digits && /^[1-9]$/.test(k) ? REASONS[+k - 1] : undefined
    if (what) decide(all, item, what, e.timeStamp)
    else if (n) reason(item, n[0])
    else if (k === 'N') forth()
    else if (k === 'P') go(all, -1)
    else if (k === 'U') undo(all)
    else if (k === 'O') peek()
    else if (k === 'R') talk(true)
    else if (k === 'M') away ? say('Wait until the splat is there.') : point()
    else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => keys.current!(e)
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [])
  const onward = next && !queue.on && <button className='onward' onClick={() => { tell({ tab: 'look' }); void open(next.id) }} title={`Next to look at: ${next.name}`}>Next: {next.name}</button>
  const keptWay = row.group === 'keep' && many && row.judged?.way
  return (
    <section className='review' aria-label='Your review' ref={el}>
      {queue.on && <Progress all={all} id={id} />}
      {Object.entries(lost).map(([k, { name, text }]) => (
        <p key={k} className='tell' role='alert'>
          {k !== id && <strong>{name}. </strong>}{text}{' '}
          {k !== id && <button onClick={() => void open(k)}>Open it</button>} <button onClick={() => lose({ ...row, id: k })}>OK</button>
        </p>
      ))}
      {unfinished && !written && <p className='state' role='status'><span>Your problem is not saved yet</span><button onClick={goOn}>Go on</button></p>}
      {queue.said ? <p className='state' role='status'><span>{queue.said}</span></p> : last ? (
        <p className='state' role='status'>
          <span>{last.spot ? `Problem ${last.at} saved` : 'Comment saved'}</span>
          <button onClick={() => void send('Undo', () => note({ id, way: way ?? ONLINE, remove: last.n })).then((wrong) => {
            // Not taken back: it can be tried again.
            if (wrong && now().id === id) useDesk.setState({ last })
          })}>Undo</button>
          {onward}
        </p>
      ) : queue.last && queue.last.id !== id ? (
        <p className='state before' role='status'>
          <span>{WHAT[queue.last.what].done}: {queue.last.name}{queue.last.way && `, ${wayName(queue.last.way)}`}</span>
          <button aria-label={`Undo the decision about ${queue.last.name}`} onClick={() => undo(all)}>Undo<Key k='U' /></button>
        </p>
      ) : decided ? (
        <p className='state' role='status'>
          <span>{keptWay ? `Kept: ${wayName(keptWay)}` : decidedLine(row)}</span>
          <button aria-label='Undo the decision' onClick={() => undo(all, id)}>Undo</button>
          {onward}
        </p>
      ) : (queue.on ? row.stale : next) ? (
        <p className='state none'><span>{row.stale ? item.why : 'No decision yet'}</span>{onward}</p>
      ) : null}
      <div className='asides'>
        <Opinion id={id} />
        {setting && <button className='opinion wrongs' aria-expanded={spread} onClick={() => unfold(!spread)}>What is wrong{reasons.length > 0 && `: ${named(reasons).join(', ').toLowerCase()}`}</button>}
      </div>
      {!fold && <div className='why-not' role='group' aria-label='What is wrong with it, if anything'>
        {REASONS.map(([r, name], i) => <button key={r} title={name} aria-label={name} aria-pressed={reasons.includes(r)} onClick={() => reason(item, r)}>{digits && <Key k={`${i + 1}`} />}{SHORT[r] ?? name}</button>)}
      </div>}
      <div className='verdict' role='group' aria-label='What should happen with it?'>
        {(Object.keys(WHAT) as What[]).map((v) => {
          const { name, key, tip } = WHAT[v]
          const off = v === 'train' && never
          return (
            <button key={v} className={v === 'clean' || v === 'train' ? `redo ${v}` : v} disabled={wait || away || failed || trouble} aria-disabled={off || undefined} aria-pressed={now_ === v} title={v === 'keep' && changed ? 'Keep it, and save the settings you changed' : off ? 'Luma made this one, and its recording is not on this computer' : v === 'keep' && many && way ? `${tip}: ${wayName(way)}` : tip} onClick={(e) => decide(all, item, v, e.timeStamp)}>
              {v === 'keep' && changed ? 'Keep and save' : now_ === v && v === 'keep' ? 'Kept' : name}{off ? <small>No recording</small> : <Key k={key} />}
            </button>
          )
        })}
      </div>
      {writing && <Word item={item} about={isPart(key_) ? key_ : undefined} onDone={() => talk(false)} />}
      <div className='two'>
      <button className='go point' aria-pressed={pointing} disabled={away} onClick={point}>{!away && <Pin />}<span>{away ? 'Wait until the scan is there' : 'Point out a problem'}</span>{!away && <Key k='M' />}</button>
      <button className='write' aria-expanded={writing} title='Words about the whole scan or one part of it' onClick={() => talk(!writing)}>{unsaid(id) ? 'Go on writing' : 'Comment'}<Key k='R' /></button>
      </div>
      {!way && <p className='soft'>This is the one online. Choose another version to decide about it.</p>}
    </section>
  )
}

/** How far one has come, and how one goes on. */
function Progress({ all, id }: { all: Item[]; id: string }) {
  const { which, auto, opinion } = useQueue()
  const [open_, fold] = useState(false)
  const own = line(all)
  const at = own.findIndex((q) => q.id === id)
  const done = own.filter((q) => q.group !== 'look').length
  const share = which === 'look' ? done / own.length : (at + 1) / own.length
  return (
    <div className='queue'>
      <button className='step' onClick={() => go(all, -1)} aria-label='The one before' title='The one before'><Arrow /><Key k='P' /></button>
      <p role='status'>{which === 'look' ? <><b>{done} of {own.length}</b> done, {own.length - done} left</> : <><b>{at + 1} of {own.length}</b> {which === 'redo' ? 'to redo' : 'splats'}</>}</p>
      <button className='step' onClick={() => go(all, 1)} aria-label='The next one' title='The next one'><Key k='N' /><Arrow right /></button>
      <button className='step' aria-expanded={open_} onClick={() => fold(!open_)} aria-label='More about the review' title='More'>⋯</button>
      <i style={{ width: `${share * 100}%` }} aria-hidden />
      {open_ && (
        <div className='choices'>
          <label><input type='checkbox' checked={auto} onChange={(e) => settings({ auto: e.target.checked })} />Go to the next one after a decision</label>
          <label><input type='checkbox' checked={opinion} onChange={(e) => settings({ opinion: e.target.checked })} />Always show Claude&rsquo;s first look</label>
          <div className='pair'>
            <button onClick={() => { fold(false); settings({ list: true }) }}>Your decisions</button>
            <button onClick={pause}>Stop here</button>
          </div>
          <p className='soft'>Every decision is stored at once. You can go on at any time, also on another device.</p>
        </div>
      )}
    </div>
  )
}
/** A second opinion, only for whoever asks. */
function Opinion({ id }: { id: string }) {
  const always = useQueue((q) => q.opinion)
  const { all, shown } = useOpinions()
  if (!always && shown !== id) return <button className='opinion' onClick={peek}>Claude&rsquo;s first look<Key k='O' /></button>
  const o = all?.[id]
  return <p className='opinion' role='status'>Claude&rsquo;s first look: {!all ? 'not here yet' : o ? [o.grade, o.reason].filter(Boolean).join(', ') : 'nothing about this one'}{!always && <button onClick={peek}>Hide</button>}</p>
}

/** Where the review begins: which ones, and how many are left. */
export function Begin({ all, small }: { all: Item[]; small?: boolean }) {
  const l = walk(all)
  const n = { look: l.filter((q) => q.group === 'look').length, redo: l.filter((q) => q.group === 'redo').length, all: l.length }
  const [which, choose] = useState<Which>('look')
  if (!l.length) return null
  if (small) return <button className='go' onClick={() => begin(l, n.look ? 'look' : 'all')}>Review all{n.look > 0 && <small>{n.look} left</small>}</button>
  return (
    <section className='begin' aria-label='Review all'>
      <p><strong>{n.all - n.look} of {n.all} done, {n.look} left</strong> One after the other, in the order of the walk. Every decision is kept, so you can stop and go on whenever you like.</p>
      <Choice name='Which ones' value={which} options={[['look', `Waiting ${n.look}`], ['redo', `Needs changes ${n.redo}`], ['all', `All ${n.all}`]]} onChange={(v) => choose(v as Which)} />
      <button className='go' disabled={!n[which]} onClick={() => begin(l, which)}>Review all</button>
      <button onClick={() => settings({ list: true })}>Your decisions</button>
    </section>
  )
}

const PARTS: [string, (r: Row) => boolean][] = [
  ['Keep', (r) => r.group === 'keep'], ['Clean up', (r) => r.group === 'redo' && r.judged?.how === 'clean'], ['Train again', (r) => r.group === 'redo' && r.judged?.how === 'train'],
  ['To redo, not said how', (r) => r.group === 'redo' && !r.judged?.how], ['Leave out', (r) => r.group === 'out'], ['No decision yet', (r) => r.group === 'look'],
]
/** One line about a splat: which version was kept, what is wrong, and what was written. */
const lineOf = (r: Row) => [r.group === 'keep' && r.ways.length > 1 && r.judged?.way && wayName(r.judged.way), r.group !== 'look' && named(r.judged?.reasons).join(', ').toLowerCase(), r.stale && 'made again since you decided', ...openComments(r).map((c) => `“${sayOf(c)}”`)].filter(Boolean).join('; ')
/** All that was decided, to read through and to pass on. */
export function Decisions({ all }: { all: Item[] }) {
  const el = useRef<HTMLDialogElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [said, say] = useState('')
  const waiting = useDesk((q) => q.waiting.length)
  useEffect(() => el.current?.showModal(), [])
  const parts = PARTS.map(([name, is]) => [name, all.filter((q) => is(q.row!))] as const).filter(([, l]) => l.length)
  const left = all.filter((q) => q.group === 'look').length
  const text = [`My decisions about the splats, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}: ${all.length - left} of ${all.length} done`,
    ...parts.map(([name, l]) => [`${name} (${l.length})`, ...l.map((q) => `- ${q.name} (${q.id})${lineOf(q.row!) && `: ${lineOf(q.row!)}`}`)].join('\n'))].join('\n\n')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Over plain http a browser has no clipboard, only the old way.
      area.current!.select()
      if (!document.execCommand('copy')) return say('Could not be copied. Select the text below and copy it by hand.')
    }
    say('Copied')
  }
  return (
    <dialog className='decisions' ref={el} aria-label='Your decisions' onClose={() => settings({ list: false })} onClick={(e) => e.target === el.current && el.current?.close()}>
      <header><h2>{left ? 'Your decisions so far' : 'All splats are decided'}</h2><button className='x' aria-label='Close' onClick={() => el.current?.close()}>✕</button></header>
      <p>{all.length - left} of {all.length} done{left > 0 && `, ${left} left`}.{waiting > 0 && ` ${waiting} still wait${waiting > 1 ? '' : 's'} on this device until the server answers.`}</p>
      <div className='pair'><button className='go' onClick={() => void copy()}>Copy the list</button><span className='said' role='status'>{said}</span></div>
      <div className='scrolls'>
        {parts.map(([name, l]) => (
          <details key={name} open={name !== 'No decision yet'}>
            <summary>{name}<b>{l.length}</b></summary>
            <ul>{l.map((q) => <li key={q.id}><button onClick={() => { el.current?.close(); void open(q.id) }}>{q.name}</button>{lineOf(q.row!) && <small>{lineOf(q.row!)}</small>}</li>)}</ul>
          </details>
        ))}
        <details><summary>As text</summary><textarea ref={area} readOnly value={text} rows={10} aria-label='The list as text' /></details>
      </div>
    </dialog>
  )
}

/** On touch screens a click follows the press, and would land on whatever the box has under the finger by then. */
function useTaps() {
  useEffect(() => {
    const tap = (e: TouchEvent) => (e.target as HTMLElement).closest('canvas, .glass') && e.cancelable && e.preventDefault()
    addEventListener('touchend', tap, { capture: true, passive: false })
    return () => void setTimeout(() => removeEventListener('touchend', tap, true), 500)
  }, [])
}

/** Says what to do while a spot is being pointed out. Everything else over the picture steps aside, see review.css. */
export function Pointing() {
  useEffect(() => {
    // Before anything else hears it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      tell({ pointing: false })
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [])
  useTaps()
  return (
    <div className='pointing' role='status'>
      <p>Press the spot where something is wrong</p>
      <button onClick={whole}>The whole scan</button>
      <button onClick={() => tell({ pointing: false })}>Cancel</button>
    </div>
  )
}

const small = () => matchMedia('(max-width: 800px)').matches
/** A phone held sideways. */
const low = () => matchMedia('(max-height: 500px)').matches
/** Beside the spot that was pointed out. On phones it lies at the lower edge, or at the upper one if it would cover the spot. Held
 *  sideways it takes the place of the panel, or the left side if the spot is there. */
export function Box({ item }: { item: Item }) {
  const el = useRef<HTMLElement>(null)
  const way = useStudio((q) => q.way) ?? ONLINE
  const mark = useStudio((q) => q.mark)!
  useLayoutEffect(() => {
    const box = el.current!
    const pane = document.querySelector('.picture')!
    const to = (x: number, y: number) => (box.style.transform = `translate(${Math.round(x + pane.getBoundingClientRect().left)}px, ${Math.round(y)}px)`)
    let was = ''
    const put = (x: number, y: number) => {
      const [W, H, w, h] = [pane.clientWidth, pane.clientHeight, box.offsetWidth, box.offsetHeight]
      if (was === (was = [x, y, W, H, h].join())) return
      if (low()) {
        box.style.transform = ''
        box.dataset.at = x + pane.getBoundingClientRect().left > innerWidth - w - 16 ? 'left' : 'right'
        return
      }
      if (small()) {
        box.style.transform = ''
        box.dataset.at = y > innerHeight - h - 24 ? 'top' : 'low'
        return
      }
      const right = x + 30 + w < W - 12
      to(right || x - 30 - w < 12 ? Math.min(x + 30, W - w - 12) : x - 30 - w, Math.max(12, Math.min(y - 70, H - h - 12)))
    }
    if (low()) box.dataset.at = 'right'
    else if (small()) box.dataset.at = 'low'
    else to((pane.clientWidth - box.offsetWidth) / 2, (pane.clientHeight - box.offsetHeight) / 2)
    beside.put = put
    return () => void (beside.put = undefined)
  }, [])
  useTaps()
  return (
    <section className='fault' aria-label='What is wrong here?' ref={el} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <header>
        <h3>{mark.spot || mark.photo ? 'What is wrong here?' : 'What is wrong with it?'}</h3>
        <button className='x' aria-label='Close. What you wrote is kept' title='Close. What you wrote is kept' onClick={close}>✕</button>
      </header>
      {mark.way !== undefined && mark.way !== way && <p className='soft'>About &ldquo;{wayName(mark.way)}&rdquo;</p>}
      <Say item={item} beside />
    </section>
  )
}

/** The reasons to choose from and the words. The same unfinished comment, whether in the box or under "Comments". */
export function Say({ item, beside: box, asked, onSaved }: { item: Item; beside?: boolean; asked?: boolean; onSaved?: () => void }) {
  const { id } = item
  const mark = useStudio((q) => q.mark)
  const way = useStudio((q) => q.way)
  const shot = useStudio((q) => q.shot)
  const text = useDesk((q) => q.words[id] ?? '')
  const picked = useDesk((q) => q.picked[id])
  const sending = useDesk((q) => !!q.sending[id])
  const [said, say] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  // Not on touch screens: the keyboard would cover the splat.
  useEffect(() => { if (asked || (mark && matchMedia('(pointer: fine)').matches)) area.current?.focus({ preventScroll: true }) }, [mark, asked])
  const l = picked ?? []
  const add = async () => {
    const words = text.trim()
    if (!words && !l.length) return area.current?.focus()
    if (sending) return
    say('Saving…')
    const got = await comment({ id, way: mark?.way ?? way ?? ONLINE, text: words, ...(l.length && { reasons: l }), ...here() })
    if (!got) return
    const { wrong, kept } = got
    say(wrong || (kept ? 'Kept on this device until the server answers' : 'Saved'))
    if (wrong) return void (now().id !== id && lose(item.row!, `Your problem: ${wrong}`))
    // Whatever was chosen or typed meanwhile belongs to the next one, and keeps the box open.
    if ((useDesk.getState().words[id] ?? '') === text) write(id, '')
    if (useDesk.getState().picked[id] === picked) choose(id, [])
    const { words: left, picked: more } = useDesk.getState()
    if (left[id] || more[id]) return
    if (mark) unmark(id, mark)
    shut.delete(id)
    onSaved?.()
  }
  return (
    <form className='say-it' onSubmit={(e) => { e.preventDefault(); void add() }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void add() } }}>
      <div className='fields scrolls'>
        <div className='reasons' role='group' aria-label='What is wrong'>
          {REASONS.map(([r, name]) => <button key={r} type='button' onMouseDown={stay} aria-pressed={l.includes(r)} onClick={() => choose(id, l.includes(r) ? l.filter((x) => x !== r) : [...l, r])}>{name}</button>)}
        </div>
        <textarea ref={area} value={text} onChange={(e) => write(id, e.target.value)} maxLength={2000} rows={box ? 2 : 3} aria-label={box ? 'In your own words' : 'Your comment'} placeholder={box ? 'More, in your own words' : mark ? 'What is wrong here?' : `Press the spot you mean in the ${shot >= 0 ? 'photo' : 'picture'}, then write what is wrong`} />
      </div>
      {/* Always in sight, however little room there is. */}
      <div className='end'>
        {!box && mark && <p className='marked' title={mark.photo ? 'Spot marked on the photo' : 'Spot marked on the splat'}><i aria-hidden>+</i>Spot marked<button type='button' onClick={() => tell({ mark: undefined })}>Remove</button></p>}
        <button className='go' disabled={(!text.trim() && !l.length) || sending}>{box ? 'Save' : 'Save comment'}</button>
      </div>
      <p className='said' role='status'>{said}</p>
    </form>
  )
}

/** While two versions are judged without names, or the site is looked at as visitors see it, nothing of the review is there. */
export const useQuiet = () => {
  const preview = useHandles((q) => q.preview)
  const watching = useWatch((q) => q.on)
  return useStudio((q) => !!q.blind) || preview || watching
}
