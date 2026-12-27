import type { Entry } from '../api'
import type { Ctx } from './look'
import { ABOUT, NAMES, type Name, fog, reads, reset, stateOf } from './parts'
import { type Item, add } from './table'
import { NAMES as KINDS, listOf } from './water'

// The five parts as lines of table.ts: so they are named, undone, reset and listed (docs/handles.md) like every other setting.

const PATHS: Record<Name, string[]> = {
  sphere: ['scene.sphere', 'scene.clean.reach', 'scene.clean.middle'], path: ['scene.path', 'scene.move', 'scene.walk'],
  me: ['scene.me', 'scene.dan'], water: ['scene.water'], fog: ['scene.fog', 'scene.look.haze'],
}
const SIGN: Record<Name, string> = {
  sphere: 'a soft ball with its ring on the ground; drag its middle or its edge',
  path: 'a line with a dot for In, up to eight between, and Out, and a lettered diamond for each thing they look at, with a thin line from every dot to its own; drag them, press the line for a new dot, press a letter beside a dot to have it look there',
  me: 'a pin, with a wider ring the less sure it is; drag it',
  water: 'the outline of each water; drag it, its height or its edge',
  fog: 'no place in space; the picture changes at once',
}
const ponds = (c: Ctx, e: Entry) => { const l = listOf(c, e); return l.length ? l.map((w) => KINDS[w.kind] + (w.on === false ? ', off' : '')).join('; ') : 'None' }
add(...NAMES.map((name): Item => ({
  key: name, group: 'simple', name: ABOUT[name].name, hint: ABOUT[name].line, sign: SIGN[name], paths: PATHS[name],
  read: (c, e) => (name === 'water' ? ponds(c, e) : reads(name, c, e)),
  why: (c) => ({ tag: stateOf(name, undefined, c.b).state === 'unsure' ? 'standard' : 'measured', text: stateOf(name, undefined, c.b).why.replace(/\.$/, '').replace(/^./, (x) => x.toLowerCase()) }),
  back: () => reset(name),
  ...(name === 'fog' && { dials: () => [{ name: 'Fog', min: 0, max: 1, step: 0.02, get: (_: Ctx, e: Entry) => fog(e), put: (_: Ctx, v: number) => ({ scene: { fog: v } }), read: (v: number) => (v ? `${Math.round(v * 100)}%` : 'None') }] }),
})))
