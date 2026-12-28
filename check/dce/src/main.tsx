declare const __STUDIO__: boolean
const studio = __STUDIO__ ? import('./studio') : undefined
const load = async () => ({ places: 1 })
load().then(async (w) => { if (studio) await (await studio).prepare(w); document.title = 'x' + w.places })
export const f = () => { if (__STUDIO__) (globalThis as any).hook?.(1) }
f()
