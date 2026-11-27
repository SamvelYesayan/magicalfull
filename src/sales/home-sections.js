// Home page: featured portfolio projects, featured packages / popular services, active offers and the order CTAs.
// Inserted after the Services section; everything comes from the database (/api/portfolio, /api/pricing).
// Marked data-no-i18n (the home translator must not touch it) and re-rendered when the language changes.
import './sales.css';
import { put, h, t, api, lang, pick, pickList, priceBlock, priceText, deviceFrame, fmtDate, money, countdown, icon, track } from './core.js';

const anchor = document.getElementById('services');
if (anchor) {
  const pf = h('section.hs', { id: 'portfolio-home', 'data-no-i18n': '' });
  const pr = h('section.hs.alt', { id: 'pricing-home', 'data-no-i18n': '' });
  anchor.after(pf, pr);
  let P = null, R = null, offset = 0;
  const sel = new Map();

  const projectCard = (p) => {
    const kind = p.category?.slug === 'mobile-apps' ? 'phone' : p.cover?.role === 'gallery' ? 'plain' : 'browser';
    const href = `/portfolio/${p.slug}`;
    return h('article.pf-card.pf-' + kind, {},
      h('a.pf-media', { href, tabindex: '-1', 'aria-hidden': 'true' }, p.cover ? deviceFrame(p.cover, { kind, alt: pick(p.i18n, lang(), 'name'), url: p.liveUrl }) : h('div.pf-type', {}, h('span', {}, pick(p.i18n, lang(), 'name')))),
      h('div.pf-body', {}, p.category ? h('div.pf-meta', {}, h('span.pf-cat', {}, pick(p.category.i18n, lang(), 'name'))) : null,
        h('h3', {}, h('a', { href }, pick(p.i18n, lang(), 'name'))), pick(p.i18n, lang(), 'short') ? h('p', {}, pick(p.i18n, lang(), 'short')) : null,
        h('span.pf-more', { 'aria-hidden': 'true' }, t('viewProject'), icon('arrow'))));
  };

  const renderPortfolio = () => {
    if (!P) return;
    const list = P.projects.filter((p) => p.showOnHome).slice(0, 4);
    const shown = list.length ? list : P.projects.filter((p) => p.featured).slice(0, 4);
    if (!shown.length) return put(pf);
    put(pf, h('div.wrap', {},
      h('div.hs-head', {}, h('div', {}, h('span.tag', {}, t('homePfTag')), h('h2', {}, t('homePfTitle')), h('p', {}, t('homePfLead'))),
        h('a.btn', { href: '/portfolio' }, t('viewPortfolio'), icon('arrow'))),
      h('div.hs-grid', {}, shown.map(projectCard))));
  };

  const pkgCard = (s) => {
    const el = h('article.pr-card.pr-pkg' + (s.popular ? '.pr-pop' : ''));
    const draw = () => {
      const o = s.options.find((x) => x.id === sel.get(s.id)) || s.options.find((x) => x.isDefault) || s.options[0];
      const seg = s.options.length > 1 && !['contract', 'hidden', 'quote'].includes(s.priceMode) ? h('div.seg', { role: 'radiogroup', 'aria-label': t('paymentOption') }, s.options.map((x) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(x.id === o?.id), onclick: () => { sel.set(s.id, x.id); draw(); } }, pick(x.i18n, lang(), 'label') || t('monthsN', x.months)))) : null;
      const b = pick(s.i18n, lang(), 'badge');
      el.classList.toggle('pr-xm', !!o?.pricing?.promotion?.christmas);
      put(el, s.popular || b || o?.pricing?.saving ? h('div.bdgs', {}, s.popular || b ? h('span.bdg.bdg-pop', {}, icon('star'), b || t('popular')) : null, o?.pricing?.saving ? h('span.bdg.bdg-off' + (o.pricing.promotion?.christmas ? '.bdg-xmas' : ''), {}, `−${o.pricing.percent}%`) : null) : null,
        h('h3.pr-name', {}, s.i18n?.[lang()]?.name || s.i18n?.hy?.name), seg, priceBlock(s, o, { serverOffset: offset }),
        pickList(s.i18n, lang(), 'features').length ? h('ul.pr-feats', {}, pickList(s.i18n, lang(), 'features').map((f) => h('li', {}, icon('check'), f))) : null,
        h('div.pr-acts', {}, h('a.btn.p', { href: `/order?service=${s.slug}${o ? `&option=${o.id}` : ''}` }, t('orderNow'), icon('arrow')), h('a.btn', { href: `/pricing#${s.slug}` }, t('details'))));
    };
    draw();
    return el;
  };

  const renderPricing = () => {
    if (!R) return;
    const pkgs = R.services.filter((s) => s.kind === 'package' && (s.featured || s.showOnHome)).slice(0, 3);
    const popular = R.services.filter((s) => s.kind !== 'package' && s.showOnHome).slice(0, 6);
    const offers = R.promotions.filter((p) => p.showOnHome && pick(p.i18n, lang(), 'name'));
    if (!pkgs.length && !popular.length && !offers.length) return put(pr);
    put(pr, h('div.wrap', {},
      h('div.hs-head', {}, h('div', {}, h('span.tag', {}, t('homePrTag')), h('h2', {}, pick(R.settings.i18n, lang(), 'heroTitle') || t('homePrTitle')), h('p', {}, pick(R.settings.i18n, lang(), 'heroText') || t('homePrLead'))),
        h('a.btn', { href: '/pricing' }, t('viewPricing'), icon('arrow'))),
      offers.length ? h('div.of-grid.hs-offers', {}, offers.map((p) => h('div.offer' + (p.christmas ? '.offer-xmas' : ''), {},
        h('span.of-val', {}, p.type === 'percent' ? `−${p.value}%` : `−${money(p.value)}`),
        h('div.of-txt', {}, h('b', {}, pick(p.i18n, lang(), 'name')), pick(p.i18n, lang(), 'description') ? h('p', {}, pick(p.i18n, lang(), 'description')) : null,
          p.endsAt ? (p.showCountdown ? countdown(p.endsAt, offset) : h('span.pb-until', {}, t('validUntil', fmtDate(p.endsAt, { time: true })))) : null)))) : null,
      pkgs.length ? h('div.hs-pr', {}, pkgs.map(pkgCard)) : null,
      popular.length ? h('div.hs-svc', {}, popular.map((s) => { const o = s.options.find((x) => x.isDefault) || s.options[0]; return h('a', { href: `/pricing#${s.slug}` }, h('span', {}, pick(s.i18n, lang(), 'name')), h('b', {}, priceText(s, o))); })) : null,
      h('div.hs-cta', {}, h('a.btn.p', { href: '/order' }, t('orderService'), icon('arrow')), h('a.btn', { href: '/order?quote=1' }, t('getOffer')), h('a.btn', { href: '/order/track' }, t('trackOrder')))));
  };

  const render = () => { renderPortfolio(); renderPricing(); };
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  api('/api/portfolio').then((d) => { P = d; renderPortfolio(); }).catch(() => {});
  api('/api/pricing').then((d) => { R = d; offset = Date.parse(d.serverTime) - Date.now(); renderPricing(); }).catch(() => {});
  track('home');
}
