// /portfolio (list + category filters) and /portfolio/<slug> (project page with device mockups, gallery, lightbox).
// Data: /api/portfolio, /api/portfolio/<slug>. Only fields that have real content are shown.
import './sales.css';
import { put, h, t, api, withPreview, isPreview, lang, onLang, initLang, pick, pickList, fmtDate, deviceFrame, altOf, track, icon } from './core.js';
import { PROJECT_STATE_LABEL } from '../../shared/sales.js';
import { startChristmas } from '../christmas/boot.js';
import { mountChrome } from './chrome.js';

const view = document.getElementById('view');
let state = { list: null, filter: 'all', project: null };

function route() {
  const m = /^\/portfolio\/([a-z0-9-]+)\/?$/.exec(location.pathname);
  if (m) return showProject(m[1]);
  const f = new URLSearchParams(location.search).get('category');
  state.filter = f || 'all';
  return showList();
}
function go(path) { history.pushState(null, '', path); route(); window.scrollTo(0, 0); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-nav]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault(); go(a.getAttribute('href') + (isPreview ? '?preview=1' : ''));
});
addEventListener('popstate', route);

const name = (p) => pick(p.i18n, lang(), 'name');
const frameKind = (p) => (p.category?.slug === 'mobile-apps' || p.cover?.role === 'mobile' ? 'phone' : p.cover?.role === 'gallery' ? 'plain' : 'browser');

function card(p, { big = false } = {}) {
  const kind = frameKind(p);
  const href = `/portfolio/${p.slug}`;
  return h('article.pf-card' + (big ? '.pf-big' : '') + '.pf-' + kind + (p.status && p.status !== 'published' ? '.pf-draft' : ''), {},
    h('a.pf-media', { href, 'data-nav': '', tabindex: '-1', 'aria-hidden': 'true' },
      p.cover ? deviceFrame(p.cover, { kind, alt: name(p), url: p.liveUrl }) : h('div.pf-type', {}, h('span', {}, name(p)))),
    h('div.pf-body', {},
      h('div.pf-meta', {}, p.category ? h('span.pf-cat', {}, pick(p.category.i18n, lang(), 'name')) : null, p.status && p.status !== 'published' ? h('span.pf-st', {}, t('draft')) : null),
      h('h3', {}, h('a', { href, 'data-nav': '' }, name(p))),
      pick(p.i18n, lang(), 'short') ? h('p', {}, pick(p.i18n, lang(), 'short')) : null,
      h('a.pf-more', { href, 'data-nav': '', 'aria-hidden': 'true', tabindex: '-1' }, t('viewProject'), icon('arrow'))));
}

async function showList() {
  document.body.dataset.page = 'portfolio';
  if (!state.list) {
    put(view, h('div.ld', {}, h('span.spin', { 'aria-label': t('loading') })));
    try { state.list = await api(withPreview('/api/portfolio')); } catch (e) { return put(view, errorBox(e)); }
    track('portfolio');
  }
  render();
  function render() {
    const d = state.list;
    const shown = state.filter === 'all' ? d.projects : d.projects.filter((p) => p.category?.slug === state.filter);
    const chip = (slug, label, n) => h('button.chip', { type: 'button', 'aria-pressed': String(state.filter === slug), onclick: () => {
      state.filter = slug;
      history.replaceState(null, '', slug === 'all' ? '/portfolio' + (isPreview ? '?preview=1' : '') : `/portfolio?category=${slug}${isPreview ? '&preview=1' : ''}`);
      render();
    } }, label, h('em', {}, n));
    put(view, 
      previewBar(d.preview),
      h('section.s-hero', {}, h('div.wrap', {},
        h('span.tag', {}, t('portfolioTag')),
        h('h1', {}, t('portfolioTitle')),
        h('p.s-lead', {}, t('portfolioLead')),
        h('div.s-stats', {}, h('div', {}, h('b', {}, d.projects.length), h('span', {}, t('projectsWord', d.projects.length))), h('div', {}, h('b', {}, d.categories.length), h('span', {}, t('directionsWord', d.categories.length)))))),
      h('section.s-body', {}, h('div.wrap', {},
        h('div.chips', { role: 'toolbar', 'aria-label': t('filterLabel') }, chip('all', t('allProjects'), d.projects.length), d.categories.map((c) => chip(c.slug, pick(c.i18n, lang(), 'name'), c.count))),
        shown.length ? h('div.pf-grid', {}, shown.map((p, i) => card(p, { big: state.filter === 'all' && p.featured && i < 2 }))) : h('p.empty', {}, t('noProjects')))),
      ctaBlock());
    document.title = t('portfolioTitle') + ' — MAGICAL';
  }
  state.renderList = render;
}

