// /order (4-step request form + confirmation), /order/track (guest tracking with a signed link or order number +
// phone + email) and /order/terms (order terms and privacy notice). Prices shown here come from /api/pricing/quote;
// the order endpoint recomputes everything on the server, so nothing the browser sends is trusted.
import './sales.css';
import { put, h, t, api, lang, onLang, initLang, pick, pickList, fmtDate, money, priceText, optLabel, track, icon, newKey, scrollTop } from './core.js';
import { ORDER_STATUSES, ORDER_STATUS_LABEL, CONTACT_METHODS, CONTACT_LABEL, OPTION_KIND_LABEL, ORDER_LIMITS } from '../../shared/sales.js';
import { startChristmas } from '../christmas/boot.js';
import { mountChrome } from './chrome.js';

const view = document.getElementById('view');
const DRAFT_KEY = 'mg-order-draft';
let P = null; // /api/pricing
let rerender = () => {};

// ---------------------------------------------------------------- order form
const st = {
  step: 1, catId: null, serviceId: null, optionId: null, addons: new Set(), promoCode: '', quote: null, quoteErr: '', files: [],
  project: { businessName: '', businessActivity: '', description: '', existingWebsite: '', preferredDate: '', requirements: '' },
  customer: { firstName: '', lastName: '', phone: '', email: '', contactMethod: 'phone' },
  accept: false, errors: {}, busy: false, key: newKey(), loaded: Date.now(), done: null,
};
const saveDraft = () => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ catId: st.catId, serviceId: st.serviceId, optionId: st.optionId, addons: [...st.addons], promoCode: st.promoCode, project: st.project, customer: st.customer, key: st.key })); } catch { /* ignore */ } };
const loadDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } };

const svc = (id) => P.services.find((s) => s.id === id);
const nm = (s) => pick(s.i18n, lang(), 'name');
const mainServices = () => P.services;
const addonsFor = (s) => (s ? P.services.filter((a) => a.isAddon && a.id !== s.id && (!s.addonIds?.length || s.addonIds.includes(a.id))) : []);

function field(label, input, err, hint) {
  const id = input.id || (input.id = 'f-' + Math.random().toString(36).slice(2, 8));
  if (err) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', id + '-e'); }
  return h('div.fld' + (err ? '.has-err' : ''), {}, h('label', { for: id }, label), input, hint ? h('small.hint', {}, hint) : null, err ? h('p.ferr', { id: id + '-e' }, err) : null);
}
const bind = (obj, k, el, after) => { el.value = obj[k] ?? ''; el.addEventListener('input', () => { obj[k] = el.value; saveDraft(); after?.(); }); return el; };

function stepper() {
  const steps = [t('stepService'), t('stepProject'), t('stepContact'), t('stepConfirm')];
  return h('ol.stepper', { 'aria-label': t('orderSteps') }, steps.map((s, i) => h('li', { class: i + 1 === st.step ? 'cur' : i + 1 < st.step ? 'ok' : null, 'aria-current': i + 1 === st.step ? 'step' : null }, h('span.sn', {}, i + 1 < st.step ? icon('check') : String(i + 1)), h('span.sl', {}, s))));
}

async function requote() {
  if (!st.serviceId) { st.quote = null; return; }
  try {
    st.quote = await api('/api/pricing/quote', { method: 'POST', body: { items: [{ serviceId: st.serviceId, optionId: st.optionId }], addons: [...st.addons].map((id) => ({ serviceId: id, optionId: null })), promoCode: st.promoCode } });
    st.quoteErr = '';
  } catch (e) { st.quote = null; st.quoteErr = e.message; }
}

