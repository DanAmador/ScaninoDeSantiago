import type { Pose } from './way'

/** Metres that the camera, and its view of the walker, stay above a roof. */
const ROOM = 2.5
const MOST = 0.85

/** How much steeper the camera has to look down so that it passes over the roofs instead of through them, and none
 *  fills the picture. Houses near the walker may hide him for a moment: that is how a town looks. `roof`: height of a house at a point, or less than nothing where there is none. */
export function over(pose: Pose, ground: (x: number, z: number) => number, roof: (x: number, z: number) => number) {
  if (pose.dist > 900) return 0
  const y = ground(pose.x, pose.z) + pose.lift
  const [sin, cos] = [Math.sin(pose.az), Math.cos(pose.az)]
  let pitch = pose.pitch
  const step = Math.max(2.5, pose.dist / 40)
  for (let r = Math.max(5, pose.dist * 0.42); r < pose.dist * Math.cos(pitch) + step && pitch < MOST; r += step) {
    const top = roof(pose.x + sin * r, pose.z + cos * r) + ROOM - y
    if (top > 0) pitch = Math.max(pitch, Math.min(MOST, Math.atan2(top, Math.max(1, r - 3))))
  }
  return pitch - pose.pitch
}
