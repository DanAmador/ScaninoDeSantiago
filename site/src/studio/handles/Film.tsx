import { useStudio } from '../state'
import { LENS, USUAL, each } from '../../world/film'
import { quality } from '../../quality'
import { Slide } from './Settings'
import { lookThrough } from './glass'
import { change } from './history'
import { type Ctx, ctx } from './look'
import { dotOf } from './partKinds'
import { lookAt, pointsOf, setGlass, track } from './parts'
import { end } from './ride'
import { find } from './table'

// The film camera of the path (world/film.ts): how wide each dot sees, and how soft it is around the subject. The picture shows it at once.

const glass = (c: Ctx, e = c.e) => { const t = track(c, e); return each(t, 2 + (t.via?.length ?? 0)) }
/** The lens and the blur of this dot. */
export const at = (c: Ctx, i: number, e = c.e) => glass(c, e)?.[i] ?? { lens: USUAL, blur: 0 }
/** To this dot, with its lens. */
export const through = (c: Ctx, i: number) => { end(false); lookThrough(pointsOf(c)[i], lookAt(c, i), at(c, i)) }

const words = (v: number) => (v < 36 ? 'narrow' : v < 47 ? 'usual' : v < 62 ? 'wide' : 'very wide')
export function Film({ c, name }: { c: Ctx; name: string }) {
  useStudio((q) => q.camera)
  const i = dotOf(c)
  const item = find('path')!
  const set = (part: ReturnType<typeof setGlass>, tag: string) => { change(c.id, part, 'path' + tag + i); const d = ctx(); if (d) through(d, i) }
  const { blur } = at(c, i)
  return (<>
    <Slide c={c} i={item} d={{ name: `${name}: lens`, min: LENS[0], max: LENS[1], step: 1, get: (d, e) => at(d, i, e).lens, put: (d, v) => setGlass(d, i, { lens: v }), read: (v) => `${Math.round(v)}°, ${words(v)}` }} onChange={(v) => set(setGlass(c, i, { lens: v }), 'lens')} />
    <Slide c={c} i={item} d={{ name: `${name}: soft around it`, min: 0, max: 1, step: 0.05, get: (d, e) => at(d, i, e).blur, put: (d, v) => setGlass(d, i, { blur: v }), read: (v) => (v ? `${Math.round(v * 100)}%` : 'All sharp') }} onChange={(v) => set(setGlass(c, i, { blur: v }), 'blur')} />
    {blur > 0 && quality() === 'light' && <p className='soft'>Not shown here: on phones and slow computers everything stays sharp.</p>}
    {!glass(c) && <p className='soft'>For a statue: go low and near at a dot between, and open the lens there. In and out keep the usual one.</p>}
  </>)
}
