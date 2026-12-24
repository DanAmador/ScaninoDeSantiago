/**
 * Counts visits with GoatCounter: the page, and whether someone starts walking.
 * No cookies, and no script from anywhere else. https://drevolan.com/privacy.html tells visitors about it, so keep the two in step.
 */
const OPT_OUT = 'dont-count';

const isLive = location.hostname === 'camino.drevolan.com';

function isCounted(): boolean {
  try { return !localStorage.getItem(OPT_OUT); } catch { return true; } // storage can be blocked
}

function send(path: string, extra: Record<string, string>): void {
  if (!isLive || navigator.webdriver || !isCounted()) return;
  const query = new URLSearchParams({ p: path, s: `${screen.width},${screen.height},${devicePixelRatio}`, rnd: `${Math.random()}`, ...extra });
  // An ad blocker rejects this, which must not reach the page.
  fetch(`https://drevolan.goatcounter.com/count?${query}`, { mode: 'no-cors', credentials: 'omit', keepalive: true }).catch(() => {});
}

/** At most once a visit. */
const counted = new Set<string>();
export function countEvent(name: string): void {
  if (counted.has(name)) return;
  counted.add(name);
  send(name, { e: 'true' });
}

/** The address with #dont-count stops the counting in this browser, and #count starts it again. */
function followSwitch(): void {
  const off = location.hash === '#dont-count';
  if (!off && location.hash !== '#count') return;
  let text = off ? 'Your visits are no longer counted in this browser.' : 'Your visits are counted again.';
  try {
    if (off) localStorage.setItem(OPT_OUT, '1'); else localStorage.removeItem(OPT_OUT);
  } catch { text = 'This browser does not let the page save that choice.'; }
  history.replaceState(history.state, '', location.pathname + location.search);
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  note.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:99;margin:0;padding:16px 22px;width:max-content;max-width:calc(100vw - 32px);border-radius:8px;background:#111;color:#fff;text-align:center;pointer-events:none';
  document.body.append(note);
  setTimeout(() => { note.textContent = text; }, 50); // text put in later is read aloud
  setTimeout(() => note.remove(), 6000);
}

addEventListener('hashchange', followSwitch);
followSwitch();
send('/camino', { t: 'Camino de Santiago', r: document.referrer });
