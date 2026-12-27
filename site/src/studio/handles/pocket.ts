import { useEffect } from 'react'

/** The site's own rules for phones, which a browser as wide as this one would not use. */
function phoneRules(): string {
  const out: string[] = []
  for (const s of document.styleSheets) for (const r of s.cssRules) if (r instanceof CSSMediaRule && /max-width: 700px/.test(r.conditionText)) for (const q of r.cssRules) out.push(q.cssText)
  return out.join('\n')
}
/** The words of the site as they stand on a phone, in the phone shape on a computer. */
export function usePocket(on: boolean) {
  useEffect(() => {
    if (!on) return
    const s = document.createElement('style')
    s.textContent = phoneRules()
    document.head.append(s)
    document.body.dataset.pocket = 'true'
    return () => { s.remove(); delete document.body.dataset.pocket }
  }, [on])
}