function step1() {
  const L = lang();
  const cats = P.categories.filter((c) => mainServices().some((s) => s.categoryId === c.id));
  if (!st.catId || !cats.some((c) => c.id === st.catId)) st.catId = svc(st.serviceId)?.categoryId || cats[0]?.id;
  const list = mainServices().filter((s) => s.categoryId === st.catId);
  const s = svc(st.serviceId);
  const pickService = (x) => { st.serviceId = x.id; const o = x.options.find((v) => v.isDefault) || x.options[0]; st.optionId = o?.id ?? null; st.addons = new Set([...st.addons].filter((id) => addonsFor(x).some((a) => a.id === id))); saveDraft(); rerender(); };
  return h('div.step', {},
    h('h2', {}, t('chooseService')),
    h('div.fld', {}, h('span.lbl', { id: 'cat-l' }, t('serviceCategory')), h('div.chips', { role: 'radiogroup', 'aria-labelledby': 'cat-l' }, cats.map((c) => h('button.chip', { type: 'button', role: 'radio', 'aria-checked': String(c.id === st.catId), onclick: () => { st.catId = c.id; rerender(); } }, pick(c.i18n, L, 'name'))))),
    h('div.fld' + (st.errors.items ? '.has-err' : ''), {}, h('span.lbl', { id: 'svc-l' }, t('serviceOrPackage')),
      h('div.opt-grid', { role: 'radiogroup', 'aria-labelledby': 'svc-l' }, list.map((x) => {
        const o = x.options.find((v) => v.isDefault) || x.options[0];
        return h('button.opt' + (x.id === st.serviceId ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(x.id === st.serviceId), onclick: () => pickService(x) },
          h('b', {}, nm(x)), h('span', {}, priceText(x, o)), x.popular ? h('em.bdg.bdg-pop', {}, pick(x.i18n, L, 'badge') || t('popular')) : null);
      })), st.errors.items ? h('p.ferr', {}, st.errors.items) : null),
    s && s.options.length && !['contract', 'hidden', 'quote'].includes(s.priceMode) ? h('div.fld', {}, h('span.lbl', { id: 'po-l' }, t('paymentOption')),
      h('div.opt-grid.opt-pay', { role: 'radiogroup', 'aria-labelledby': 'po-l' }, s.options.map((o) => h('button.opt' + (o.id === st.optionId ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(o.id === st.optionId), onclick: () => { st.optionId = o.id; saveDraft(); rerender(); } },
        h('b', {}, optLabel(o)), h('span', {}, priceText(s, o)), o.pricing?.saving ? h('em.bdg.bdg-off', {}, `−${o.pricing.percent}%`) : null, pick(o.i18n, L, 'note') ? h('small', {}, pick(o.i18n, L, 'note')) : null)))) : null,
    s && ['contract', 'hidden', 'quote'].includes(s.priceMode) ? h('p.note', {}, t('quoteHint')) : null,
    s && addonsFor(s).length ? h('div.fld', {}, h('span.lbl', {}, t('addons')), h('div.chk-list', {}, addonsFor(s).map((a) => h('label.chk', {},
      h('input', { type: 'checkbox', checked: st.addons.has(a.id), onchange: (e) => { e.target.checked ? st.addons.add(a.id) : st.addons.delete(a.id); saveDraft(); } }),
      h('span', {}, nm(a)), h('b', {}, priceText(a, a.options.find((o) => o.isDefault) || a.options[0])))))) : null,
    s ? pickList(s.i18n, L, 'features').length ? h('div.inc', {}, h('span.lbl', {}, t('included')), h('ul.pr-feats', {}, pickList(s.i18n, L, 'features').map((f) => h('li', {}, icon('check'), f)))) : null : null);
}

