// /pricing: hero and conditions (admin-editable texts), active offers, packages and services with a payment-option
// selector, monthly services, the package comparison table and a detail dialog (/pricing#<slug>). Every amount
// comes from /api/pricing (computed on the server, discounts included); nothing is hard-coded here.
import './sales.css';
import { put, h, t, api, withPreview, isPreview, lang, onLang, initLang, pick, pickList, fmtDate, money, priceBlock, priceText, optLabel, discountLine, countdown, track, icon } from './core.js';
import { startChristmas } from '../christmas/boot.js';
import { mountChrome } from './chrome.js';

const view = document.getElementById('view');
let D = null, offset = 0;
const sel = new Map(); // serviceId -> selected option id
let cat = 'all';

const S = (k) => pick(D.settings.i18n, lang(), k);
const SL = (k) => pickList(D.settings.i18n, lang(), k);
const nm = (s) => pick(s.i18n, lang(), 'name');
const chosen = (s) => s.options.find((o) => o.id === sel.get(s.id)) || s.options.find((o) => o.isDefault) || s.options[0] || null;
const orderHref = (s, o) => `/order?service=${encodeURIComponent(s.slug)}${o ? `&option=${o.id}` : ''}`;
const isMonthlyOnly = (s) => s.options.length > 0 && s.options.every((o) => o.kind === 'subscription');

function selector(s, onChange) {
  if (s.options.length < 2 || ['contract', 'hidden', 'quote'].includes(s.priceMode)) return null;
  const cur = chosen(s);
  const g = h('div.seg', { role: 'radiogroup', 'aria-label': t('paymentOption') + ': ' + nm(s) });
  s.options.forEach((o) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.id === cur?.id), tabindex: o.id === cur?.id ? '0' : '-1', onclick: () => { sel.set(s.id, o.id); onChange(); } }, optLabel(o));
    b.addEventListener('keydown', (e) => {
      const i = s.options.indexOf(o), n = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!n) return;
      e.preventDefault();
      const nx = s.options[(i + n + s.options.length) % s.options.length];
      sel.set(s.id, nx.id); onChange(); g.parentElement?.querySelector(`[role=radio][aria-checked=true]`)?.focus();
    });
    g.append(b);
  });
  return g;
}

function badges(s, o) {
  const out = [];
  const b = pick(s.i18n, lang(), 'badge');
  if (s.popular || b) out.push(h('span.bdg.bdg-pop', {}, icon('star'), b || t('popular')));
  const pb = pick(s.i18n, lang(), 'promoBadge');
  if (pb) out.push(h('span.bdg.bdg-promo', {}, pb));
  if (o?.pricing?.saving > 0) out.push(h('span.bdg.bdg-off' + (o.pricing.promotion?.christmas ? '.bdg-xmas' : ''), {}, `−${o.pricing.percent}%`));
  return out.length ? h('div.bdgs', {}, out) : null;
}

function packageCard(s) {
  const el = h('article.pr-card.pr-pkg' + (s.popular ? '.pr-pop' : ''), { id: s.slug });
  const draw = () => {
    const o = chosen(s);
    const feats = pickList(s.i18n, lang(), 'features'), free = pickList(s.i18n, lang(), 'free');
    el.classList.toggle('pr-disc', !!o?.pricing?.saving);
    el.classList.toggle('pr-xm', !!o?.pricing?.promotion?.christmas);
    put(el, 
      badges(s, o),
      h('h3.pr-name', {}, wordmark(nm(s))),
      pick(s.i18n, lang(), 'short') ? h('p.pr-short', {}, pick(s.i18n, lang(), 'short')) : null,
      selector(s, draw),
      priceBlock(s, o, { serverOffset: offset }),
      feats.length ? h('ul.pr-feats', {}, feats.map((f) => h('li', {}, icon('check'), f))) : null,
      free.length ? h('ul.pr-free', {}, free.map((f) => h('li', {}, icon('gift'), f))) : null,
      pick(s.i18n, lang(), 'devDuration') ? h('p.pr-dur', {}, t('devDurationX', pick(s.i18n, lang(), 'devDuration'))) : null,
      h('div.pr-acts', {}, h('a.btn.p', { href: orderHref(s, o) }, t('orderNow'), icon('arrow')), h('button.btn', { type: 'button', onclick: () => openDetail(s) }, t('details'))));
  };
  draw();
  return el;
}
/** "BUSINESS PRO" -> BUSINESS <span>PRO</span> (the commercial offer's typographic style). */
function wordmark(name) {
  const m = /^([A-Z]+)\s+(\S+)$/.exec(name || '');
  return m ? [m[1] + ' ', h('span.wm2', {}, m[2])] : name;
}

