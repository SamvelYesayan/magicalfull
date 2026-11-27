// The seasonal hero. While Christmas Mode is on it takes the place of the regular homepage hero (which is hidden,
// not removed, and comes back unchanged on unmount), so the page has one clear opening instead of two stacked heroes.
// Copy, CTAs and countdown come from the admin-editable config; the tree is drawn in code (canvas), so nothing is
// downloaded unless the admin uploads a background or decorative images.
import { texts, onLangChange } from './lang.js';
import { mountTree } from './tree.js';
import { mountCountdown } from './countdown.js';
import { openGift } from './gift.js';
import { confetti } from './confetti.js';
import { mountSnow } from './snow.js';

const STAR = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M32 4l6.2 19.1H58l-16 11.7 6.1 19.1L32 42.2 15.9 53.9 22 34.8 6 23.1h19.8z" fill="currentColor"/></svg>';
const GIFT = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>';

/** Splits the headline so the brand name (ՄԵՋԻՔԼ / MAGICAL) can carry the champagne accent. Text nodes only. */
function headline(el, text) {
  el.replaceChildren();
  for (const part of text.split(/(ՄԵՋԻՔԼ|MAGICAL)/)) {
    if (!part) continue;
    if (/^(ՄԵՋԻՔԼ|MAGICAL)$/.test(part)) { const s = document.createElement('span'); s.className = 'xm-gold'; s.textContent = part; el.append(s); }
    else el.append(document.createTextNode(part));
  }
}