function step2() {
  const p = st.project, e = st.errors;
  const fileIn = h('input', { type: 'file', multiple: true, accept: '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.zip', onchange: (ev) => {
    const max = ORDER_LIMITS.attachmentMb * 1048576;
    for (const f of ev.target.files) { if (st.files.length >= ORDER_LIMITS.attachments) break; if (f.size > max) { alert(t('fileTooBig', f.name, ORDER_LIMITS.attachmentMb)); continue; } st.files.push(f); }
    ev.target.value = ''; rerender();
  } });
  return h('div.step', {},
    h('h2', {}, t('projectInfo')),
    h('div.f2', {},
      field(t('businessName') + ' *', bind(p, 'businessName', h('input', { maxlength: 120, autocomplete: 'organization', required: true })), e.businessName),
      field(t('businessActivity'), bind(p, 'businessActivity', h('input', { maxlength: 200 })), e.businessActivity)),
    field(t('projectDescription'), bind(p, 'description', h('textarea', { maxlength: 4000, rows: 5, 'data-t-attr': 'placeholder:projectDescriptionPh', placeholder: t('projectDescriptionPh') })), e.description),
    h('div.f2', {},
      field(t('existingWebsite'), bind(p, 'existingWebsite', h('input', { maxlength: 300, inputmode: 'url', placeholder: 'https://' })), e.existingWebsite),
      field(t('preferredDate'), bind(p, 'preferredDate', h('input', { type: 'date', min: new Date().toISOString().slice(0, 10) })), e.preferredDate)),
    field(t('requirements'), bind(p, 'requirements', h('textarea', { maxlength: 3000, rows: 3 })), e.requirements),
    h('div.fld', {}, h('span.lbl', {}, t('attachments')), h('label.drop', {}, fileIn, icon('layers'), h('span', {}, t('attachHint', ORDER_LIMITS.attachments, ORDER_LIMITS.attachmentMb))),
      st.files.length ? h('ul.files', {}, st.files.map((f, i) => h('li', {}, h('span', {}, f.name), h('small', {}, (f.size / 1048576).toFixed(1) + ' MB'), h('button', { type: 'button', 'aria-label': t('remove') + ': ' + f.name, onclick: () => { st.files.splice(i, 1); rerender(); } }, '×')))) : null,
      h('small.hint', {}, t('attachAfter'))));
}

function step3() {
  const c = st.customer, e = st.errors;
  return h('div.step', {},
    h('h2', {}, t('contactInfo')),
    h('div.f2', {},
      field(t('firstName') + ' *', bind(c, 'firstName', h('input', { maxlength: 60, autocomplete: 'given-name' })), e.firstName),
      field(t('lastName') + ' *', bind(c, 'lastName', h('input', { maxlength: 60, autocomplete: 'family-name' })), e.lastName)),
    h('div.f2', {},
      field(t('phone') + ' *', bind(c, 'phone', h('input', { type: 'tel', maxlength: 25, autocomplete: 'tel', placeholder: '+374 77 123456' })), e.phone),
      field(t('email') + ' *', bind(c, 'email', h('input', { type: 'email', maxlength: 254, autocomplete: 'email', placeholder: 'name@company.am' })), e.email)),
    h('div.fld', {}, h('span.lbl', { id: 'cm-l' }, t('contactMethod')), h('div.chips', { role: 'radiogroup', 'aria-labelledby': 'cm-l' }, CONTACT_METHODS.map((m) => h('button.chip', { type: 'button', role: 'radio', 'aria-checked': String(c.contactMethod === m), onclick: () => { c.contactMethod = m; saveDraft(); rerender(); } }, CONTACT_LABEL[lang()][m])))));
}

