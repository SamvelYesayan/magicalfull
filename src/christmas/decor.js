// Site-wide festive details: header string lights, logo sparkle, footer garland, promo banner,
// preview badge and the small celebration after a successful contact form. Every node is removed on cleanup.
import { texts, onLangChange, formatDay } from './lang.js';
import { confetti } from './confetti.js';

const NS = 'http://www.w3.org/2000/svg';
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1.5c.6 5.6 2.9 8 8.5 8.5-5.6.6-7.9 2.9-8.5 8.5-.6-5.6-2.9-7.9-8.5-8.5 5.6-.5 7.9-2.9 8.5-8.5z" fill="currentColor"/></svg>';

/** A fine string of warm lights along the lower edge of the header (hidden once the page scrolls, so it never sits
 *  over content). Regenerated on resize. */
export function mountLights() {
  const header = document.querySelector('header');
  if (!header) return () => {};
  const box = document.createElement('div');
  box.className = 'xm-lights';
  box.setAttribute('aria-hidden', 'true');
  header.appendChild(box);
  const COLORS = ['warm', 'gold', 'warm', 'ice', 'gold', 'warm', 'red'];
  function build() {
    const w = header.clientWidth, sw = w < 640 ? 180 : 260, swags = Math.max(2, Math.round(w / sw)), seg = w / swags, sag = w < 640 ? 4 : 5;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} 16`); svg.setAttribute('width', w); svg.setAttribute('height', 16); svg.setAttribute('preserveAspectRatio', 'none');
    let d = 'M0 1';
    for (let i = 0; i < swags; i++) d += ` Q${(i + .5) * seg} ${1 + sag * 2} ${(i + 1) * seg} 1`;
    const wire = document.createElementNS(NS, 'path');
    wire.setAttribute('d', d); wire.setAttribute('class', 'xm-wire');
    svg.appendChild(wire);
    const per = w < 640 ? 3 : 4;
    let n = 0;
    for (let i = 0; i < swags; i++) {
      for (let j = 1; j <= per; j++) {
        const k = j / (per + 1), x = (i + k) * seg, y = 1 + 2 * k * (1 - k) * sag * 2; // point on the quadratic curve
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', `xm-bulb ${COLORS[n % COLORS.length]}`);
        g.setAttribute('style', `--d:${(-(n * 0.37) % 3.1).toFixed(2)}s;--t:${(2.6 + (n % 5) * .45).toFixed(2)}s`);
        g.innerHTML = `<circle class="xm-glow" cx="${x.toFixed(1)}" cy="${(y + 3.5).toFixed(1)}" r="4.5"/><circle class="xm-glass" cx="${x.toFixed(1)}" cy="${(y + 3.5).toFixed(1)}" r="1.8"/>`;
        svg.appendChild(g); n++;
      }
    }
    box.replaceChildren(svg);
  }
  build();
  let lw = header.clientWidth, rt = 0;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (header.clientWidth !== lw) { lw = header.clientWidth; build(); } }, 200); };
  addEventListener('resize', onResize, { passive: true });
  return () => { removeEventListener('resize', onResize); clearTimeout(rt); box.remove(); };
}

/** A small champagne star beside the logo mark (header and footer). */
export function mountLogo() {
  const sparks = [];
  document.querySelectorAll('header .logo, footer .logo').forEach((a) => {
    const s = document.createElement('span');
    s.className = 'xm-logo-spark'; s.setAttribute('aria-hidden', 'true'); s.innerHTML = STAR;
    a.appendChild(s); sparks.push(s);
  });
  return () => sparks.forEach((s) => s.remove());
}

export function mountFooter(cfg) {
  const wrap = document.querySelector('footer .wrap');
  if (!wrap) return () => {};
  const { t } = texts(cfg);
  const el = document.createElement('div');
  el.className = 'xm-foot';
  el.setAttribute('data-no-i18n', '');
  el.innerHTML = `<i class="xm-foot-line" aria-hidden="true"></i><p class="xm-foot-mid"><span class="xm-foot-star" aria-hidden="true">${STAR}</span><span class="xm-foot-t"></span><b>2027</b><span class="xm-foot-star" aria-hidden="true">${STAR}</span></p><i class="xm-foot-line" aria-hidden="true"></i>`;
  const set = () => { el.querySelector('.xm-foot-t').textContent = t('footerGreeting'); };
  set();
  wrap.prepend(el);
  const stop = onLangChange(set);
  return () => { stop(); el.remove(); };
}

/** Optional promo banner (only when the admin enabled it, with a title, and before its expiry date). */
export function mountPromo(cfg) {
  const main = document.getElementById('top');
  if (!cfg.promo || !main) return () => {};
  const key = 'xm-promo-closed-' + cfg.version;
  try { if (sessionStorage.getItem(key)) return () => {}; } catch { /* ignore */ }
  const { t, ui } = texts(cfg);
  const el = document.createElement('aside');
  el.className = 'xm-promo';
  el.setAttribute('data-no-i18n', '');
  const p = cfg.promo;
  el.innerHTML = `<div class="wrap xm-promo-in">${p.discount ? `<span class="xm-promo-off"><b>−${p.discount}%</b><small class="xm-promo-offl"></small></span>` : ''}<div class="xm-promo-txt"><strong class="xm-promo-t"></strong><span class="xm-promo-d"></span>${p.expiresAt ? '<small class="xm-promo-exp"></small>' : ''}</div>${p.ctaUrl ? '<a class="btn xm-btn2 xm-promo-cta"></a>' : ''}<button type="button" class="xm-promo-x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
  const q = (s) => el.querySelector(s);
  if (p.ctaUrl) { q('.xm-promo-cta').href = p.ctaUrl; if (/^https:/.test(p.ctaUrl) && new URL(p.ctaUrl).host !== location.host) { q('.xm-promo-cta').target = '_blank'; q('.xm-promo-cta').rel = 'noopener'; } }
  const set = () => {
    el.setAttribute('aria-label', t('promoTitle'));
    q('.xm-promo-t').textContent = t('promoTitle');
    q('.xm-promo-d').textContent = t('promoText');
    if (q('.xm-promo-offl')) q('.xm-promo-offl').textContent = ui('discount');
    if (q('.xm-promo-exp')) q('.xm-promo-exp').textContent = ui('offerUntil')(formatDay(p.expiresAt, document.documentElement.lang === 'en' ? 'en' : 'hy'));
    if (q('.xm-promo-cta')) q('.xm-promo-cta').textContent = t('promoCta');
    q('.xm-promo-x').setAttribute('aria-label', ui('close'));
  };
  set();
  main.insertBefore(el, main.querySelector('.xm-hero') || main.querySelector('.hero'));
  const stop = onLangChange(set);
  q('.xm-promo-x').addEventListener('click', () => { try { sessionStorage.setItem(key, '1'); } catch { /* ignore */ } el.remove(); stop(); });
  const expTimer = p.expiresAt ? setTimeout(() => el.remove(), Math.min(2 ** 31 - 1, Math.max(0, Date.parse(p.expiresAt) - Date.now()))) : 0;
  return () => { clearTimeout(expTimer); stop(); el.remove(); };
}

export function mountPreviewBadge(cfg) {
  if (!cfg.preview) return () => {};
  const { ui } = texts(cfg);
  const el = document.createElement('div');
  el.className = 'xm-preview'; el.setAttribute('data-no-i18n', ''); el.setAttribute('role', 'status');
  const set = () => { el.innerHTML = ''; const b = document.createElement('b'); b.textContent = ui('preview'); const s = document.createElement('span'); s.textContent = ui('previewNote'); el.append(b, s); };
  set();
  document.body.appendChild(el);
  const stop = onLangChange(set);
  return () => { stop(); el.remove(); };
}

/** A small golden celebration when the contact form reports success (#ok becomes visible). */
export function mountFormCelebration(cfg) {
  const ok = document.getElementById('ok');
  if (!ok || !cfg.interactive.confetti || !cfg.interactive.surprise) return () => {};
  let fired = false;
  const mo = new MutationObserver(() => {
    if (fired || getComputedStyle(ok).display === 'none') return;
    fired = true;
    const r = ok.getBoundingClientRect();
    confetti({ x: r.left + r.width / 2, y: r.top + 40, count: 60, spread: .8 });
  });
  mo.observe(ok, { attributes: true, attributeFilter: ['style'] });
  return () => mo.disconnect();
}