function serviceCard(s) {
  const el = h('article.pr-card.pr-svc', { id: s.slug });
  const draw = () => {
    const o = chosen(s);
    const feats = pickList(s.i18n, lang(), 'features');
    el.classList.toggle('pr-disc', !!o?.pricing?.saving);
    el.classList.toggle('pr-xm', !!o?.pricing?.promotion?.christmas);
    put(el, 
      badges(s, o),
      h('h3.pr-name', {}, nm(s)),
      pick(s.i18n, lang(), 'short') ? h('p.pr-short', {}, pick(s.i18n, lang(), 'short')) : null,
      selector(s, draw),
      priceBlock(s, o, { serverOffset: offset }),
      feats.length ? h('ul.pr-feats', {}, feats.slice(0, 5).map((f) => h('li', {}, icon('check'), f))) : null,
      h('div.pr-acts', {}, h('a.btn.p', { href: orderHref(s, o) }, s.priceMode === 'quote' || s.priceMode === 'hidden' ? t('getOffer') : t('orderNow'), icon('arrow')), h('button.btn', { type: 'button', onclick: () => openDetail(s) }, t('details'))));
  };
  draw();
  return el;
}

function monthlyRow(s) {
  const o = chosen(s);
  return h('li.mo-row' + (o?.pricing?.saving ? '.pr-disc' : ''), { id: s.slug },
    h('button.mo-name', { type: 'button', onclick: () => openDetail(s) }, nm(s)),
    h('span.mo-dots', { 'aria-hidden': 'true' }),
    h('span.mo-price', {}, o?.pricing?.saving ? h('s', {}, priceText(s, o, 'original')) : null, ' ', h('b', {}, priceText(s, o))),
    h('a.mo-go', { href: orderHref(s, o), 'aria-label': t('orderNow') + ': ' + nm(s) }, icon('arrow')));
}

function offers() {
  const list = D.promotions.filter((p) => pick(p.i18n, lang(), 'name'));
  if (!list.length) return null;
  return h('section.offers', { 'aria-label': t('activeOffers') }, h('div.wrap', {}, h('div.of-grid', {}, list.map((p) => h('div.offer' + (p.christmas ? '.offer-xmas' : ''), {},
    h('span.of-val', {}, p.type === 'percent' ? `−${p.value}%` : `−${money(p.value)}`),
    h('div.of-txt', {}, h('b', {}, pick(p.i18n, lang(), 'name')), pick(p.i18n, lang(), 'description') ? h('p', {}, pick(p.i18n, lang(), 'description')) : null,
      p.endsAt ? (p.showCountdown ? countdown(p.endsAt, offset) : h('span.pb-until', {}, t('validUntil', fmtDate(p.endsAt, { time: true })))) : null))))));
}

