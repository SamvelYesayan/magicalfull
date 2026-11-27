// The "open the gift" dialog with the seasonal greeting (admin-editable text).
import { texts } from './lang.js';
import { confetti } from './confetti.js';

/** Opens the greeting dialog. Focus moves into it and returns to `opener` when it closes (Esc, ×, backdrop). */
export function openGift(cfg, opener) {
  const { t, ui } = texts(cfg);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const m = document.createElement('div');
  m.className = 'xm-modal';
  m.setAttribute('data-no-i18n', '');
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  m.setAttribute('aria-labelledby', 'xm-gift-title');
  m.innerHTML = `<div class="xm-gift-card">
<button type="button" class="xm-x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
<div class="xm-gift-msg"><p class="xm-gift-kicker"></p><h2 id="xm-gift-title" class="xm-gift-title"></h2><p class="xm-gift-text"></p><p class="xm-gift-sign"></p>
<a class="btn p xm-gift-cta" href="/order"></a></div></div>`;
  const q = (s) => m.querySelector(s);
  q('.xm-x').setAttribute('aria-label', ui('close'));
  q('.xm-gift-kicker').textContent = '2027';
  q('.xm-gift-title').textContent = t('giftTitle');
  q('.xm-gift-text').textContent = t('giftMessage');
  q('.xm-gift-sign').textContent = t('giftSignature');
  q('.xm-gift-cta').textContent = t('ctaSecondary');
  document.body.appendChild(m);
  document.documentElement.classList.add('xm-modal-open');

  const timers = [];
  timers.push(setTimeout(() => m.classList.add('open'), reduced ? 0 : 60));
  if (cfg.interactive.confetti) timers.push(setTimeout(() => { const r = q('.xm-gift-kicker').getBoundingClientRect(); confetti({ x: r.left + r.width / 2, y: r.top }); }, reduced ? 0 : 650));

  const focusables = () => [...m.querySelectorAll('button, a[href]')];
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') { // keep focus inside the dialog
      const f = focusables(), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  function close() {
    timers.forEach(clearTimeout);
    document.removeEventListener('keydown', onKey, true);
    m.classList.add('closing');
    document.documentElement.classList.remove('xm-modal-open');
    setTimeout(() => m.remove(), reduced ? 0 : 220);
    opener?.focus?.({ preventScroll: true });
  }
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  q('.xm-x').addEventListener('click', close);
  q('.xm-gift-cta').addEventListener('click', () => close());
  document.addEventListener('keydown', onKey, true);
  q('.xm-x').focus({ preventScroll: true });
  return close;
}
