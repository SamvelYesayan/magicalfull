// Admin -> «Գնացուցակի կառավարում» (services, packages, payment options, scheduled price changes, price history,
// categories, comparison table, page texts) and «Զեղչեր և հատուկ առաջարկներ» (promotions + promo codes).
// API: /api/admin/pricing (server/sales/pricing.js). Prices are whole drams.
import { makeKit, AMD } from './admin-kit.js';
import { OPTION_KIND_LABEL, PROMO_STATUS_LABEL } from '../../shared/sales.js';

const STATUS = { draft: 'Սևագիր', published: 'Հրապարակված', archived: 'Արխիվացված' };
const MODES = [['fixed', 'Ֆիքսված գին'], ['from', '«-ից» (սկսած)'], ['contract', '«Պայմանագրային»'], ['hidden', 'Թաքցնել գինը'], ['quote', 'Միայն անհատական առաջարկ']];
const KINDS = Object.entries(OPTION_KIND_LABEL.hy);
const FIELD_LABEL = { price: 'Գին / մշակում', initial: 'Նախնական վճար', monthly: 'Ամսական վճար', maintenance: 'Ամսական սպասարկում', months: 'Ամիսներ' };

export async function viewPricing(box, k, { tab = 'services' } = {}) {
  const { h, api, modal, when } = k;
  const K = makeKit(k);
  let D = null, sub = tab;
  const note = h('p.msg'), body = h('div');
  const subs = [['services', 'Ծառայություններ և փաթեթներ'], ['categories', 'Կատեգորիաներ'], ['compare', 'Համեմատության աղյուսակ'], ['texts', 'Էջի տեքստեր և պայմաններ'], ['promos', 'Զեղչեր և հատուկ առաջարկներ']];
  const subTabs = h('div.subtabs', { role: 'tablist' });
  box.append(subTabs, note, body);
  const drawTabs = () => subTabs.replaceChildren(...subs.map(([key, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(key === sub), onclick: () => { sub = key; drawTabs(); draw(); } }, l)));

  async function load() { D = await api('/pricing'); draw(); }
  const catName = (id) => D.categories.find((c) => c.id === id)?.i18n?.hy?.name || '—';
  const optsOf = (sid) => D.options.filter((o) => o.serviceId === sid);
  const optText = (o) => {
    const f = o.isFrom ? '-ից' : '';
    if (o.kind === 'one_time') return `${AMD(o.price)}${f}`;
    if (o.kind === 'installment') return `${AMD(o.monthly)}${f}/ամիս × ${o.months}${o.initial ? ` + ${AMD(o.initial)} նախնական` : ''}`;
    if (o.kind === 'subscription') return `${AMD(o.monthly)}${f}/ամիս${o.months ? ` (նվազ. ${o.months} ամիս)` : ''}`;
    if (o.kind === 'dev_maintenance') return `${AMD(o.price)}${f} + ${AMD(o.maintenance)}/ամիս`;
    return 'Անհատական առաջարկ';
  };
  const fail = (e, root = box) => { if (e.message !== 'auth') K.showErrors(root, note, e); };

  function draw() {
    drawTabs();
    if (sub === 'services') return drawServices();
    if (sub === 'categories') return drawCategories();
    if (sub === 'compare') return drawCompare();
    if (sub === 'texts') return drawTexts();
    return drawPromos();
  }

  // ---------------------------------------------------------------- services
  function drawServices() {
    const ul = h('ul.slist', {}, D.services.filter((s) => s.status !== 'archived').map((s) => h('li.srow', { 'data-id': s.id },
      K.moveBtns(),
      h('div.sname', {}, h('b', {}, s.i18n?.hy?.name || s.slug, s.kind === 'package' ? h('em.kind', {}, ' փաթեթ') : null), h('small', {}, `${catName(s.categoryId)} · ${optsOf(s.id).filter((o) => o.active).map(optText).join(' | ') || 'վճարման տարբերակ չկա'}`)),
      h('span.st.' + s.status, {}, STATUS[s.status]), s.popular ? h('span.st.feat', {}, '★ Հանրաճանաչ') : null, s.featured ? h('span.st.home', {}, 'Ընտրված') : null, s.priceMode !== 'fixed' ? h('span.st', {}, MODES.find((x) => x[0] === s.priceMode)[1]) : null,
      h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: () => editService(s.id) }, 'Խմբագրել'),
        s.status !== 'published' ? h('button.btn.sm.p', { type: 'button', onclick: () => status(s, 'published') }, 'Հրապարակել') : h('button.btn.sm', { type: 'button', onclick: () => status(s, 'draft') }, 'Հանել'),
        h('button.btn.sm', { type: 'button', onclick: () => status(s, 'archived') }, 'Արխիվացնել')))));
    const archived = D.services.filter((s) => s.status === 'archived');
    body.replaceChildren(
      h('div.tools', {}, h('button.btn.p.sm', { type: 'button', onclick: () => editService(null) }, '+ Նոր ծառայություն / փաթեթ'), h('a.btn.sm', { href: '/pricing?preview=1', target: '_blank', rel: 'noopener' }, 'Նախադիտել գնացուցակը (ներառյալ սևագրերը)')),
      h('p.lead', {}, 'Քաշեք տողերը՝ կայքում ցուցադրման հերթականությունը փոխելու համար։ Գների բոլոր փոփոխությունները գրանցվում են գների պատմության մեջ։'), ul,
      archived.length ? h('details.arch', {}, h('summary', {}, `Արխիվ (${archived.length})`), h('ul.slist', {}, archived.map((s) => h('li.srow', {}, h('div.sname', {}, h('b', {}, s.i18n?.hy?.name || s.slug)),
        h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: () => status(s, 'draft') }, 'Վերականգնել որպես սևագիր'), h('button.btn.sm.danger', { type: 'button', onclick: () => delService(s) }, 'Ջնջել')))))) : null);
    K.sortable(ul, async (ids) => { try { await api('/pricing/services-order', { method: 'PUT', body: { ids: [...ids, ...archived.map((s) => s.id)] } }); K.ok(note, 'Հերթականությունը պահպանված է։'); await load(); } catch (e) { fail(e); } });
  }
  async function status(s, st) { try { await api(`/pricing/services/${s.id}/status`, { method: 'POST', body: { status: st } }); K.ok(note, `«${s.i18n?.hy?.name}»՝ ${STATUS[st]}։`); await load(); } catch (e) { fail(e); } }
  async function delService(s) { if (!confirm(`Ջնջե՞լ «${s.i18n?.hy?.name}»-ը։ Այս գործողությունը հնարավոր չէ հետարկել։`)) return; try { await api(`/pricing/services/${s.id}`, { method: 'DELETE' }); K.ok(note, 'Ջնջված է։'); await load(); } catch (e) { fail(e); } }

  function editService(id) {
    const s = id ? JSON.parse(JSON.stringify(D.services.find((x) => x.id === id))) : { slug: '', categoryId: D.categories[0]?.id, kind: 'service', priceMode: 'fixed', i18n: { hy: {}, en: {} }, compare: {}, addonIds: [], allowQuote: true };
    const n = h('p.msg'), optBox = h('div');
    const addons = D.services.filter((a) => a.isAddon && a.id !== id);
    const cmp = h('div.cmp-edit', {}, D.features.map((f) => {
      const v = s.compare?.[f.key];
      const st = { v: v === true ? 'yes' : v && typeof v === 'object' ? 'text' : 'no' };
      const txt = { hy: v?.hy || '', en: v?.en || '' };
      const apply = () => { s.compare[f.key] = st.v === 'yes' ? true : st.v === 'text' ? { ...txt } : false; if (st.v === 'no') delete s.compare[f.key]; };
      const ti = h('span.cmp-txt', { hidden: st.v !== 'text' }, h('input', { value: txt.hy, placeholder: 'Տեքստ (հայ.)', maxlength: 80, oninput: (e) => { txt.hy = e.target.value; apply(); } }), h('input', { value: txt.en, placeholder: 'Text (EN)', maxlength: 80, oninput: (e) => { txt.en = e.target.value; apply(); } }));
      return h('div.cmp-row', {}, h('span', {}, f.i18n?.hy?.label || f.key, f.active ? '' : ' (թաքցված)'), K.select(st, 'v', [['no', '— չկա'], ['yes', '✓ ներառված'], ['text', 'Տեքստ']], { onchange: (x) => { ti.hidden = x !== 'text'; apply(); } }), ti);
    }));
    const form = h('form.sform', { onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api(id ? `/pricing/services/${id}` : '/pricing/services', { method: id ? 'PUT' : 'POST', body: s });
        K.ok(n, 'Պահպանված է։'); await load();
        if (!id) { close(); editService(r.service.id); }
      } catch (x) { K.showErrors(form, n, x); }
    } },
      K.grid(K.row('Հասցե (slug) *', K.input(s, 'slug', { max: 80 }), 'Օգտագործվում է հղումներում՝ /pricing#slug, /order?service=slug'),
        K.row('Կատեգորիա *', K.select(s, 'categoryId', D.categories.map((c) => [c.id, c.i18n?.hy?.name || c.slug]), { num: true })),
        K.row('Տեսակ', K.select(s, 'kind', [['service', 'Ծառայություն'], ['package', 'Փաթեթ']])),
        K.row('Գնի ցուցադրում', K.select(s, 'priceMode', MODES))),
      h('div.cks', {}, K.check(s, 'popular', 'Հանրաճանաչ / առաջարկվող (badge)'), K.check(s, 'featured', 'Ընտրված փաթեթ'), K.check(s, 'showOnHome', 'Գլխավոր էջում'), K.check(s, 'isAddon', 'Լրացուցիչ ծառայություն (պատվերի ձևում)'), K.check(s, 'inComparison', 'Համեմատության աղյուսակում'), K.check(s, 'allowQuote', '«Ստանալ անհատական առաջարկ» կոճակ')),
      K.i18nTabs(s.i18n, [['name', 'Անվանում', { max: 120, required: true }], ['short', 'Կարճ նկարագրություն', { max: 300, rows: 2 }], ['description', 'Մանրամասն նկարագրություն', { max: 6000, rows: 5 }],
        ['features', 'Ներառված հնարավորություններ (մեկ տողում մեկը)', { list: true, rows: 5 }], ['free', 'Անվճար ներառված ծառայություններ (մեկ տողում մեկը)', { list: true, rows: 2 }],
        ['devDuration', 'Մշակման ժամկետ', { max: 80, placeholder: 'օր.՝ 4-6 շաբաթ' }], ['maintenance', 'Սպասարկման պայմաններ', { max: 400, rows: 2 }], ['contractNote', 'Պայմանագրային նշում', { max: 400, rows: 2 }],
        ['badge', 'Badge (օր.՝ «Առաջարկվող փաթեթ»)', { max: 40 }], ['promoBadge', 'Ակցիայի badge', { max: 40 }], ['seoTitle', 'SEO վերնագիր', { max: 70 }], ['seoDescription', 'SEO նկարագրություն', { max: 170, rows: 2 }]]),
      D.features.length ? h('details', {}, h('summary', {}, 'Համեմատության աղյուսակի արժեքներ'), cmp) : null,
      addons.length ? h('details', {}, h('summary', {}, 'Լրացուցիչ ծառայություններ, որոնք առաջարկվում են պատվերի ձևում (ոչինչ չընտրելու դեպքում՝ բոլորը)'), h('div.cks', {}, addons.map((a) => h('label.ck', {}, h('input', { type: 'checkbox', checked: s.addonIds.includes(a.id), onchange: (e) => { s.addonIds = e.target.checked ? [...s.addonIds, a.id] : s.addonIds.filter((x) => x !== a.id); } }), ' ', a.i18n?.hy?.name)))) : null,
      n, h('div.macts', {}, h('button.btn.p', { type: 'submit' }, 'Պահպանել'), id ? h('a.btn', { href: `/pricing?preview=1#${s.slug}`, target: '_blank', rel: 'noopener' }, 'Նախադիտել քարտը') : null, id ? h('button.btn', { type: 'button', onclick: () => history(id) }, 'Գների պատմություն') : null));
    const close = modal(id ? `Ծառայություն՝ ${s.i18n?.hy?.name || s.slug}` : 'Նոր ծառայություն կամ փաթեթ', h('div', {}, form, id ? optBox : h('p.lead', {}, 'Վճարման տարբերակներ ավելացնելու համար նախ պահպանեք ծառայությունը։')));
    document.querySelector('.modal .mcard')?.classList.add('wide');
    if (id) drawOptions(id, optBox);
  }

  function drawOptions(sid, box2) {
    const n = h('p.msg');
    const opts = optsOf(sid);
    const pend = D.schedules.filter((x) => opts.some((o) => o.id === x.optionId));
    const ul = h('ul.slist', {}, opts.map((o) => h('li.srow', { 'data-id': o.id }, K.moveBtns(),
      h('div.sname', {}, h('b', {}, o.i18n?.hy?.label || OPTION_KIND_LABEL.hy[o.kind], o.isDefault ? h('em.kind', {}, ' (լռելյայն)') : null, o.active ? null : h('em.kind', {}, ' (անջատված)')), h('small', {}, `${OPTION_KIND_LABEL.hy[o.kind]} · ${optText(o)}`)),
      h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: () => editOption(sid, o, box2) }, 'Խմբագրել'), h('button.btn.sm', { type: 'button', onclick: () => schedule(sid, o, box2) }, 'Պլանավորել գնի փոփոխություն'),
        h('button.btn.sm.danger', { type: 'button', onclick: async () => { if (!confirm('Ջնջե՞լ այս վճարման տարբերակը։')) return; try { await api(`/pricing/options/${o.id}`, { method: 'DELETE' }); await load(); drawOptions(sid, box2); } catch (e) { K.showErrors(box2, n, e); } } }, 'Ջնջել')))));
    box2.replaceChildren(h('h3.sub', {}, 'Վճարման տարբերակներ'), h('p.lead', {}, 'Յուրաքանչյուր ծառայության համար կարող եք միացնել տարբեր վճարման մոդելներ՝ միանվագ, ամսական վճարումներով (12, 24 կամ այլ ամիս, նախնական վճարով կամ առանց), ամսական բաժանորդագրություն, մշակում + սպասարկում, անհատական առաջարկ։'),
      h('button.btn.sm.p', { type: 'button', onclick: () => editOption(sid, null, box2) }, '+ Վճարման տարբերակ'), n, ul,
      pend.length ? h('div', {}, h('h3.sub', {}, 'Պլանավորված փոփոխություններ'), h('ul.slist', {}, pend.map((x) => h('li.srow', {}, h('div.sname', {}, h('b', {}, when(x.effectiveAt)), h('small', {}, Object.entries(x.changes).map(([f, v]) => `${FIELD_LABEL[f]}՝ ${f === 'months' ? v : AMD(v)}`).join(' · ') + (x.note ? ` · ${x.note}` : ''))),
        h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: async () => { try { await api(`/pricing/schedules/${x.id}`, { method: 'DELETE' }); await load(); drawOptions(sid, box2); } catch (e) { K.showErrors(box2, n, e); } } }, 'Չեղարկել')))))) : null);
    K.sortable(ul, async (ids) => { try { await api(`/pricing/services/${sid}/options-order`, { method: 'PUT', body: { ids } }); await load(); K.ok(n, 'Պահպանված է։'); } catch (e) { K.showErrors(box2, n, e); } });
  }
  function editOption(sid, o, box2) {
    const m = o ? JSON.parse(JSON.stringify(o)) : { kind: 'one_time', months: null, price: null, initial: null, monthly: null, maintenance: null, isFrom: false, isDefault: false, active: true, i18n: { hy: {}, en: {} } };
    const n = h('p.msg');
    const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(o ? `/pricing/options/${o.id}` : `/pricing/services/${sid}/options`, { method: o ? 'PUT' : 'POST', body: m }); await load(); drawOptions(sid, box2); close(); } catch (x) { K.showErrors(f, n, x); } } },
      K.row('Վճարման տեսակ', K.select(m, 'kind', KINDS)),
      K.grid(K.row('Գին կամ մշակման արժեք (֏)', K.input(m, 'price', { type: 'number', min: 0 }), 'Միանվագ վճարում կամ «մշակում + սպասարկում»'), K.row('Նախնական վճար (֏)', K.input(m, 'initial', { type: 'number', min: 0 })),
        K.row('Ամսական վճար (֏)', K.input(m, 'monthly', { type: 'number', min: 0 })), K.row('Պայմանագրի տևողություն (ամիս)', K.input(m, 'months', { type: 'number', min: 1 }), 'Ամսական վճարումների դեպքում պարտադիր է'),
        K.row('Ամսական սպասարկում (֏)', K.input(m, 'maintenance', { type: 'number', min: 0 }))),
      h('div.cks', {}, K.check(m, 'isFrom', 'Գները «-ից» են'), K.check(m, 'isDefault', 'Լռելյայն ընտրված'), K.check(m, 'active', 'Ակտիվ')),
      K.i18nTabs(m.i18n, [['label', 'Կոճակի անվանում (օր.՝ «24 ամիս»)', { max: 80 }], ['note', 'Սեփականության և ծառայության պայմաններ', { max: 400, rows: 2 }]]),
      h('p.lead', {}, 'Ընդհանուր վճարվող գումարը կայքում հաշվարկվում է ավտոմատ՝ նախնական վճար + ամսական վճար × ամիսներ։'), n, h('button.btn.p', { type: 'submit' }, 'Պահպանել'));
    const close = modal(o ? 'Վճարման տարբերակ' : 'Նոր վճարման տարբերակ', f, { small: true });
  }
  function schedule(sid, o, box2) {
    const m = { effectiveAt: null, note: '' }, ch = {};
    const n = h('p.msg');
    const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(`/pricing/options/${o.id}/schedules`, { method: 'POST', body: { effectiveAt: m.effectiveAt, note: m.note, changes: ch } }); await load(); drawOptions(sid, box2); close(); } catch (x) { K.showErrors(f, n, x); } } },
      h('p.lead', {}, `Ներկայիս արժեքները՝ ${optText(o)}։ Լրացրեք միայն այն դաշտերը, որոնք պետք է փոխվեն։`),
      K.row('Ուժի մեջ է մտնում *', K.dateTime(m, 'effectiveAt')),
      K.grid(...Object.entries(FIELD_LABEL).map(([key, l]) => K.row(l, K.input(ch, key, { type: 'number', min: 0, errKey: 'changes.' + key })))),
      K.row('Նշում', K.input(m, 'note', { max: 300 })), n, h('button.btn.p', { type: 'submit' }, 'Պլանավորել'));
    const close = modal('Գնի պլանավորված փոփոխություն', f, { small: true });
  }
  async function history(sid) {
    const d = await api(`/pricing/services/${sid}/history`);
    const SRC = { manual: 'Ձեռքով', schedule: 'Պլանավորված', import: 'Ներմուծում', delete: 'Ջնջում' };
    modal('Գների պատմություն', h('div', {}, h('div.tbl', {}, h('table', {}, h('thead', {}, h('tr', {}, ['Ամսաթիվ', 'Տարբերակ', 'Դաշտ', 'Նախկին', 'Նոր', 'Աղբյուր', 'Ով'].map((x) => h('th', {}, x)))),
      h('tbody', {}, d.history.map((r) => h('tr', {}, h('td', {}, when(r.createdAt)), h('td', {}, '#' + r.optionId), h('td', {}, FIELD_LABEL[r.field] || r.field), h('td', {}, r.field === 'months' ? (r.oldValue ?? '—') : AMD(r.oldValue)), h('td', {}, r.field === 'months' ? (r.newValue ?? '—') : AMD(r.newValue)), h('td', {}, SRC[r.source]), h('td', {}, r.adminName || '—')))))),
      d.history.length ? null : h('p.empty', {}, 'Փոփոխություններ չկան։')));
  }

  // ---------------------------------------------------------------- categories / comparison / texts
  function simpleList(items, label, sub2, onEdit, onDelete, orderPath) {
    const ul = h('ul.slist', {}, items.map((x) => h('li.srow', { 'data-id': x.id }, K.moveBtns(), h('div.sname', {}, h('b', {}, label(x)), h('small', {}, sub2(x))),
      h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: () => onEdit(x) }, 'Խմբագրել'), h('button.btn.sm.danger', { type: 'button', onclick: () => onDelete(x) }, 'Ջնջել')))));
    K.sortable(ul, async (ids) => { try { await api(orderPath, { method: 'PUT', body: { ids } }); K.ok(note, 'Հերթականությունը պահպանված է։'); await load(); } catch (e) { fail(e); } });
    return ul;
  }
  function drawCategories() {
    const edit = (c) => {
      const m = c ? JSON.parse(JSON.stringify(c)) : { slug: '', i18n: { hy: {}, en: {} }, active: true };
      const n = h('p.msg');
      const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(c ? `/pricing/categories/${c.id}` : '/pricing/categories', { method: c ? 'PUT' : 'POST', body: m }); await load(); close(); } catch (x) { K.showErrors(f, n, x); } } },
        K.row('Հասցե (slug) *', K.input(m, 'slug', { max: 60 })), K.i18nTabs(m.i18n, [['name', 'Անվանում', { max: 80, required: true }], ['description', 'Նկարագրություն', { max: 400, rows: 2 }]]), K.check(m, 'active', 'Ակտիվ'), n, h('button.btn.p', { type: 'submit' }, 'Պահպանել'));
      const close = modal(c ? 'Կատեգորիա' : 'Նոր կատեգորիա', f, { small: true });
    };
    body.replaceChildren(h('div.tools', {}, h('button.btn.p.sm', { type: 'button', onclick: () => edit(null) }, '+ Նոր կատեգորիա')),
      simpleList(D.categories, (c) => c.i18n?.hy?.name || c.slug, (c) => `${c.i18n?.en?.name || ''} · ${D.services.filter((s) => s.categoryId === c.id).length} ծառայություն${c.active ? '' : ' · անջատված'}`, edit,
        async (c) => { if (!confirm('Ջնջե՞լ կատեգորիան։')) return; try { await api(`/pricing/categories/${c.id}`, { method: 'DELETE' }); await load(); } catch (e) { fail(e); } }, '/pricing/categories-order'));
  }
  function drawCompare() {
    const cfg = { compareRows: { price: true, payment: true, months: true, devDuration: true, maintenance: true, free: true, ...(D.settings.config?.compareRows || {}) } };
    const edit = (f0) => {
      const m = f0 ? JSON.parse(JSON.stringify(f0)) : { key: '', i18n: { hy: {}, en: {} }, active: true };
      const n = h('p.msg');
      const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(f0 ? `/pricing/features/${f0.id}` : '/pricing/features', { method: f0 ? 'PUT' : 'POST', body: m }); await load(); close(); } catch (x) { K.showErrors(f, n, x); } } },
        K.row('Բանալի (key) *', K.input(m, 'key', { max: 40, placeholder: 'hosting' })), K.i18nTabs(m.i18n, [['label', 'Անվանում', { max: 80, required: true }]]), K.check(m, 'active', 'Ցուցադրել աղյուսակում'), n, h('button.btn.p', { type: 'submit' }, 'Պահպանել'));
      const close = modal(f0 ? 'Համեմատության տող' : 'Նոր տող', f, { small: true });
    };
    const rowsBox = h('div.cks', {}, [['price', 'Արժեք'], ['payment', 'Վճարման տարբերակներ'], ['months', 'Պայմանագրի տևողություն'], ['devDuration', 'Մշակման ժամկետ'], ['maintenance', 'Սպասարկում'], ['free', 'Անվճար ներառված']].map(([key, l]) => K.check(cfg.compareRows, key, l)));
    body.replaceChildren(
      h('p.lead', {}, 'Աղյուսակի սյունակները այն ծառայություններն են, որոնց համար նշված է «Համեմատության աղյուսակում»։ Յուրաքանչյուր ծառայության արժեքը տվյալ տողի համար նշվում է ծառայության խմբագրման պատուհանում։'),
      h('h3.sub', {}, 'Ավտոմատ տողեր'), rowsBox, h('button.btn.sm.p', { type: 'button', onclick: async () => { try { await api('/pricing/settings', { method: 'PUT', body: { i18n: D.settings.i18n, config: cfg } }); K.ok(note, 'Պահպանված է։'); await load(); } catch (e) { fail(e); } } }, 'Պահպանել'),
      h('h3.sub', {}, 'Հնարավորությունների տողեր'), h('div.tools', {}, h('button.btn.p.sm', { type: 'button', onclick: () => edit(null) }, '+ Նոր տող')),
      simpleList(D.features, (f) => f.i18n?.hy?.label || f.key, (f) => `${f.key}${f.active ? '' : ' · թաքցված'}`, edit, async (f) => { if (!confirm('Ջնջե՞լ տողը։')) return; try { await api(`/pricing/features/${f.id}`, { method: 'DELETE' }); await load(); } catch (e) { fail(e); } }, '/pricing/features-order'));
  }
  function drawTexts() {
    const m = { i18n: JSON.parse(JSON.stringify(D.settings.i18n || {})), config: D.settings.config || {} };
    const n = h('p.msg');
    const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api('/pricing/settings', { method: 'PUT', body: m }); K.ok(n, 'Պահպանված է։'); await load(); } catch (x) { K.showErrors(f, n, x); } } },
      K.i18nTabs(m.i18n, [['heroTag', 'Վերնապիտակ', { max: 60 }], ['heroTitle', 'Վերնագիր', { max: 160 }], ['heroText', 'Ենթավերնագիր', { max: 400, rows: 2 }], ['chips', 'Կարճ առավելություններ (մեկ տողում մեկը)', { list: true, rows: 3 }],
        ['advantagesTitle', 'Առավելությունների վերնագիր', { max: 80 }], ['advantages', 'Առավելություններ (մեկ տողում մեկը)', { list: true, rows: 5 }], ['conditions', 'Պայմաններ', { max: 600, rows: 3 }], ['tableNote', 'Նշում ամսական վճարների մասին', { max: 300, rows: 2 }],
        ['paymentNote', 'Վճարման մոդելի պարզաբանում', { max: 400, rows: 2 }], ['closingTitle', 'Եզրափակիչ վերնագիր', { max: 120 }], ['closingText', 'Եզրափակիչ տեքստ', { max: 300 }],
        ['orderTerms', 'Պատվերի պայմաններ (/order/terms)', { max: 6000, rows: 8 }], ['privacy', 'Գաղտնիության քաղաքականություն', { max: 6000, rows: 6 }]], 'i18n'),
      D.settings.updatedAt ? h('p.lead', {}, `Վերջին փոփոխությունը՝ ${when(D.settings.updatedAt)}${D.settings.updatedBy ? ', ' + D.settings.updatedBy : ''}`) : null, n, h('button.btn.p', { type: 'submit' }, 'Պահպանել'));
    body.replaceChildren(f);
  }

  // ---------------------------------------------------------------- promotions
  function drawPromos() {
    const scopeText = (p) => (p.scope === 'site' ? 'Ամբողջ կայքը' : p.scope === 'category' ? 'Կատեգորիաներ՝ ' + p.categoryIds.map(catName).join(', ') : 'Ծառայություններ՝ ' + p.serviceIds.map((id) => D.services.find((s) => s.id === id)?.i18n?.hy?.name || '#' + id).join(', '));
    body.replaceChildren(
      h('div.tools', {}, h('button.btn.p.sm', { type: 'button', onclick: () => editPromo(null) }, '+ Նոր զեղչ կամ առաջարկ'), h('span.muted', {}, D.christmasActive ? 'Ամանորյա ռեժիմը ակտիվ է։' : 'Ամանորյա ռեժիմն անջատված է։')),
      h('p.lead', {}, 'Կանոն՝ մեկ ծառայության վրա կիրառվում է միայն մեկ զեղչ (զեղչերը չեն գումարվում)։ Ընտրվում է ամենաբարձր առաջնահերթությամբ զեղչը, հավասարության դեպքում՝ հաճախորդի համար ավելի մեծ խնայողությունը։ Ժամկետանց առաջարկներն ավտոմատ անջատվում են։'),
      D.promotions.length ? h('div.tbl', {}, h('table', {}, h('thead', {}, h('tr', {}, ['Առաջարկ', 'Զեղչ', 'Շրջանակ', 'Ժամկետ', 'Կարգավիճակ', 'Օգտագործում', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, D.promotions.map((p) => h('tr', {},
          h('td', {}, h('b', {}, p.i18n?.hy?.name || '—'), p.christmas ? h('span.st.xm', {}, ' Ամանորյա') : null, p.codeRequired ? h('span.st', {}, ` կոդով (${p.codes.length})`) : null),
          h('td', {}, p.type === 'percent' ? `${p.value}%` : AMD(p.value)), h('td', { style: 'white-space:normal;max-width:240px' }, scopeText(p)),
          h('td', {}, (p.startsAt ? when(p.startsAt) : 'անմիջապես') + ' → ' + (p.endsAt ? when(p.endsAt) : 'անժամկետ')),
          h('td', {}, h('span.st.p-' + p.status, {}, PROMO_STATUS_LABEL[p.status] || p.status)),
          h('td', {}, `${p.uses}${p.maxUses ? '/' + p.maxUses : ''} պատվեր · խնայողություն ${AMD(p.stats.saving)}`),
          h('td.act', {}, h('button.btn.sm', { type: 'button', onclick: () => editPromo(p) }, 'Խմբագրել'), h('button.btn.sm', { type: 'button', onclick: () => toggle(p) }, p.active ? 'Անջատել' : 'Միացնել'),
            h('button.btn.sm', { type: 'button', onclick: () => codes(p) }, 'Կոդեր'), h('button.btn.sm.danger', { type: 'button', onclick: () => delPromo(p) }, 'Ջնջել'))))))) : h('div.tbl', {}, h('div.empty', {}, 'Զեղչեր դեռ չկան։ Կեղծ կամ ժամկետանց զեղչեր կայքում չեն ցուցադրվում։')));
  }
  async function toggle(p) { try { await api(`/pricing/promotions/${p.id}/active`, { method: 'POST', body: { active: !p.active } }); K.ok(note, 'Պահպանված է։'); await load(); } catch (e) { fail(e); } }
  async function delPromo(p) { if (!confirm('Ջնջե՞լ առաջարկը։')) return; try { await api(`/pricing/promotions/${p.id}`, { method: 'DELETE' }); await load(); } catch (e) { fail(e); } }
  function editPromo(p) {
    const m = p ? JSON.parse(JSON.stringify(p)) : { i18n: { hy: {}, en: {} }, type: 'percent', value: 10, scope: 'site', categoryIds: [], serviceIds: [], optionKinds: [], startsAt: null, endsAt: null, showCountdown: false, active: false, christmas: false, christmasBehavior: 'require_mode', priority: 0, codeRequired: false, maxUses: null, showOnHome: false };
    const n = h('p.msg');
    const scopeBox = h('div');
    const drawScope = () => scopeBox.replaceChildren(
      m.scope === 'category' ? h('div.cks', { 'data-key': 'categoryIds' }, D.categories.map((c) => h('label.ck', {}, h('input', { type: 'checkbox', checked: m.categoryIds.includes(c.id), onchange: (e) => { m.categoryIds = e.target.checked ? [...m.categoryIds, c.id] : m.categoryIds.filter((x) => x !== c.id); } }), ' ', c.i18n?.hy?.name))) : '',
      m.scope === 'service' ? h('div.cks', { 'data-key': 'serviceIds' }, D.services.filter((s) => s.status !== 'archived').map((s) => h('label.ck', {}, h('input', { type: 'checkbox', checked: m.serviceIds.includes(s.id), onchange: (e) => { m.serviceIds = e.target.checked ? [...m.serviceIds, s.id] : m.serviceIds.filter((x) => x !== s.id); } }), ' ', s.i18n?.hy?.name, s.kind === 'package' ? ' (փաթեթ)' : ''))) : '');
    drawScope();
    const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(p ? `/pricing/promotions/${p.id}` : '/pricing/promotions', { method: p ? 'PUT' : 'POST', body: m }); await load(); close(); K.ok(note, 'Պահպանված է։'); } catch (x) { K.showErrors(f, n, x); } } },
      K.i18nTabs(m.i18n, [['name', 'Անվանում', { max: 120, required: true }], ['description', 'Նկարագրություն', { max: 400, rows: 2 }], ['badge', 'Badge (քարտի վրա)', { max: 40 }]]),
      K.grid(K.row('Զեղչի տեսակ', K.select(m, 'type', [['percent', 'Տոկոս (%)'], ['fixed', 'Ֆիքսված գումար (֏)']])), K.row('Արժեք *', K.input(m, 'value', { type: 'number', min: 1 })),
        K.row('Շրջանակ', K.select(m, 'scope', [['site', 'Ամբողջ կայքը'], ['category', 'Կատեգորիաներ'], ['service', 'Ծառայություններ / փաթեթներ']], { onchange: drawScope })), K.row('Առաջնահերթություն', K.input(m, 'priority', { type: 'number' }), '-100 … 100, մեծը հաղթում է')),
      scopeBox,
      h('div.cks', { 'data-key': 'optionKinds' }, h('span.muted', {}, 'Միայն այս վճարման մոդելների համար (ոչինչ՝ բոլորը)՝ '), KINDS.filter(([kk]) => kk !== 'quote').map(([kk, l]) => h('label.ck', {}, h('input', { type: 'checkbox', checked: m.optionKinds.includes(kk), onchange: (e) => { m.optionKinds = e.target.checked ? [...m.optionKinds, kk] : m.optionKinds.filter((x) => x !== kk); } }), ' ', l))),
      K.grid(K.row('Մեկնարկ', K.dateTime(m, 'startsAt'), 'Դատարկ՝ անմիջապես'), K.row('Ավարտ', K.dateTime(m, 'endsAt'), 'Դատարկ՝ անժամկետ'), K.row('Առավելագույն օգտագործում', K.input(m, 'maxUses', { type: 'number', min: 1 }), 'Պատվերների քանակ, դատարկ՝ առանց սահմանափակման')),
      h('div.cks', {}, K.check(m, 'active', 'Ակտիվ'), K.check(m, 'showCountdown', 'Ցույց տալ հետհաշվարկը (միայն ավարտի ամսաթվով)'), K.check(m, 'codeRequired', 'Գործում է միայն պրոմոկոդով'), K.check(m, 'showOnHome', 'Ցույց տալ գլխավոր էջում')),
      h('div.cks', {}, K.check(m, 'christmas', 'Ամանորյա զեղչ'), K.select(m, 'christmasBehavior', [['require_mode', 'Գործում է միայն Ամանորյա ռեժիմի ընթացքում'], ['independent', 'Գործում է իր ժամկետով, Ամանորյա ռեժիմից անկախ']])),
      n, h('button.btn.p', { type: 'submit' }, 'Պահպանել'));
    const close = modal(p ? 'Զեղչ / հատուկ առաջարկ' : 'Նոր զեղչ կամ առաջարկ', f);
  }
  function codes(p) {
    const n = h('p.msg'), wrap = h('div');
    const m = { code: '', maxUses: null, expiresAt: null };
    const draw2 = () => {
      const cur = D.promotions.find((x) => x.id === p.id);
      wrap.replaceChildren(
        cur.codeRequired ? null : h('p.lead', {}, 'Ուշադրություն՝ այս առաջարկը կոդ չի պահանջում (գործում է բոլորի համար)։ Կոդերը իմաստ ունեն «Գործում է միայն պրոմոկոդով» կարգավորման դեպքում։'),
        h('ul.slist', {}, cur.codes.map((c) => h('li.srow', {}, h('div.sname', {}, h('b.mono', {}, c.code), h('small', {}, `${c.uses}${c.maxUses ? '/' + c.maxUses : ''} օգտագործում${c.expiresAt ? ' · մինչև ' + when(c.expiresAt) : ''}${c.active ? '' : ' · անջատված'}`)),
          h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: async () => { try { await api(`/pricing/codes/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); await load(); draw2(); } catch (e) { K.showErrors(wrap, n, e); } } }, c.active ? 'Անջատել' : 'Միացնել'),
            h('button.btn.sm.danger', { type: 'button', onclick: async () => { try { await api(`/pricing/codes/${c.id}`, { method: 'DELETE' }); await load(); draw2(); } catch (e) { K.showErrors(wrap, n, e); } } }, 'Ջնջել'))))),
        h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(`/pricing/promotions/${p.id}/codes`, { method: 'POST', body: m }); m.code = ''; await load(); draw2(); K.ok(n, 'Կոդն ավելացված է։'); } catch (x) { K.showErrors(wrap, n, x); } } },
          K.grid(K.row('Կոդ *', K.input(m, 'code', { max: 40, placeholder: 'NEWYEAR2027' })), K.row('Առավելագույն օգտագործում', K.input(m, 'maxUses', { type: 'number', min: 1 })), K.row('Գործում է մինչև', K.dateTime(m, 'expiresAt'))), n, h('button.btn.p.sm', { type: 'submit' }, 'Ավելացնել կոդ')));
    };
    draw2();
    modal(`Պրոմոկոդեր՝ ${p.i18n?.hy?.name || ''}`, wrap);
  }

  try { await load(); } catch (e) { fail(e); }
}