export function mountHero(cfg, { reduced, fine, snow }) {
  const main = document.getElementById('top');
  const anchor = main?.querySelector('.hero');
  if (!main || !anchor) return () => {};
  const { t, ui } = texts(cfg);
  const v = cfg.visual, it = cfg.interactive;
  const showTree = v.tree, showGift = it.gift;

  const sec = document.createElement('section');
  sec.className = 'xm-hero' + (showTree ? '' : ' xm-solo');
  sec.id = 'christmas';
  sec.setAttribute('data-no-i18n', '');
  sec.setAttribute('aria-labelledby', 'xm-h');
  sec.innerHTML = `
<div class="xm-hero-bg" aria-hidden="true">${v.background ? '<img alt="" decoding="async" fetchpriority="low">' : ''}</div>
<div class="wrap xm-grid">
  <div class="xm-copy">
    <p class="xm-badge"><span class="xm-badge-star" aria-hidden="true">${STAR}</span><span class="xm-t-badge"></span></p>
    <h1 id="xm-h" class="xm-title"></h1>
    <p class="xm-sub"></p>
    <div class="xm-cta"><a class="btn p" href="#services"><span class="xm-t-cta1"></span><svg class="i" aria-hidden="true"><use href="#arrow"/></svg></a><a class="btn" href="/order"><span class="xm-t-cta2"></span></a></div>
    ${v.countdown ? '<div class="xm-countbox"></div>' : ''}
  </div>
  ${showTree || showGift ? `<div class="xm-stage">
    ${showTree ? `<div class="xm-tree-box"><canvas class="xm-tree" role="img"></canvas><button type="button" class="xm-star">${STAR}</button></div>${it.treeLights ? '<p class="xm-hint"></p>' : ''}` : ''}
    ${showGift ? `<button type="button" class="xm-gift-btn">${GIFT}<span class="xm-t-teaser"></span><b class="xm-t-open"></b></button>` : ''}
    <div class="xm-decos" aria-hidden="true"></div>
  </div>` : ''}
  ${cfg.partners?.length ? '<div class="xm-partners"><p class="xm-partners-t"></p><ul class="xm-partners-l"></ul></div>' : ''}
</div>`;
  main.insertBefore(sec, anchor);
  anchor.hidden = true; // one hero at a time; restored on unmount

  const q = (s) => sec.querySelector(s);
  const cleanups = [];
  if (v.background) { const img = q('.xm-hero-bg img'); img.src = v.background.url; img.addEventListener('load', () => img.classList.add('on'), { once: true }); }
  // thank-you line: client websites (admin-editable list of host names, validated server-side)
  const plist = q('.xm-partners-l');
  if (plist) for (const host of cfg.partners) {
    const li = document.createElement('li'), a = document.createElement('a');
    a.href = 'https://' + host; a.target = '_blank'; a.rel = 'noopener'; a.textContent = host;
    li.append(a); plist.append(li);
  }
  // admin-uploaded decorative images: at most two, kept in the corners of the tree area, never over text
  const decos = q('.xm-decos');
  if (decos) v.decorations.slice(0, 2).forEach((d, i) => { const img = document.createElement('img'); img.src = d.url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.className = 'xm-deco d' + i; decos.append(img); });

  function label() {
    q('.xm-t-badge').textContent = t('badge');
    headline(q('.xm-title'), t('headline'));
    q('.xm-sub').textContent = t('subtitle');
    q('.xm-t-cta1').textContent = t('ctaPrimary');
    q('.xm-t-cta2').textContent = t('ctaSecondary');
    if (q('.xm-tree')) q('.xm-tree').setAttribute('aria-label', ui('treeLabel'));
    if (q('.xm-star')) q('.xm-star').setAttribute('aria-label', ui('star'));
    if (q('.xm-hint')) q('.xm-hint').textContent = fine ? ui('hintMouse') : ui('hintTouch');
    if (q('.xm-gift-btn')) { q('.xm-t-teaser').textContent = t('giftTeaser'); q('.xm-t-open').textContent = t('giftButton'); }
    if (q('.xm-partners-t')) q('.xm-partners-t').textContent = t('partnersTitle');
    countdown?.relabel();
  }

  // countdown
  let countdown = null;
  if (v.countdown) countdown = mountCountdown(q('.xm-countbox'), cfg, { onDone: () => { if (it.confetti && it.surprise && !sessionStorageFlag('xm-newyear')) confetti({ y: innerHeight * .4 }); } });
  cleanups.push(() => countdown?.destroy());

  // tree + star
  if (showTree) {
    const box = q('.xm-tree-box');
    const tree = mountTree(q('.xm-tree'), {
      interactive: it.treeLights, pointer: it.pointer && fine, reduced, animate: v.animations,
      onLayout: ({ x, y }) => { box.style.setProperty('--sx', x + 'px'); box.style.setProperty('--sy', y + 'px'); },
      onSurprise: () => surprise(q('.xm-star')),
    });
    cleanups.push(() => tree.destroy());
    q('.xm-star').addEventListener('click', (e) => { tree.celebrate(); surprise(e.currentTarget); });
  }
  function surprise(fromEl) {
    if (!it.surprise || !it.confetti || !fromEl) return;
    const r = fromEl.getBoundingClientRect();
    confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2, spread: 1.1 });
  }

  // gift: a quiet text button that opens the greeting
  const giftBtn = q('.xm-gift-btn');
  let closeGift = null;
  if (giftBtn) giftBtn.addEventListener('click', () => { closeGift = openGift(cfg, giftBtn); });
  cleanups.push(() => closeGift?.());

  // snowfall lives inside the hero only: behind the text, never over navigation or forms
  if (snow) cleanups.push(mountSnow({ ...snow, container: sec }));

  label();
  cleanups.push(onLangChange(label));
  requestAnimationFrame(() => sec.classList.add('in'));
  const inT = setTimeout(() => sec.classList.add('in'), 150); // fallback when frames are throttled (background tab)
  cleanups.push(() => clearTimeout(inT));

  return () => { cleanups.forEach((f) => f()); sec.remove(); anchor.hidden = false; };
}

function sessionStorageFlag(k) {
  try { if (sessionStorage.getItem(k)) return true; sessionStorage.setItem(k, '1'); } catch { /* ignore */ }
  return false;
}