function compareTable() {
  const cols = D.services.filter((s) => s.inComparison);
  if (cols.length < 2) return null;
  const R = D.settings.compareRows;
  const cell = (v) => (v === true ? h('span.yes', { 'aria-label': t('included') }, icon('check')) : v && typeof v === 'object' ? (v[lang()] || v.hy) : h('span.no', { 'aria-label': t('notIncluded') }, '—'));
  const rows = [];
  if (R.price) rows.push([t('cmpPrice'), cols.map((s) => { const o = chosen(s); return h('div.cmp-price', {}, h('b', {}, priceText(s, o)), o?.pricing?.saving ? h('s', {}, priceText(s, o, 'original')) : null); })]);
  if (R.payment) rows.push([t('cmpPayment'), cols.map((s) => s.options.map((o) => `${optLabel(o)}: ${priceText(s, o)}`).join('\n') || t('onRequest'))]);
  if (R.months) rows.push([t('cmpMonths'), cols.map((s) => [...new Set(s.options.filter((o) => o.months).map((o) => o.months))].map((m) => t('monthsN', m)).join(' / ') || '—')]);
  for (const f of D.features) rows.push([pick(f.i18n, lang(), 'label'), cols.map((s) => cell(s.compare?.[f.key]))]);
  if (R.devDuration && cols.some((s) => pick(s.i18n, lang(), 'devDuration'))) rows.push([t('cmpDev'), cols.map((s) => pick(s.i18n, lang(), 'devDuration') || '—')]);
  if (R.maintenance && cols.some((s) => pick(s.i18n, lang(), 'maintenance'))) rows.push([t('cmpMaint'), cols.map((s) => pick(s.i18n, lang(), 'maintenance') || '—')]);
  if (R.free && cols.some((s) => pickList(s.i18n, lang(), 'free').length)) rows.push([t('cmpFree'), cols.map((s) => pickList(s.i18n, lang(), 'free').join('\n') || '—')]);
  return h('section.cmp', { id: 'compare' }, h('div.wrap', {},
    h('div.s-head', {}, h('span.tag', {}, t('compareTag')), h('h2', {}, t('compareTitle')), h('p', {}, t('compareLead'))),
    h('div.cmp-scroll', { tabindex: '0', role: 'region', 'aria-label': t('compareTitle') }, h('table.cmp-t', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span.sr', {}, t('feature'))), cols.map((s) => h('th', { scope: 'col', class: s.popular ? 'pop' : null }, s.popular ? h('span.cmp-pop', {}, pick(s.i18n, lang(), 'badge') || t('popular')) : null, h('b', {}, wordmark(nm(s))))))),
      h('tbody', {}, rows.map(([label, cells]) => h('tr', {}, h('th', { scope: 'row' }, label), cells.map((c, i) => h('td', { class: cols[i].popular ? 'pop' : null }, typeof c === 'string' ? c.split('\n').map((x, j) => (j ? [h('br'), x] : x)) : c))))),
      h('tfoot', {}, h('tr', {}, h('th'), cols.map((s) => h('td', { class: s.popular ? 'pop' : null }, h('a.btn.p.sm', { href: orderHref(s, chosen(s)) }, t('orderNow'))))))))));
}

