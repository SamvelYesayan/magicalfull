// Shared browser helpers for the sales pages (portfolio, pricing, order) and the home-page sections:
// language (hy default / en, same localStorage key as the home page), DOM builder (text via textContent only),
// API calls, money/date formatting, price blocks, countdowns, page-view beacons.
import { fmtAmd, pick, pickList, OPTION_KIND_LABEL } from '../../shared/sales.js';
import { T } from './strings.js';

export { fmtAmd, pick, pickList };

// ---------- language ----------
export function getLang() { try { return localStorage.getItem('lang') === 'en' ? 'en' : 'hy'; } catch { return 'hy'; } }
export const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'hy');
export const t = (key, ...a) => { const v = T[lang()][key] ?? T.hy[key] ?? key; return typeof v === 'function' ? v(...a) : v; };
/** Static markup: elements with data-t="key" get their text; data-t-attr="placeholder:key,aria-label:key" for attributes. */
export function applyStatic(root = document) {
  root.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  root.querySelectorAll('[data-t-attr]').forEach((el) => el.dataset.tAttr.split(',').forEach((p) => { const [a, k] = p.split(':'); el.setAttribute(a, t(k)); }));
}
const listeners = new Set();
export const onLang = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export function setLang(l) {
  document.documentElement.lang = l;
  try { localStorage.setItem('lang', l); } catch { /* private mode */ }
  applyStatic();
  const b = document.getElementById('lg');
  if (b) b.textContent = l === 'hy' ? 'EN' : 'ՀԱՅ';
  listeners.forEach((f) => f(l));
}
/** For the new pages: wires the language button and applies the stored language. */
export function initLang() {
  document.getElementById('lg')?.addEventListener('click', () => setLang(lang() === 'hy' ? 'en' : 'hy'));
  setLang(getLang());
}

// ---------- DOM ----------
export function h(tag, attrs, ...kids) {
  const [tn, ...cls] = tag.split('.');
  const el = document.createElement(tn);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false && c !== '') el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Icon from the page's <symbol> sprite. */
export function icon(id, cls = 'i') {
  const s = document.createElementNS(SVG_NS, 'svg'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(SVG_NS, 'use'); u.setAttribute('href', '#' + id); s.append(u);
  return s;
}

// ---------- API ----------
export class ApiError extends Error {}
export async function api(path, { method = 'GET', body, headers = {}, raw } = {}) {
  const hd = { ...headers };
  if (body !== undefined && !raw) hd['Content-Type'] = 'application/json';
  let r;
  try { r = await fetch(path, { method, headers: hd, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' }); }
  catch { throw Object.assign(new ApiError(t('netError')), { status: 0 }); }
  let d = null; try { d = await r.json(); } catch { /* none */ }
  if (!r.ok) throw Object.assign(new ApiError(d?.error?.message || t('serverError')), { status: r.status, code: d?.error?.code, fields: d?.error?.fields });
  return d;
}
const PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
export const withPreview = (path) => (PREVIEW ? path + (path.includes('?') ? '&' : '?') + 'preview=1' : path);
export const isPreview = PREVIEW;

/** Page-view counter (aggregated per day on the server; no cookies, no personal data). */
export function track(page, key = '') {
  if (PREVIEW) return;
  try { fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page, key }), keepalive: true, credentials: 'same-origin' }).catch(() => {}); } catch { /* ignore */ }
}