function summaryLines(lines, totals) {
  const L = lang();
  return h('div.sum', {},
    lines.map((l) => h('div.sum-line', {},
      h('div.sum-h', {}, h('b', {}, l.name[L] || l.name.hy), h('span.muted', {}, l.role === 'addon' ? t('addonWord') : l.category[L] || l.category.hy)),
      l.quote ? h('p.muted', {}, t('onRequest')) : h('dl.sum-dl', {},
        h('dt', {}, t('paymentOption')), h('dd', {}, (pick(l.optionLabel, L, 'label') || OPTION_KIND_LABEL[L][l.optionKind]) + (l.months ? ` · ${t('monthsN', l.months)}` : '')),
        ...amountRows(l)),
      l.promotion ? h('p.sum-promo', {}, `−${l.percent}% · ${pick(l.promotion.i18n, L, 'name')} · ${t('savingX', money(l.saving))}`) : null)),
    totals ? h('dl.sum-tot', {},
      totals.original != null && totals.discount ? [h('dt', {}, t('originalPrice')), h('dd', {}, h('s', {}, money(totals.original)))] : null,
      totals.discount ? [h('dt', {}, t('appliedDiscount')), h('dd', {}, '−' + money(totals.discount))] : null,
      totals.total != null ? [h('dt', {}, t('estimatedTotal')), h('dd', {}, h('b', {}, money(totals.total)))] : null,
      totals.monthly != null ? [h('dt', {}, t('monthlyPay')), h('dd', {}, money(totals.monthly) + ' ' + t('perMonth'))] : null,
      totals.quoteRequested ? [h('dt', {}, t('quoteWord')), h('dd', {}, t('quoteHint'))] : null) : null);
}
function amountRows(l) {
  const f = l.final, g = l.original, from = l.isFrom ? t('fromSuffix') : '';
  const row = (label, v, old) => (v == null ? [] : [h('dt', {}, label), h('dd', {}, old != null && old !== v ? [h('s', {}, money(old)), ' '] : null, money(v) + from)]);
  if (f.kind === 'one_time') return row(t('totalPrice'), f.price, g.price);
  if (f.kind === 'dev_maintenance') return [...row(t('devFee'), f.price, g.price), ...row(t('maintFee'), f.maintenance, g.maintenance)];
  return [...(f.initial ? row(t('initialPay'), f.initial, g.initial) : []), ...row(t('monthlyPay'), f.monthly, g.monthly), ...(f.kind === 'installment' && f.total != null ? row(t('totalPayable'), f.total, g.total) : [])];
}

function step4() {
  const q = st.quote, c = st.customer, p = st.project;
  const promo = h('input', { maxlength: 40, value: st.promoCode, placeholder: t('promoCode'), 'aria-label': t('promoCode'), autocapitalize: 'characters' });
  const codeMsg = q?.code ? h('p.' + (q.code.status === 'applied' ? 'okmsg' : 'ferr'), { role: 'status' }, t('code_' + q.code.status)) : null;
  return h('div.step', {},
    h('h2', {}, t('orderSummary')),
    q ? summaryLines(q.lines, q.totals) : h('p.ferr', {}, st.quoteErr || t('loadError')),
    h('form.promo', { onsubmit: async (e) => { e.preventDefault(); st.promoCode = promo.value.trim().toUpperCase(); saveDraft(); await requote(); rerender(); } }, promo, h('button.btn.sm', { type: 'submit' }, t('apply')), codeMsg),
    h('dl.sum-dl.sum-contact', {},
      h('dt', {}, t('businessName')), h('dd', {}, p.businessName),
      h('dt', {}, t('contactPerson')), h('dd', {}, `${c.firstName} ${c.lastName}`),
      h('dt', {}, t('phone')), h('dd', {}, c.phone), h('dt', {}, t('email')), h('dd', {}, c.email),
      h('dt', {}, t('contactMethod')), h('dd', {}, CONTACT_LABEL[lang()][c.contactMethod]),
      st.files.length ? [h('dt', {}, t('attachments')), h('dd', {}, st.files.map((f) => f.name).join(', '))] : null),
    h('p.note', {}, t('notContract')),
    h('label.chk.accept' + (st.errors.acceptTerms ? '.has-err' : ''), {}, h('input', { type: 'checkbox', checked: st.accept, onchange: (e) => { st.accept = e.target.checked; } }),
      h('span', {}, t('acceptPre'), h('a', { href: '/order/terms', target: '_blank', rel: 'noopener' }, t('acceptLink')), t('acceptPost'))),
    st.errors.acceptTerms ? h('p.ferr', {}, st.errors.acceptTerms) : null);
}

