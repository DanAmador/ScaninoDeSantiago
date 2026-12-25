import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Verdict } from '../api'
import { arm } from '../clean/shapes'
import { useClean } from '../clean/live'
import { type Item, REASONS, choices, choose, comment, judge, lose, note, takeBack, unmark, useDesk, wayName, write } from '../desk'
import * as run from '../handles/run'
import { useHandles } from '../handles/store'
import { beside, here, whole } from '../photos'
import { type Mark, now, tell, useStudio } from '../state'
import { useStore } from '../../store'
import { useVersions } from '../versions'
import { ONLINE, open, useWork } from '../world'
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

/** Keep, Redo, Leave out and "Point out a problem": in the same corner for every scan, also when the panel is hidden or scrolled. */
export function Review({ item, next }: { item: Item; next?: Item }) {
  const { id } = item
  const row = item.row!
  const way = useStudio((q) => q.way) ?? (item.phone ? ONLINE : undefined)
  const pointing = useStudio((q) => q.pointing)
  const last = useDesk((q) => (q.last?.id === id ? q.last : undefined))
  // A decision is about what is on screen. While another version is on its way that would be the wrong one.
  const coming = useVersions((q) => q.coming)
  const wait = !way || (!!coming && coming !== way)
  const many = choices(row).length > 1
  const deciding = useDesk((q) => !!q.deciding[id])
  const lost = useDesk((q) => q.lost)
  const away = useAway(id)
  // Words without a box or a form around them would look as if they were gone.
  const unfinished = useDesk((q) => !!(q.words[id]?.trim() || q.picked[id])) && !pointing
  const written = useStudio((q) => !!q.mark || (q.part === 'comments' && !q.bare))
  /** Sent at once, or after the one before. If it fails, that is said about this scan, whichever is on screen by then. */
  const send = (what: string, work: () => Promise<string>) => {
    useDesk.setState({ last: undefined })
    lose(row)
    return work().then((wrong) => { lose(row, wrong && `${what}: ${wrong}`); return wrong })
  }
  useEffect(() => () => useDesk.setState({ last: undefined }), [id])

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

  const about = (v: Verdict) => row.group === v && (v !== 'keep' || !row.judged?.way || row.judged.way === way)
  const name = { keep: about('keep') ? 'Kept' : 'Keep', redo: 'Redo', out: 'Leave out' }
  const tip = { keep: 'Good enough to show', redo: item.phone ? 'To be cleaned or made again' : 'Waits for a better version', out: 'Not shown on the walk' }
  const decided = row.group !== 'look'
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
  const onward = next && <button className='onward' onClick={() => { tell({ tab: 'look' }); void open(next.id) }} title={`Next to look at: ${next.name}`}>Next: {next.name}</button>
  const keptWay = row.group === 'keep' && many && row.judged?.way
  return (
    <section className='review' aria-label='Your review' ref={el}>
      {Object.entries(lost).map(([k, { name, text }]) => (
        <p key={k} className='tell' role='alert'>
          {k !== id && <strong>{name}. </strong>}{text}{' '}
          {k !== id && <button onClick={() => void open(k)}>Open it</button>} <button onClick={() => lose({ ...row, id: k })}>OK</button>
        </p>
      ))}
      {unfinished && !written && <p className='state' role='status'><span>Your problem is not saved yet</span><button onClick={goOn}>Go on</button></p>}
      {last ? (
        <p className='state' role='status'>
          <span>Problem {last.at} saved</span>
          <button onClick={() => void send('Undo', () => note({ id, way: way ?? ONLINE, remove: last.n })).then((wrong) => {
            // Not taken back: it can be tried again.
            if (wrong && now().id === id) useDesk.setState({ last })
          })}>Undo</button>
          {onward}
        </p>
      ) : decided ? (
        <p className='state' role='status'>
          <span>{{ keep: keptWay ? `Kept: ${wayName(keptWay)}` : 'Kept', redo: item.phone ? 'To be cleaned or made again' : 'To redo', out: 'Left out' }[row.group as 'keep']}</span>
          <button aria-label='Undo the decision' disabled={deciding} onClick={() => void send('Undo', () => takeBack(row))}>Undo</button>
          {onward}
        </p>
      ) : next ? (
        <p className='state none'><span>No decision yet</span>{onward}</p>
      ) : null}
      <div className='verdict' role='group' aria-label='What should happen with it?'>
        {(['keep', 'redo', 'out'] as const).map((v) => (
          // Decided already, and about this version: pressing again changes nothing.
          <button key={v} className={v} disabled={wait} aria-pressed={about(v)} title={v === 'keep' && many && way ? `${tip[v]}: ${wayName(way)}` : tip[v]} onClick={() => way && !(row.group === v && row.judged?.way === way) && void send({ keep: 'Keep', redo: 'Redo', out: 'Leave out' }[v], () => judge(row, v, way))}>{name[v]}{v === 'keep' && many && way && <small>{wayName(way)}</small>}</button>
        ))}
      </div>
      <button className='go point' aria-pressed={pointing} disabled={away} onClick={point}>{!away && <Pin />}<span>{away ? 'Wait until the scan is there' : 'Point out a problem'}</span></button>
      {!way && <p className='soft'>This is the one online. Choose another version to decide about it.</p>}
    </section>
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
    const wrong = await comment({ id, way: mark?.way ?? way ?? ONLINE, text: words, ...(l.length && { reasons: l }), ...here() })
    if (wrong === undefined) return
    say(wrong || 'Saved')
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
  return useStudio((q) => !!q.blind) || preview
}
