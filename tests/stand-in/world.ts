// Stands in for src/studio/world.ts while the screens are built: no splats, only what the panels need.
import { create } from '../../site/node_modules/zustand'
import type { World, PlaceNode } from '../../site/src/journey'
import { set } from '../../site/src/store'
import { api } from '../../site/src/world/Scene'
import type { Change, Entry } from '../../site/src/studio/api'
import { refresh } from '../../site/src/studio/desk'
import { now, tell } from '../../site/src/studio/state'
export const ONLINE = 'on-the-site'
export const useWork = create<{ line: string; trouble: string; moved: string[] }>(() => ({ line: '', trouble: '', moved: [] }))
let w: World
export async function prepare(world: World) {
  w = world
  for (const p of world.places) if (p.studio?.state) p.splat = undefined
  await refresh()
  Object.assign(window, { stand: { tell, now, set, useWork, world } })
  const id = new URLSearchParams(location.search).get('id')
  if (id) setTimeout(() => open(id), 0)
}
const merge = (a: any, b: any): any => {
  if (b === null) return undefined
  if (typeof b !== 'object' || Array.isArray(b)) return b
  const out = { ...a }
  for (const k in b) { const v = merge(out[k], b[k]); if (v === undefined) delete out[k]; else out[k] = v }
  return Object.keys(out).length ? out : undefined
}
export function open(id: string, way?: string) {
  const row = now().rows.find((r) => r.id === id)
  tell({ screen: 'place', id, way: way ?? row?.way, camera: 'visitor', raw: false, shot: -1, mark: undefined, shots: [] })
  set({ loading: { [id]: 1 }, failed: {} })
  if (row) void fetch(`../cameras?id=${id}`).then((r) => r.json()).then((d) => tell({ shots: d.shots, lenses: d.lenses }))
}
export const show = (way?: string) => { tell({ way }); set({ failed: {} }) }
export const setRaw = (raw: boolean) => tell({ raw })
export const base = (id: string): Entry => w.byId.get(id)!.studio?.base ?? {}
export const entry = (id: string): Entry => merge(base(id), now().drafts[id] ?? now().saved[id] ?? {}) ?? {}
export const editable = (id: string) => !(now().rows.some((r) => r.id === id) && now().way === undefined)
export const draft = (id: string, c: Omit<Change, 'id'>) => tell((q) => ({ drafts: { ...q.drafts, [id]: merge(q.drafts[id] ?? q.saved[id] ?? {}, c) ?? {} } }))
export const undo = (id: string) => tell((q) => { const { [id]: _, ...drafts } = q.drafts; return { drafts } })
export async function save(id: string) {
  await new Promise((r) => setTimeout(r, 300))
  if ((window as any).refuse) return 'Not saved. Is the laptop still on?'
  tell((q) => ({ saved: { ...q.saved, [id]: q.drafts[id] } })); undo(id); return ''
}
let stop = 0
export function dots(root: HTMLElement | null) {
  cancelAnimationFrame(stop)
  if (!root) return
  const run = () => {
    for (const b of root.children as Iterable<HTMLElement>) {
      const q = api.screen(w.byId.get(b.dataset.id!) as PlaceNode)
      b.hidden = !q
      if (q) b.style.transform = `translate(${q.x}px, ${q.y}px)`
    }
    stop = requestAnimationFrame(run)
  }
  run()
}
export const showWay = (w: string) => show(w === ONLINE ? undefined : w)
export const early = (_: string) => false
export const blind = (a: string, b: string) => { tell({ blind: { a, b } }); showWay(a) }
export const sighted = () => tell({ blind: undefined })
export const pair = () => false
export const arrive = (_: PlaceNode) => {}
export const chosen = (id: string): Entry => now().drafts[id] ?? now().saved[id] ?? {}
export const restore = (id: string, was: Entry) => tell((q) => ({ drafts: { ...q.drafts, [id]: was } }))
export const peek = (_: string, __?: Entry) => {}
export const after = new Set<(dt: number, cam: any) => void>()
