import type { Comment } from '../../site/src/studio/api'
import { now, tell } from '../../site/src/studio/state'
export const enter = (shot: number) => tell({ shot, camera: 'photo', fade: 1 })
export const leave = () => tell({ shot: -1, camera: 'free' })
export const hop = (d: number) => tell((q) => ({ shot: (q.shot + d + q.shots.length) % q.shots.length }))
export const nearest = () => 4
export const everyCamera = () => tell({ frames: true, camera: 'free' })
export const openComment = async (c: Comment) => { if (c.photo) enter(now().shots.findIndex((s) => s.name === c.photo!.name)) }
export const here = (): Pick<Comment, 'view' | 'spot' | 'photo'> => ({ view: { from: [0, 20, 60], to: [0, 0, 0] }, ...now().mark })
export const pins = (root: HTMLElement | null) => { if (root) setInterval(() => [...root.children].forEach((b, i) => { (b as HTMLElement).hidden = false; (b as HTMLElement).style.transform = `translate(${200 + i * 90}px, 300px)` }), 200) }
export const drop = () => tell({ shot: -1 })
export const press = (_: PointerEvent) => {}
