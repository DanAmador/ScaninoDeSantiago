import type { Encoding } from '../../world/sight'
import { type Cloud, type V3, digest } from './cloud'

/** Sorts a million points in about a second: away from the page, which would stand still. */
self.onmessage = ({ data }: MessageEvent<{ job: number; packed: Uint32Array; n: number; enc: Encoding; up: V3; core?: { at: V3; radius: number } }>) => {
  const c: Cloud = digest(data.packed, data.n, data.enc, data.up, data.core)
  ;(self as unknown as Worker).postMessage({ job: data.job, cloud: c }, [c.packed, c.balls, c.heaps, c.box.count, c.floor.h].map((l) => l.buffer))
}