function validateStep(n) {
  const e = {};
  if (n === 1 && !st.serviceId) e.items = t('chooseServiceErr');
  if (n === 2 && !st.project.businessName.trim()) e.businessName = t('required');
  if (n === 3) {
    if (st.customer.firstName.trim().length < 2) e.firstName = t('required');
    if (st.customer.lastName.trim().length < 2) e.lastName = t('required');
    if (!/^[+\d\s().-]{7,25}$/.test(st.customer.phone.trim())) e.phone = t('phoneErr');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(st.customer.email.trim())) e.email = t('emailErr');
  }
  if (n === 4 && !st.accept) e.acceptTerms = t('acceptErr');
  st.errors = e;
  return !Object.keys(e).length;
}
const STEP_OF = { items: 1, addons: 1, businessName: 2, businessActivity: 2, description: 2, existingWebsite: 2, preferredDate: 2, requirements: 2, firstName: 3, lastName: 3, phone: 3, email: 3, promoCode: 4, acceptTerms: 4 };

async function submit(status) {
  if (st.busy || !validateStep(4)) return rerender();
  st.busy = true; status.textContent = t('sending');
  try {
    const d = await api('/api/orders', { method: 'POST', headers: { 'Idempotency-Key': st.key }, body: {
      items: [{ serviceId: st.serviceId, optionId: st.optionId }], addons: [...st.addons].map((id) => ({ serviceId: id, optionId: null })),
      customer: st.customer, project: st.project, promoCode: st.promoCode, lang: lang(), acceptTerms: true, website: '', ts: st.loaded } });
    st.done = { ...d, uploads: st.files.map((f) => ({ file: f, state: 'wait' })) };
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    renderDone();
    uploadAll();
  } catch (e) {
    st.busy = false;
    if (e.fields) { st.errors = e.fields; const first = Object.keys(e.fields).map((k) => STEP_OF[k] || 4).sort()[0]; st.step = first; rerender(); scrollTop(); }
    else { status.textContent = e.message; status.classList.add('ferr'); if (e.code === 'offer_changed') { await requote(); rerender(); } }
  }
}

async function uploadAll() {
  for (const u of st.done.uploads) {
    u.state = 'up'; renderDone();
    try {
      const r = await fetch('/api/orders/attachments', { method: 'POST', headers: { 'X-Order-Token': st.done.token, 'X-File-Name': encodeURIComponent(u.file.name), 'Content-Type': u.file.type || 'application/octet-stream' }, body: u.file });
      if (!r.ok) { let d = null; try { d = await r.json(); } catch { /* none */ } throw new Error(d?.error?.message || t('serverError')); }
      u.state = 'ok';
    } catch (e) { u.state = 'err'; u.msg = e.message; }
    renderDone();
  }
}

function renderDone() {
  const d = st.done;
  const link = `${location.origin}/order/track#t=${d.token}`;
  const copyBtn = h('button.btn.sm', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(link); copyBtn.textContent = t('copied'); } catch { /* ignore */ } } }, t('copyLink'));
  put(view, h('section.s-hero.done', {}, h('div.wrap.narrow', {},
    h('div.done-ic', { 'aria-hidden': 'true' }, icon('check')),
    h('span.tag', {}, t('requestReceived')),
    h('h1', {}, t('thanks')),
    h('p.s-lead', {}, t('orderNoIs'), ' ', h('b.ono', {}, d.orderNo)),
    h('p', {}, t('nextSteps')),
    h('p.note', {}, t('notContract')),
    d.uploads.length ? h('ul.files', {}, d.uploads.map((u) => h('li', {}, h('span', {}, u.file.name), h('small', { class: u.state === 'err' ? 'ferr' : null }, t('up_' + u.state) + (u.msg ? ': ' + u.msg : ''))))) : null,
    h('div.track-box', {}, h('p', {}, t('trackSave')), h('code.lnk-code', {}, link), h('div.cta-row', {}, h('a.btn.p', { href: '/order/track#t=' + d.token }, t('trackOrder'), icon('arrow')), copyBtn)),
    h('div.cta-row', {}, h('a.btn', { href: '/portfolio' }, t('viewPortfolio')), h('a.btn', { href: '/' }, t('home'))))));
  document.title = t('thanks') + ' — MAGICAL';
}