function openDetail(s) {
  const prev = document.activeElement;
  const L = lang();
  const close = () => { dlg.remove(); document.removeEventListener('keydown', esc); document.documentElement.classList.remove('lb-lock'); if (location.hash === '#' + s.slug) history.replaceState(null, '', location.pathname + location.search); prev?.focus?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const desc = pick(s.i18n, L, 'description');
  const feats = pickList(s.i18n, L, 'features'), free = pickList(s.i18n, L, 'free');
  const addons = D.services.filter((a) => a.isAddon && a.id !== s.id && (!s.addonIds?.length || s.addonIds.includes(a.id)));
  const hide = ['contract', 'hidden', 'quote'].includes(s.priceMode);
  const optRows = hide ? null : s.options.filter((o) => o.pricing).map((o) => {
    const f = o.pricing.final, g = o.pricing.original, from = o.isFrom ? t('fromSuffix') : '';
    const line = (label, v, old) => (v == null ? null : [h('dt', {}, label), h('dd', {}, old != null && old !== v ? h('s', {}, money(old) + from) : null, old != null && old !== v ? ' ' : null, money(v) + from)]);
    return h('div.dt-opt', {},
      h('h4', {}, optLabel(o)),
      h('dl', {},
        f.kind === 'one_time' ? line(t('totalPrice'), f.price, g.price) : null,
        f.kind === 'dev_maintenance' ? [line(t('devFee'), f.price, g.price), line(t('maintFee'), f.maintenance, g.maintenance)] : null,
        f.initial ? line(t('initialPay'), f.initial, g.initial) : null,
        f.kind === 'installment' || f.kind === 'subscription' ? line(t('monthlyPay'), f.monthly, g.monthly) : null,
        f.months ? [h('dt', {}, t('contractDuration')), h('dd', {}, t('monthsN', f.months))] : null,
        f.kind === 'installment' && f.total != null ? line(t('totalPayable'), f.total, g.total) : null),
      o.pricing.saving > 0 ? discountLine(o.pricing, offset) : null,
      pick(o.i18n, L, 'note') ? h('p.dt-note', {}, pick(o.i18n, L, 'note')) : null);
  });
  const dlg = h('div.dlg', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-t', onclick: (e) => { if (e.target === dlg) close(); } },
    h('div.dlg-card', {},
      h('button.dlg-x', { type: 'button', 'aria-label': t('close'), onclick: close }, '×'),
      h('span.tag', {}, pick(D.categories.find((c) => c.id === s.categoryId)?.i18n, L, 'name')),
      h('h2', { id: 'dlg-t' }, nm(s)),
      pick(s.i18n, L, 'short') ? h('p.s-lead', {}, pick(s.i18n, L, 'short')) : null,
      desc ? h('div.dt-desc', {}, desc.split(/\n+/).map((p) => h('p', {}, p))) : null,
      feats.length ? [h('h3', {}, t('included')), h('ul.pr-feats', {}, feats.map((f) => h('li', {}, icon('check'), f)))] : null,
      free.length ? [h('h3', {}, t('freeServices')), h('ul.pr-free', {}, free.map((f) => h('li', {}, icon('gift'), f)))] : null,
      hide ? priceBlock(s, null) : [h('h3', {}, t('paymentOptions')), h('div.dt-opts', {}, optRows)],
      pick(s.i18n, L, 'devDuration') ? h('p', {}, h('b', {}, t('devDuration') + ': '), pick(s.i18n, L, 'devDuration')) : null,
      pick(s.i18n, L, 'maintenance') ? h('p', {}, h('b', {}, t('maintenanceTerms') + ': '), pick(s.i18n, L, 'maintenance')) : null,
      pick(s.i18n, L, 'contractNote') ? h('p.dt-note', {}, pick(s.i18n, L, 'contractNote')) : null,
      addons.length ? [h('h3', {}, t('addons')), h('ul.dt-addons', {}, addons.map((a) => h('li', {}, h('span', {}, nm(a)), h('b', {}, priceText(a, chosen(a))))))] : null,
      S('paymentNote') && s.options.some((o) => o.kind === 'installment') ? h('p.dt-note', {}, S('paymentNote')) : null,
      h('div.cta-row', {}, h('a.btn.p', { href: orderHref(s, chosen(s)) }, hide ? t('getOffer') : t('orderNow'), icon('arrow')), s.allowQuote && !hide ? h('a.btn', { href: orderHref(s, null) + '&quote=1' }, t('getOffer')) : null)));
  document.addEventListener('keydown', esc);
  document.documentElement.classList.add('lb-lock');
  document.body.append(dlg);
  history.replaceState(null, '', location.pathname + location.search + '#' + s.slug);
  dlg.querySelector('.dlg-x').focus();
}

function render() {
  const L = lang();
  const pkgs = D.services.filter((s) => s.kind === 'package');
  const regular = D.services.filter((s) => s.kind !== 'package' && !isMonthlyOnly(s));
  const monthly = D.services.filter((s) => s.kind !== 'package' && isMonthlyOnly(s));
  const cats = D.categories;
  const catsWith = (list) => cats.filter((c) => list.some((s) => s.categoryId === c.id));
  const tabs = [['all', t('allServices')], ...cats.map((c) => [String(c.id), pick(c.i18n, L, 'name')])];
  const inCat = (s) => cat === 'all' || String(s.categoryId) === cat;
  const adv = SL('advantages');
  put(view, 
    isPreview && D.preview ? h('div.pv-bar', { role: 'status' }, t('previewNote')) : null,
    h('section.s-hero.pr-hero', {}, h('div.wrap', {},
      S('heroTag') ? h('span.tag', {}, S('heroTag')) : null,
      h('h1', {}, S('heroTitle') || t('pricingTitle')),
      S('heroText') ? h('p.s-lead', {}, S('heroText')) : null,
      SL('chips').length ? h('ul.hero-chips', {}, SL('chips').map((c) => h('li', {}, icon('check'), c))) : null,
      h('div.cta-row', {}, h('a.btn.p', { href: '/order' }, t('orderService'), icon('arrow')), D.services.some((s) => s.inComparison) ? h('a.btn', { href: '#compare' }, t('comparePackages')) : null))),
    offers(),
    h('div.cat-tabs', { role: 'navigation', 'aria-label': t('categories') }, h('div.wrap', {}, h('div.ct-in', {}, tabs.map(([k, label]) => h('button', { type: 'button', 'aria-pressed': String(cat === k), onclick: () => { cat = k; render(); document.querySelector('.cat-tabs')?.scrollIntoView({ block: 'start' }); } }, label))))),
    pkgs.some(inCat) ? h('section.pr-sec', { id: 'packages' }, h('div.wrap', {},
      catsWith(pkgs).filter((c) => cat === 'all' || String(c.id) === cat).map((c) => [h('div.s-head', {}, h('h2', {}, pick(c.i18n, L, 'name')), pick(c.i18n, L, 'description') ? h('p', {}, pick(c.i18n, L, 'description')) : null),
        h('div.pr-grid.pr-grid-pkg', {}, pkgs.filter((s) => s.categoryId === c.id).map(packageCard))]))) : null,
    regular.some(inCat) ? h('section.pr-sec', { id: 'services' }, h('div.wrap', {},
      catsWith(regular).filter((c) => cat === 'all' || String(c.id) === cat).map((c) => h('div.pr-cat', { id: 'cat-' + c.slug },
        h('div.s-head.s-left', {}, h('h2', {}, pick(c.i18n, L, 'name')), pick(c.i18n, L, 'description') ? h('p', {}, pick(c.i18n, L, 'description')) : null),
        h('div.pr-grid', {}, regular.filter((s) => s.categoryId === c.id).map(serviceCard)))),
      S('tableNote') && regular.some((s) => s.options.some((o) => o.kind === 'installment')) ? h('p.pr-note', {}, S('tableNote')) : null)) : null,
    monthly.some(inCat) ? h('section.pr-sec.pr-monthly', {}, h('div.wrap', {},
      h('div.s-head.s-left', {}, h('h2', {}, t('monthlyTitle')), h('p', {}, t('monthlyLead'))),
      h('div.mo-cols', {}, catsWith(monthly).filter((c) => cat === 'all' || String(c.id) === cat).map((c) => h('div.mo-col', {}, h('h3', {}, pick(c.i18n, L, 'name')), h('ul.mo-list', {}, monthly.filter((s) => s.categoryId === c.id).map(monthlyRow))))))) : null,
    cat === 'all' ? compareTable() : null,
    adv.length || S('conditions') || S('paymentNote') ? h('section.pr-cond', {}, h('div.wrap', {}, h('div.cond-card', {},
      adv.length ? h('div', {}, h('h2', {}, S('advantagesTitle') || t('advantages')), h('ul.adv', {}, adv.map((a) => h('li', {}, icon('check'), a)))) : null,
      h('div.cond-notes', {}, S('conditions') ? h('p', {}, S('conditions')) : null, S('paymentNote') ? h('p', {}, S('paymentNote')) : null, h('p', {}, t('currencyNote')), h('a.lnk', { href: '/order/terms' }, t('termsLink')))))) : null,
    h('section.s-cta', {}, h('div.wrap', {}, h('div.cta-card', {},
      h('h2', {}, S('closingTitle') || t('ctaTitle')), h('p', {}, S('closingText') || t('ctaText')),
      h('div.cta-row', {}, h('a.btn.p', { href: '/order' }, t('orderService'), icon('arrow')), h('a.btn', { href: '/order?quote=1' }, t('getOffer')), h('a.btn', { href: '/portfolio' }, t('viewPortfolio')))))));
  document.title = t('pricingNav') + ' — MAGICAL';
}

async function boot() {
  put(view, h('div.ld', {}, h('span.spin', { 'aria-label': t('loading') })));
  try { D = await api(withPreview('/api/pricing')); } catch (e) { put(view, h('section.s-hero', {}, h('div.wrap', {}, h('h1', {}, t('loadError')), h('p.s-lead', {}, e.message)))); return; }
  offset = Date.parse(D.serverTime) - Date.now();
  render();
  track('pricing');
  const hash = decodeURIComponent(location.hash.slice(1));
  if (location.pathname.replace(/\/$/, '') === '/pricing/compare' || hash === 'compare') setTimeout(() => document.getElementById('compare')?.scrollIntoView({ block: 'start' }), 300);
  else if (hash) { const s = D.services.find((x) => x.slug === hash); if (s) openDetail(s); }
}

mountChrome('pricing');
initLang();
onLang(() => { if (D) render(); });
boot();
startChristmas('inner');