function metaRow(label, value) { return value ? [h('dt', {}, label), h('dd', {}, value)] : []; }

async function showProject(slug) {
  document.body.dataset.page = 'project';
  put(view, h('div.ld', {}, h('span.spin', { 'aria-label': t('loading') })));
  let d;
  try { d = await api(withPreview(`/api/portfolio/${encodeURIComponent(slug)}`)); } catch (e) { return put(view, errorBox(e, true)); }
  state.project = d;
  track('project', slug);
  renderProject();
}
function renderProject() {
  const { project: p, related, nav, preview } = state.project;
  const L = lang();
  const tx = (k) => pick(p.i18n, L, k);
  const imgs = p.media.filter((m) => m.kind === 'image');
  const desktop = imgs.filter((m) => m.role === 'desktop'), mobile = imgs.filter((m) => m.role === 'mobile'), gallery = imgs.filter((m) => m.role === 'gallery');
  const videos = p.media.filter((m) => m.kind === 'video');
  const all = [...desktop, ...mobile, ...gallery];
  const open = (m) => lightbox(all, all.indexOf(m), tx('name'));
  const zoomable = (m, kind) => h('button.zoom', { type: 'button', 'aria-label': t('enlarge') + ': ' + (altOf(m) || tx('name')), onclick: () => open(m) }, deviceFrame(m, { kind, url: p.liveUrl, alt: tx('name') }));
  const services = pickList(p.i18n, L, 'services');
  const hero = desktop[0] || imgs[0];
  const heroKind = desktop[0] ? 'browser' : mobile[0] ? 'phone' : 'plain';
  const meta = h('dl.pj-meta', {},
    metaRow(t('client'), tx('client') && tx('client') !== tx('name') ? tx('client') : tx('client')),
    metaRow(t('category'), p.category ? pick(p.category.i18n, L, 'name') : ''),
    metaRow(t('services'), services.join(', ')),
    metaRow(t('technologies'), p.technologies.join(', ')),
    metaRow(t('completed'), p.completedOn ? fmtDate(p.completedOn) : ''),
    metaRow(t('projectStatus'), p.projectState ? PROJECT_STATE_LABEL[L][p.projectState] : ''));
  const links = [
    p.liveUrl ? h('a.btn.p', { href: p.liveUrl, target: '_blank', rel: 'noopener' }, t('visitSite'), icon('arrow')) : null,
    p.appStoreUrl ? h('a.btn', { href: p.appStoreUrl, target: '_blank', rel: 'noopener' }, 'App Store', icon('arrow')) : null,
    p.playStoreUrl ? h('a.btn', { href: p.playStoreUrl, target: '_blank', rel: 'noopener' }, 'Google Play', icon('arrow')) : null,
  ].filter(Boolean);
  const desc = tx('description');
  put(view, 
    previewBar(preview, p.status),
    h('section.pj-hero', {}, h('div.wrap', {},
      h('div.crumbs', { role: 'navigation', 'aria-label': t('breadcrumbs') }, h('a', { href: '/portfolio', 'data-nav': '' }, t('portfolio')), h('span', { 'aria-hidden': 'true' }, '/'), h('span', { 'aria-current': 'page' }, tx('name'))),
      h('div.pj-head', {},
        h('div', {}, p.category ? h('span.tag', {}, pick(p.category.i18n, L, 'name')) : null, h('h1', {}, tx('name')), tx('short') ? h('p.s-lead', {}, tx('short')) : null, links.length ? h('div.cta-row', {}, links) : null),
        meta.children.length ? meta : null),
      hero ? h('div.pj-stage.pj-' + heroKind, {}, heroKind === 'phone' ? h('div.phones', {}, mobile.slice(0, 3).map((m, i) => h('div.ph-wrap', { style: { '--i': i } }, zoomable(m, 'phone')))) : zoomable(hero, heroKind)) : null)),
    desc ? h('section.pj-desc', {}, h('div.wrap.narrow', {}, h('h2', {}, t('aboutProject')), ...desc.split(/\n+/).map((para) => h('p', {}, para)))) : null,
    desktop.length > 1 ? h('section.pj-gal', {}, h('div.wrap', {}, h('h2', {}, t('screens')), h('div.gal-desk', {}, desktop.slice(1).map((m) => zoomable(m, 'browser'))))) : null,
    mobile.length > (heroKind === 'phone' ? 3 : 0) ? h('section.pj-gal', {}, h('div.wrap', {}, h('h2', {}, t('mobileScreens')), h('div.gal-phone', {}, mobile.slice(heroKind === 'phone' ? 3 : 0).map((m) => zoomable(m, 'phone'))))) : null,
    gallery.length > (heroKind === 'plain' ? 1 : 0) ? h('section.pj-gal', {}, h('div.wrap', {}, h('h2', {}, t('gallery')), h('div.gal-grid', {}, gallery.slice(heroKind === 'plain' ? 1 : 0).map((m) => zoomable(m, 'plain'))))) : null,
    videos.length ? h('section.pj-gal', {}, h('div.wrap', {}, h('h2', {}, t('videos')), h('div.gal-vid', {}, videos.map((v) => h('video', { src: v.url, controls: true, preload: 'metadata', playsinline: true, 'aria-label': altOf(v) || tx('name') }))))) : null,
    h('section.pj-nav', {}, h('div.wrap', {},
      h('div.pn', {}, nav.prev ? h('a.pn-a', { href: `/portfolio/${nav.prev.slug}`, 'data-nav': '' }, h('small', {}, t('prevProject')), h('b', {}, name(nav.prev))) : h('span'),
        nav.next ? h('a.pn-a.pn-n', { href: `/portfolio/${nav.next.slug}`, 'data-nav': '' }, h('small', {}, t('nextProject')), h('b', {}, name(nav.next))) : h('span')),
      related.length ? h('div', {}, h('h2', {}, t('related')), h('div.pf-grid.pf-3', {}, related.map((r) => card(r)))) : null)),
    ctaBlock());
  document.title = `${tx('name')} — ${t('portfolio')} — MAGICAL`;
}

