// Live countdown to the configured moment (default: January 1, 2027 00:00 Asia/Yerevan = 2026-12-31T20:00:00Z).
// Uses the server clock (offset measured when the config was loaded), so a wrong clock on the visitor's device
// does not change the result. When it reaches zero it is replaced by the greeting (countdownDone).
import { texts } from './lang.js';

const pad = (n) => String(n).padStart(2, '0');

export function mountCountdown(root, cfg, { onDone = () => {} } = {}) {
  const { t, ui } = texts(cfg);
  const target = Date.parse(cfg.visual.countdownTarget);
  const offset = Date.parse(cfg.serverTime) - Date.now(); // server minus local
  const now = () => Date.now() + offset;
  const keys = ['days', 'hours', 'minutes', 'seconds'];

  root.classList.add('xm-count');
  root.innerHTML = `<p class="xm-count-title"></p><div class="xm-cells" role="timer" aria-live="off">${keys.map((k) => `<div class="xm-cell" data-k="${k}"><span class="xm-num"><span class="xm-digit">00</span></span><span class="xm-unit"></span></div>`).join('')}</div><p class="xm-done" hidden><span class="xm-done-star" aria-hidden="true"></span><span class="xm-done-t"></span></p>`;
  const title = root.querySelector('.xm-count-title'), cells = root.querySelector('.xm-cells'), done = root.querySelector('.xm-done');
  const digit = Object.fromEntries(keys.map((k) => [k, root.querySelector(`[data-k="${k}"] .xm-digit`)]));
  let timer = 0, lastAria = '', finished = false;

  function labels() {
    title.textContent = t('countdownTitle');
    keys.forEach((k) => { root.querySelector(`[data-k="${k}"] .xm-unit`).textContent = ui(k); });
    done.querySelector('.xm-done-t').textContent = t('countdownDone');
    lastAria = '';
    tick();
  }
  function set(k, v) {
    const el = digit[k];
    if (el.textContent === v) return;
    el.textContent = v;
    el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); // restart the small slide animation
  }
  function finish() {
    finished = true;
    clearTimeout(timer);
    title.hidden = true; cells.hidden = true; done.hidden = false;
    root.classList.add('is-done');
    onDone();
  }
  function tick() {
    if (finished) return;
    let ms = target - now();
    if (!Number.isFinite(ms) || ms <= 0) return finish();
    const d = Math.floor(ms / 86400000); ms -= d * 86400000;
    const h = Math.floor(ms / 3600000); ms -= h * 3600000;
    const m = Math.floor(ms / 60000); ms -= m * 60000;
    const s = Math.floor(ms / 1000);
    set('days', d > 99 ? String(d) : pad(d)); set('hours', pad(h)); set('minutes', pad(m)); set('seconds', pad(s));
    const aria = ui('countdownAria')(d, h, m);
    if (aria !== lastAria) { cells.setAttribute('aria-label', aria); lastAria = aria; } // announced at most once a minute, never every second
    clearTimeout(timer);
    timer = setTimeout(tick, 1000 - (now() % 1000) + 15); // aligned to the second boundary
  }
  labels();
  const onVis = () => { if (!document.hidden) tick(); };
  document.addEventListener('visibilitychange', onVis);
  return { relabel: labels, destroy() { clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); } };
}