function renderForm() {
  if (st.done) return renderDone();
  const body = st.step === 1 ? step1() : st.step === 2 ? step2() : st.step === 3 ? step3() : step4();
  const status = h('p.f-status', { role: 'status', 'aria-live': 'polite' });
  const back = st.step > 1 ? h('button.btn', { type: 'button', onclick: () => { st.step--; st.errors = {}; rerender(); scrollTop(); } }, '← ' + t('back')) : h('span');
  const next = st.step < 4
    ? h('button.btn.p', { type: 'button', onclick: async () => { if (!validateStep(st.step)) { rerender(); view.querySelector('[aria-invalid=true],.has-err input')?.focus(); return; } st.step++; if (st.step === 4) await requote(); rerender(); scrollTop(); } }, t('continue'), icon('arrow'))
    : h('button.btn.p', { type: 'button', disabled: !st.quote || st.busy, onclick: () => submit(status) }, t('submitOrder'), icon('arrow'));
  const s = svc(st.serviceId);
  put(view, 
    h('section.s-hero.or-hero', {}, h('div.wrap', {}, h('span.tag', {}, t('orderTag')), h('h1', {}, t('orderTitle')), h('p.s-lead', {}, t('orderLead')))),
    h('section.or-body', {}, h('div.wrap.or-grid', {},
      h('div.or-main', {}, stepper(), body, h('div.or-nav', {}, back, next), status),
      h('aside.or-side', { 'aria-label': t('yourChoice') }, s ? h('div.side-card', {}, h('span.lbl', {}, t('yourChoice')), h('b.side-n', {}, nm(s)),
        h('p', {}, priceText(s, s.options.find((o) => o.id === st.optionId))), st.addons.size ? h('p.muted', {}, t('addons') + ': ' + [...st.addons].map((id) => nm(svc(id))).join(', ')) : null)
        : h('div.side-card', {}, h('p.muted', {}, t('sideHint'))), h('div.side-card', {}, h('p', {}, t('noPaymentNow')), h('a.lnk', { href: '/order/track' }, t('trackOrder')))))));
  document.title = t('orderTitle') + ' — MAGICAL';
}

async function bootOrder() {
  document.body.dataset.page = 'order';
  put(view, h('div.ld', {}, h('span.spin', { 'aria-label': t('loading') })));
  try { P = await api('/api/pricing'); } catch (e) { put(view, h('section.s-hero', {}, h('div.wrap', {}, h('h1', {}, t('loadError')), h('p.s-lead', {}, e.message)))); return; }
  const d = loadDraft();
  if (d) { Object.assign(st.project, d.project || {}); Object.assign(st.customer, d.customer || {}); st.serviceId = d.serviceId; st.optionId = d.optionId; st.addons = new Set(d.addons || []); st.promoCode = d.promoCode || ''; st.catId = d.catId; if (d.key) st.key = d.key; }
  const q = new URLSearchParams(location.search);
  const want = q.get('service') && P.services.find((s) => s.slug === q.get('service'));
  if (want) { st.serviceId = want.id; st.catId = want.categoryId; const o = want.options.find((x) => String(x.id) === q.get('option')) || want.options.find((x) => x.isDefault) || want.options[0]; st.optionId = o?.id ?? null; }
  if (st.serviceId && !svc(st.serviceId)) { st.serviceId = null; st.optionId = null; }
  if (q.get('quote') === '1' && !st.project.requirements) st.project.requirements = '';
  rerender = renderForm;
  renderForm();
  track('order');
}

