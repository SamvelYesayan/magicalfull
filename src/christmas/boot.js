// Christmas Mode loader. This is the ONLY Christmas code in the regular bundle (about 1 KB):
// it asks the server whether the mode is active and, only then, downloads the Christmas layer
// (JS + CSS + fonts, a separate chunk). When the mode is off, nothing else is downloaded.
// It re-checks every 2 minutes, when the tab becomes visible again and at the next scheduled switch,
// so turning the mode off in the admin panel removes everything (and stops the music) on open pages too.
const params = new URLSearchParams(location.search);
const PREVIEW = params.get('christmas-preview') === '1';
const POLL_MS = 120_000;

let layer = null, mounted = null, timer = 0, flipTimer = 0, busy = false, last = 0;

async function check(page) {
  if (busy) return;
  busy = true; last = Date.now();
  try {
    const r = await fetch('/api/christmas/config' + (PREVIEW ? '?preview=1' : ''), { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return;
    const cfg = await r.json();
    clearTimeout(flipTimer);
    if (cfg.nextChange) { const ms = Date.parse(cfg.nextChange) - Date.parse(cfg.serverTime) + 1500; if (ms > 0 && ms < 2 ** 31 - 1) flipTimer = setTimeout(() => check(page), ms); }
    if (cfg.active) {
      if (mounted !== cfg.version) {
        layer ||= await import('./index.js');
        layer.mount(cfg, { page });
        mounted = cfg.version;
      }
    } else if (mounted !== null) {
      layer?.unmount();
      mounted = null;
    }
  } catch { /* offline or server unavailable: keep the current state */ }
  finally { busy = false; }
}

/** page: 'home' (full experience) or 'inner' (subtle: snow, lights, logo, music). */
export function startChristmas(page = 'home') {
  check(page);
  timer = setInterval(() => { if (!document.hidden) check(page); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 30_000) check(page); });
  return () => clearInterval(timer);
}