function lightbox(list, start, title) {
  if (!list.length) return;
  let i = Math.max(0, start);
  const prev = document.activeElement;
  const img = h('img', { alt: '' });
  const cap = h('p.lb-cap');
  const show = () => { const m = list[i]; img.src = m.url; img.alt = altOf(m) || title; cap.textContent = `${i + 1} / ${list.length}`; };
  const close = () => { dlg.remove(); document.removeEventListener('keydown', key); document.documentElement.classList.remove('lb-lock'); prev?.focus?.(); };
  const step = (d) => { i = (i + d + list.length) % list.length; show(); };
  const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); };
  const dlg = h('div.lb', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: (e) => { if (e.target === dlg) close(); } },
    h('button.lb-x', { type: 'button', 'aria-label': t('close'), onclick: close }, '×'),
    list.length > 1 ? h('button.lb-p', { type: 'button', 'aria-label': t('previous'), onclick: () => step(-1) }, '‹') : null,
    h('figure', {}, img, cap),
    list.length > 1 ? h('button.lb-n', { type: 'button', 'aria-label': t('next'), onclick: () => step(1) }, '›') : null);
  let sx = 0;
  dlg.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  dlg.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); });
  document.addEventListener('keydown', key);
  document.documentElement.classList.add('lb-lock');
  document.body.append(dlg);
  show();
  dlg.querySelector('.lb-x').focus();
}

function ctaBlock() {
  return h('section.s-cta', {}, h('div.wrap', {}, h('div.cta-card', {},
    h('h2', {}, t('ctaTitle')), h('p', {}, t('ctaText')),
    h('div.cta-row', {}, h('a.btn.p', { href: '/order' }, t('startProject'), icon('arrow')), h('a.btn', { href: '/pricing' }, t('viewPricing'), icon('arrow'))))));
}
function previewBar(on, status) {
  return on ? h('div.pv-bar', { role: 'status' }, t('previewNote'), status && status !== 'published' ? ` (${t('draft')})` : '') : null;
}
function errorBox(e, notFound) {
  return h('section.s-hero', {}, h('div.wrap', {}, h('h1', {}, notFound && e.status === 404 ? t('notFound') : t('loadError')), h('p.s-lead', {}, e.status === 404 ? t('projectMissing') : e.message), h('div.cta-row', {}, h('a.btn.p', { href: '/portfolio' }, t('allProjects')))));
}

mountChrome('portfolio');
initLang();
onLang(() => { if (location.pathname.startsWith('/portfolio/') && state.project) renderProject(); else if (state.renderList) state.renderList(); });
route();
startChristmas('inner');