// ---------------------------------------------------------------- tracking
let T = { token: '', order: null };
function lookupForm(msg) {
  const no = h('input', { maxlength: 9, autocomplete: 'off', placeholder: 'MG-XXXXXX', autocapitalize: 'characters' });
  const ph = h('input', { type: 'tel', autocomplete: 'tel', maxlength: 25 });
  const em = h('input', { type: 'email', autocomplete: 'email', maxlength: 254 });
  const err = h('p.ferr', { role: 'alert' }, msg || '');
  const go = h('button.btn.p', { type: 'submit' }, t('findOrder'));
  return h('section.s-hero', {}, h('div.wrap.narrow', {},
    h('span.tag', {}, t('trackTag')), h('h1', {}, t('trackOrder')), h('p.s-lead', {}, t('trackLead')),
    h('form.card-form', { onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true; err.textContent = '';
      try { const d = await api('/api/orders/lookup', { method: 'POST', body: { orderNo: no.value.trim().toUpperCase(), phone: ph.value, email: em.value } }); history.replaceState(null, '', '/order/track#t=' + d.token); bootTrack(); }
      catch (x) { err.textContent = x.status === 429 ? t('tooMany') : x.message; }
      finally { go.disabled = false; }
    } }, field(t('orderNumber'), no), field(t('phone'), ph), field(t('email'), em), err, go)));
}
async function bootTrack() {
  document.body.dataset.page = 'track';
  T.token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
  if (!T.token) { put(view, lookupForm()); rerender = () => put(view, lookupForm()); return; }
  put(view, h('div.ld', {}, h('span.spin', { 'aria-label': t('loading') })));
  try { T.order = (await api('/api/orders/track', { headers: { 'X-Order-Token': T.token } })).order; }
  catch (e) { put(view, lookupForm(e.message)); return; }
  rerender = renderTrack;
  renderTrack();
}
function renderTrack() {
  const o = T.order, L = lang();
  const flow = ORDER_STATUSES.filter((s) => s !== 'cancelled');
  const idx = flow.indexOf(o.status);
  const dl = (a) => fetch('/api/orders/attachments/' + a.id, { headers: { 'X-Order-Token': T.token } }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (!b) return; const u = URL.createObjectURL(b); const x = h('a', { href: u, download: a.name }); document.body.append(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); });
  put(view, h('section.s-hero.trk', {}, h('div.wrap', {},
    h('span.tag', {}, t('orderWord') + ' ' + o.orderNo),
    h('h1', {}, ORDER_STATUS_LABEL[L][o.status]),
    h('p.s-lead', {}, t('submittedOn', fmtDate(o.createdAt, { time: true }))),
    o.status === 'cancelled' ? h('p.note', {}, t('cancelledNote')) : h('ol.trk-flow', {}, flow.map((s, i) => h('li', { class: i < idx ? 'ok' : i === idx ? 'cur' : null }, h('span.sn', {}, i < idx ? icon('check') : String(i + 1)), h('span.sl', {}, ORDER_STATUS_LABEL[L][s])))),
    o.progress != null ? h('div.prog', {}, h('span.lbl', {}, t('progress') + ` ${o.progress}%`), h('div.bar', { role: 'progressbar', 'aria-valuenow': o.progress, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: o.progress + '%' } }))) : null)),
  h('section.or-body', {}, h('div.wrap.or-grid', {},
    h('div.or-main', {},
      h('h2', {}, t('orderedServices')), summaryLines(o.lines, o.totals), h('p.muted.small', {}, t('snapshotNote')),
      o.agreed ? h('div.agreed', {}, h('h2', {}, t('agreedTerms')), h('dl.sum-tot', {},
        o.agreed.total != null ? [h('dt', {}, t('agreedPrice')), h('dd', {}, h('b', {}, money(o.agreed.total)))] : null,
        o.agreed.discount ? [h('dt', {}, t('individualDiscount')), h('dd', {}, '−' + money(o.agreed.discount))] : null,
        o.agreed.initial != null ? [h('dt', {}, t('initialPay')), h('dd', {}, money(o.agreed.initial))] : null,
        o.agreed.monthly != null ? [h('dt', {}, t('monthlyPay')), h('dd', {}, money(o.agreed.monthly) + ' ' + t('perMonth'))] : null,
        o.agreed.months ? [h('dt', {}, t('contractDuration')), h('dd', {}, t('monthsN', o.agreed.months))] : null)) : null,
      o.quoteText ? h('div.agreed', {}, h('h2', {}, t('offerFromUs')), o.quoteText.split(/\n+/).map((p) => h('p', {}, p))) : null,
      o.payments.length ? h('div', {}, h('h2', {}, t('paymentSchedule')), h('div.tbl-wrap', {}, h('table.ptable', {}, h('thead', {}, h('tr', {}, h('th', {}, t('dueDate')), h('th', {}, t('description')), h('th', {}, t('amount')), h('th', {}, t('state')))),
        h('tbody', {}, o.payments.map((p) => h('tr', {}, h('td', {}, fmtDate(p.dueOn)), h('td', {}, p.label || '—'), h('td', {}, money(p.amount)), h('td', {}, p.paid ? h('span.ok', {}, t('paid')) : t('notPaid')))))))) : null),
    h('aside.or-side', {},
      h('div.side-card', {}, h('h3', {}, t('updates')), o.timeline.length ? h('ul.tl', {}, [...o.timeline].reverse().map((e) => h('li', {}, h('small', {}, fmtDate(e.createdAt, { time: true })),
        h('b', {}, e.type === 'created' ? t('evCreated') : e.type === 'status' ? ORDER_STATUS_LABEL[L][e.toStatus] : t('evMessage')), e.body ? h('p', {}, e.body) : null))) : h('p.muted', {}, t('noUpdates'))),
      o.attachments.length || o.canAttach ? h('div.side-card', {}, h('h3', {}, t('attachments')), h('ul.files', {}, o.attachments.map((a) => h('li', {}, h('button.lnk', { type: 'button', onclick: () => dl(a) }, a.name)))),
        o.canAttach ? h('label.btn.sm', {}, t('addFile'), h('input', { type: 'file', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; const r = await fetch('/api/orders/attachments', { method: 'POST', headers: { 'X-Order-Token': T.token, 'X-File-Name': encodeURIComponent(f.name), 'Content-Type': f.type || 'application/octet-stream' }, body: f }); if (!r.ok) { const d = await r.json().catch(() => null); alert(d?.error?.message || t('serverError')); } bootTrack(); } })) : null) : null,
      h('div.side-card', {}, h('p.muted', {}, t('trackPrivate')))))));
  document.title = `${o.orderNo} — MAGICAL`;
}

