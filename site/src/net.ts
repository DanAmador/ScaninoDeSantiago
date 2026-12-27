export class HttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`${status} ${url}`)
  }
}
/** An answer that asking again will not change, unlike a lost connection or a busy server. */
export const final = (e: unknown) => e instanceof HttpError && e.status < 500 && ![408, 425, 429].includes(e.status)

/** Phones lose their connection for a moment all the time, so every request is tried three times. */
export async function patient<T>(ask: (turn: number) => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let turn = 0; ; turn++) {
    try {
      return await ask(turn)
    } catch (e) {
      if (signal?.aborted || final(e) || turn >= 2) throw e
      await new Promise((r) => setTimeout(r, 700 * 3 ** turn))
      signal?.throwIfAborted()
    }
  }
}

/** Milliseconds without a single new byte after which a request counts as lost. The second and third try get more time. */
const QUIET = 10000

interface Answer { status: number; type: string; body: Uint8Array<ArrayBuffer> }
const kept = new Map<string, Promise<Answer>>()
/** Asks for a file before its turn. Whoever asks for it later gets this answer, once; if it went wrong they ask again as usual. */
export function early(url: string) {
  const answer = ask(url)
  answer.catch(() => {})
  kept.set(url, answer)
}

/** One request. Not with fetch: that gives no sign of a connection that stays open but sends nothing more,
 *  and reading its body bit by bit would use the streams that can lock up Safari. */
export const ask = (url: string, { signal, range, turn = 0 }: { signal?: AbortSignal; range?: [number, number]; turn?: number } = {}) =>
  new Promise<Answer>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const had = kept.get(url)
    if (had) return kept.delete(url), had.then(resolve, reject)
    const x = new XMLHttpRequest()
    x.open('GET', url)
    x.responseType = 'arraybuffer'
    if (range) x.setRequestHeader('Range', `bytes=${range[0]}-${range[1]}`)
    let timer = 0
    const end = (e?: unknown) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      if (!e) return resolve({ status: x.status, type: x.getResponseHeader('content-type') ?? '', body: new Uint8Array(x.response as ArrayBuffer) })
      reject(e)
      x.abort()
    }
    const stop = () => end(signal!.reason)
    const heard = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => end(new Error('no answer from ' + url)), QUIET * (turn + 1))
    }
    x.onprogress = x.onreadystatechange = heard
    x.onload = () => end(x.status >= 200 && x.status < 300 ? undefined : new HttpError(x.status, url))
    x.onerror = () => end(new Error('no connection to ' + url))
    signal?.addEventListener('abort', stop)
    x.send()
    heard()
  })

/** A whole file, asked for as often as is sensible. */
export const file = (url: string, signal?: AbortSignal) => patient(async (turn) => (await ask(url, { signal, turn })).body, signal)

/** Until there is a connection again, or a while has passed. */
export const later = (ms: number) =>
  new Promise<void>((r) => {
    const go = () => {
      clearTimeout(timer)
      removeEventListener('online', go)
      r()
    }
    const timer = setTimeout(go, ms)
    addEventListener('online', go)
  })