// ---------- dates ----------
const MONTHS_HY = ['հունվարի', 'փետրվարի', 'մարտի', 'ապրիլի', 'մայիսի', 'հունիսի', 'հուլիսի', 'օգոստոսի', 'սեպտեմբերի', 'հոկտեմբերի', 'նոյեմբերի', 'դեկտեմբերի'];
const MONTHS_HY_NOM = ['Հունվար', 'Փետրվար', 'Մարտ', 'Ապրիլ', 'Մայիս', 'Հունիս', 'Հուլիս', 'Օգոստոս', 'Սեպտեմբեր', 'Հոկտեմբեր', 'Նոյեմբեր', 'Դեկտեմբեր'];
const parts = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Yerevan' });
const ymd = (d) => Object.fromEntries(parts.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
export function fmtDate(d, { time = false } = {}) {
  if (!d) return '';
  const p = ymd(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T12:00:00Z' : d);
  if (lang() === 'en') return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Yerevan', ...(time ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}) }).format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T12:00:00Z' : d));
  return `${Number(p.day)} ${MONTHS_HY[p.month - 1]} ${p.year} թ.${time ? `, ${p.hour}:${p.minute}` : ''}`;
}
export function fmtMonth(d) {
  const p = ymd(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T12:00:00Z' : d);
  return lang() === 'en' ? new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Yerevan' }).format(new Date(d)) : `${MONTHS_HY_NOM[p.month - 1]} ${p.year}`;
}
export const money = (n) => fmtAmd(n, lang());

// ---------- prices ----------
export const optLabel = (o) => pick(o.i18n, lang(), 'label') || (o.months ? t('monthsN', o.months) : OPTION_KIND_LABEL[lang()][o.kind]);
/** Text form of a price for an option (used in selectors, the comparison table, summaries). */
export function priceText(s, o, which = 'final') {
  if (s.priceMode === 'contract') return t('contractPrice');
  if (s.priceMode === 'hidden' || s.priceMode === 'quote' || !o || o.kind === 'quote' || !o.pricing) return t('onRequest');
  const a = o.pricing[which], from = o.isFrom ? t('fromSuffix') : '';
  if (a.kind === 'one_time') return money(a.price) + from;
  if (a.kind === 'dev_maintenance') return money(a.price) + from;
  return money(a.monthly) + from + ' ' + t('perMonth');
}

/** Big price block for cards and the detail dialog. */
export function priceBlock(s, o, { serverOffset = 0, compact = false } = {}) {
  const box = h('div.pb');
  if (s.priceMode === 'contract') { box.append(h('div.pb-main', {}, h('b.pb-amt', {}, t('contractPrice')))); return box; }
  if (s.priceMode === 'hidden' || s.priceMode === 'quote' || !o || o.kind === 'quote' || !o.pricing) {
    box.append(h('div.pb-main', {}, h('b.pb-amt.pb-q', {}, t('onRequest'))), h('p.pb-sub', {}, t('quoteHint')));
    return box;
  }
  const p = o.pricing, f = p.final, g = p.original, from = o.isFrom ? h('span.pb-from', {}, t('fromSuffix')) : null;
  const disc = p.saving > 0;
  const main = (v) => h('span.pb-v', {}, money(v));
  if (f.kind === 'one_time' || f.kind === 'dev_maintenance') {
    box.append(h('div.pb-main', {}, disc ? h('s.pb-old', { 'aria-label': t('oldPrice') }, money(g.price)) : null, h('b.pb-amt', {}, main(f.price), from)));
    box.append(h('p.pb-sub', {}, f.kind === 'one_time' ? t('oneTimeShort') : t('devFee')));
    if (f.kind === 'dev_maintenance' && f.maintenance != null) box.append(h('p.pb-sub', {}, t('plusMaintenance', money(f.maintenance))));
  } else {
    box.append(h('div.pb-main', {}, disc ? h('s.pb-old', { 'aria-label': t('oldPrice') }, money(g.monthly)) : null, h('b.pb-amt', {}, main(f.monthly), from, h('span.pb-per', {}, ' ' + t('perMonth')))));
    const bits = [];
    if (f.months) bits.push(t('monthsN', f.months));
    if (f.initial) bits.push(t('initialX', money(f.initial)));
    if (f.total != null && f.kind === 'installment') bits.push(t('totalPayableX', money(f.total) + (o.isFrom ? t('fromSuffix') : '')));
    if (f.kind === 'subscription' && !f.months) bits.push(t('ongoingMonthly'));
    if (bits.length) box.append(h('p.pb-sub', {}, bits.join(' · ')));
  }
  if (disc && !compact) box.append(discountLine(p, serverOffset));
  return box;
}
export function discountLine(p, serverOffset = 0) {
  const pr = p.promotion;
  const wrap = h('div.pb-disc' + (pr?.christmas ? '.pb-xmas' : ''));
  wrap.append(h('span.pb-pct', {}, `−${p.percent}%`), h('span', {}, t('savingX', money(p.saving)) + (p.final.kind === 'subscription' && p.final.total == null ? ' ' + t('perMonth') : '')));
  const name = pick(pr?.i18n, lang(), 'badge') || pick(pr?.i18n, lang(), 'name');
  if (name) wrap.append(h('span.pb-pname', {}, name));
  if (pr?.endsAt) wrap.append(pr.countdown ? countdown(pr.endsAt, serverOffset) : h('span.pb-until', {}, t('validUntil', fmtDate(pr.endsAt, { time: true }))));
  return wrap;
}

/** Live countdown to a real, configured end date. Shows nothing once it has passed. */
export function countdown(endsAt, serverOffset = 0) {
  const el = h('span.cd', { role: 'timer', 'aria-live': 'off' });
  const end = Date.parse(endsAt);
  const tick = () => {
    if (!el.isConnected && el._started) return clearInterval(timer);
    el._started = true;
    const ms = end - (Date.now() + serverOffset);
    if (ms <= 0) { el.textContent = t('offerEnded'); el.classList.add('cd-done'); clearInterval(timer); return; }
    const d = Math.floor(ms / 86400000), hh = Math.floor(ms / 3600000) % 24, mm = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60;
    el.textContent = t('endsIn') + ' ' + (d ? `${d}${t('dShort')} ` : '') + `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    el.setAttribute('aria-label', t('validUntil', fmtDate(endsAt, { time: true })));
  };
  const timer = setInterval(tick, 1000);
  tick();
  return el;
}

/** Browser-window and phone frames around real screenshots (device mockups). */
export function deviceFrame(media, { kind = 'browser', alt = '', eager = false, url = '' } = {}) {
  const img = media ? h('img', { src: media.thumb && !eager ? media.thumb : media.url, alt: media.alt?.[lang()] || media.alt?.hy || alt, loading: eager ? 'eager' : 'lazy', decoding: 'async', width: media.width || null, height: media.height || null }) : null;
  if (kind === 'phone') return h('div.dv-phone', {}, h('div.dv-screen', {}, img || h('div.dv-empty')));
  if (kind === 'plain') return h('div.dv-plain', {}, img || h('div.dv-empty'));
  let host = '';
  try { host = url ? new URL(url).host.replace(/^www\./, '') : ''; } catch { host = ''; }
  return h('div.dv-browser', {}, h('div.dv-bar', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), host ? h('span.dv-url', {}, host) : null), h('div.dv-screen', {}, img || h('div.dv-empty')));
}
/** Alt text helper: media.alt is {hy, en}. */
export const altOf = (m) => (m?.alt?.[lang()] || m?.alt?.hy || '');

export function newKey() {
  const a = new Uint8Array(18); crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const scrollTop = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
/** replaceChildren that skips null/false (replaceChildren would insert the text "null"). */
export const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ''));