// ---------------------------------------------------------------- terms
async function bootTerms() {
  document.body.dataset.page = 'terms';
  try { P = await api('/api/pricing'); } catch { P = { settings: { i18n: {} } }; }
  rerender = () => {
    const tx = (k) => pick(P.settings.i18n, lang(), k);
    put(view, h('section.s-hero', {}, h('div.wrap.narrow.prose', {},
      h('h1', {}, t('termsTitle')),
      h('h2', {}, t('orderTerms')), (tx('orderTerms') || '').split(/\n+/).filter(Boolean).map((p) => h('p', {}, p)),
      h('h2', {}, t('privacy')), (tx('privacy') || '').split(/\n+/).filter(Boolean).map((p) => h('p', {}, p)),
      h('div.cta-row', {}, h('a.btn.p', { href: '/order' }, t('orderService'))))));
    document.title = t('termsTitle') + ' — MAGICAL';
  };
  rerender();
}

// ---------------------------------------------------------------- boot
mountChrome('order');
initLang();
onLang(() => rerender());
const path = location.pathname.replace(/\/+$/, '');
if (path === '/order/track') { bootTrack(); addEventListener('hashchange', bootTrack); }
else if (path === '/order/terms') bootTerms();
else bootOrder();
// the request form stays distraction-free: only the music player (if any) continues, no seasonal decoration
startChristmas(path === '/order' ? 'quiet' : 'inner');
