/** A square of wind on water that repeats: r, g its slope, b its height, a the mean square of the slope, each about 1.
 *  Averaged for the distance (mip levels), a keeps what r and g lose: far water turns rough instead of flat. */
export function wind(N: number, half: (v: number) => number) {
  let seed = 7
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const [sx, sz, h] = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)]
  const [c, s] = [new Float32Array(N), new Float32Array(N)]
  for (let n = 0; n < 110; n++) {
    // Whole waves only, or it would not repeat. Most run with the wind, some across.
    const k = 3 * 13 ** (n / 110)
    const a = (r() + r() + r() - 1.5) * 1.5
    const [kx, kz] = [Math.round(k * Math.cos(a)), Math.round(k * Math.sin(a))]
    const l = Math.hypot(kx, kz)
    if (l < 2) continue
    const [p, q] = [r() * 6.2832, (2 * Math.PI) / N]
    const amp = l ** -0.12
    for (let i = 0; i < N; i++) [c[i], s[i]] = [Math.cos(kx * i * q + p), Math.sin(kx * i * q + p)]
    for (let j = 0; j < N; j++) {
      const [cz, zz] = [Math.cos(kz * j * q), Math.sin(kz * j * q)]
      for (let i = 0, o = j * N; i < N; i++, o++) {
        const [co, si] = [c[i] * cz - s[i] * zz, s[i] * cz + c[i] * zz]
        // Crests are sharper than troughs.
        const d = amp * (si + 0.35 * 2 * si * co)
        sx[o] -= (d * kx) / l
        sz[o] -= (d * kz) / l
        h[o] += (amp * co * 6) / l
      }
    }
  }
  const unit = (v: Float32Array, m: number) => { for (let i = 0; i < v.length; i++) v[i] /= m }
  const rms = (v: Float32Array) => Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length)
  const m = Math.sqrt((rms(sx) ** 2 + rms(sz) ** 2) / 2)
  unit(sx, m)
  unit(sz, m)
  unit(h, rms(h))
  let from = new Float32Array(N * N * 4)
  for (let i = 0; i < N * N; i++) from.set([sx[i], sz[i], h[i], (sx[i] ** 2 + sz[i] ** 2) / 2], i * 4)
  const levels: { data: Uint16Array<ArrayBuffer>; width: number; height: number }[] = []
  for (let n = N; ; n /= 2) {
    levels.push({ data: Uint16Array.from(from, half), width: n, height: n })
    if (n === 1) break
    const to = new Float32Array((n * n) / 4 * 4)
    for (let j = 0, o = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) for (let k = 0; k < 4; k++) to[o++] = (from[(j * n + i) * 4 + k] + from[(j * n + i + 1) * 4 + k] + from[((j + 1) * n + i) * 4 + k] + from[((j + 1) * n + i + 1) * 4 + k]) / 4
    from = to
  }
  return levels
}
