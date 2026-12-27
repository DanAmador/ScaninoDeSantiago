import * as THREE from 'three'
import type { PlaceNode, World } from '../journey'
import { outside } from '../world/ball'
import type { Stage } from '../world/Scene'
import { turned } from '../world/shift'
import { surface } from './geo'
import { now } from './state'

/** The running site, as the studio's 3D parts need it. Filled in by world.ts before each frame. */
export const site: { world?: World; stage?: Stage; gl?: THREE.WebGLRenderer; cam?: THREE.PerspectiveCamera } = {}

/** Metres east, up and south of the open place: where view.focus and camera paths live. */
export const ground = new THREE.Group()
/** The splat's own axes: photos, frames and marked spots. */
export const axes = new THREE.Group()
ground.add(axes)

/** The place that is open. */
export const here = (): PlaceNode | undefined => {
  const { screen, id } = now()
  return screen === 'place' && id ? site.world?.byId.get(id) : undefined
}
export const live = () => site.stage?.splats.live.get(now().id ?? '')

/** How the scan lies, with what was changed by hand. */
export const stood = (p?: PlaceNode) => turned(p?.transform, p?.scene?.shift) ?? {}

/** Puts both frames exactly where the scan stands. From the same numbers, so they are right before it has loaded. */
export function lay(p: PlaceNode, exag: number) {
  const { splats, origin } = site.stage!
  const foot = splats.foot(p)
  ground.position.set(p.x - origin.x, splats.base(p) * exag, p.z - origin.z)
  axes.position.copy(foot.offset)
  axes.quaternion.copy(foot.rotation)
  axes.scale.setScalar(foot.scale)
  ground.updateMatrixWorld(true)
}

/** How far it is to the splat along a ray, in metres. loose: a single point counts too. */
export function reach(ray: THREE.Raycaster, from: number, loose = false) {
  const l = live()
  const mesh = l?.mesh
  if (!mesh?.parent) return
  mesh.updateWorldMatrix(true, false)
  const hits: THREE.Intersection[] = []
  mesh.raycast(ray, hits)
  // What the sphere cuts away is not there for a press either.
  const ball = site.stage!.splats.ball(l!)
  const at = new THREE.Vector3()
  const seen = ball?.w ? hits.filter((h) => { mesh.worldToLocal(at.copy(h.point)); return !outside(ball, at.x, at.y, at.z) }) : hits
  return surface(seen.map((h) => h.distance), from, loose)
}
/** Position on the picture from -1 to 1, for a raycaster. */
export function ndc(e: { clientX: number; clientY: number }) {
  const b = site.gl!.domElement.getBoundingClientRect()
  return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2)
}
